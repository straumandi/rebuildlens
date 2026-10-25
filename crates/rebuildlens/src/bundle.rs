//! Capture bundles on disk: a directory with the unchanged native Turbo summary and a
//! `manifest.json` describing it. The manifest is written last, atomically, so an interrupted
//! capture has no manifest and is never read as complete. Bundles are never modified.
use crate::capture::{self, Capture, Recording};
use anyhow::{Context, Result, bail, ensure};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    fs::{self, OpenOptions},
    io::{Read, Write},
    path::Path,
};

pub const MANIFEST: &str = "manifest.json";
pub const NATIVE: &str = "turbo-summary.json";
/// Same budget as a summary passed directly to `compare`.
pub const NATIVE_MAX: u64 = 8 * 1024 * 1024;
const MANIFEST_MAX: u64 = 64 * 1024;

/// `manifest.json`. `nativeBytes` lets a reader detect a truncated or replaced summary. A
/// recording whose build produced no usable summary has no `capture` and says why.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Manifest {
    pub capture: Option<Capture>,
    #[schemars(length(max = 64))]
    pub native_file: Option<String>,
    #[schemars(range(max = NATIVE_MAX))]
    pub native_bytes: Option<u64>,
    pub recording: Option<Recording>,
    #[schemars(length(max = 1024))]
    pub missing_reason: Option<String>,
}

pub fn read_limited(path: &Path, max: u64, what: &str) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = options
        .open(path)
        .with_context(|| format!("{what} {} could not be opened", path.display()))?;
    ensure!(file.metadata()?.is_file(), "{what} must be a regular file");
    file.take(max + 1).read_to_end(&mut bytes)?;
    ensure!(
        bytes.len() as u64 <= max,
        "{what} {} exceeds {} KiB",
        path.display(),
        max / 1024
    );
    Ok(bytes)
}

/// Creates the bundle directory. An existing path is never reused.
pub fn create_dir(output: &Path) -> Result<()> {
    fs::create_dir(output).with_context(|| {
        format!(
            "Cannot create capture {}. Choose a new path; existing captures are never replaced.",
            output.display()
        )
    })
}
/// Copies the native summary into a bundle that has no manifest yet.
pub fn write_native(output: &Path, bytes: &[u8]) -> Result<()> {
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(output.join(NATIVE))?;
    file.write_all(bytes)?;
    file.sync_all()?;
    Ok(())
}
/// Writes the manifest. The rename is the commit point: before it, the bundle has no manifest
/// and is read as incomplete.
pub fn commit(output: &Path, manifest: &Manifest) -> Result<()> {
    let temporary = output.join(format!(".{MANIFEST}.partial"));
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temporary)?;
    file.write_all(&serde_json::to_vec_pretty(manifest)?)?;
    file.sync_all()?;
    fs::rename(&temporary, output.join(MANIFEST))?;
    Ok(())
}

/// Creates a new bundle from a native summary. Fails if `output` exists.
pub fn create(summary: &Path, output: &Path) -> Result<Manifest> {
    let bytes = read_limited(summary, NATIVE_MAX, "Turbo summary")?;
    let value: Value = serde_json::from_slice(&bytes)
        .with_context(|| format!("{} is not JSON", summary.display()))?;
    let capture = capture::describe(&value)?;
    create_dir(output)?;
    write_native(output, &bytes)?;
    let manifest = Manifest {
        capture: Some(capture),
        native_file: Some(NATIVE.into()),
        native_bytes: Some(bytes.len() as u64),
        recording: None,
        missing_reason: None,
    };
    commit(output, &manifest)?;
    Ok(manifest)
}

/// Parses a manifest without checking the summary it describes.
pub fn read_manifest(path: &Path) -> Result<Manifest> {
    serde_json::from_slice(&read_limited(path, MANIFEST_MAX, "Manifest")?)
        .context("The manifest is unreadable or uses an unsupported format")
}

/// Reads a bundle and returns its native summary after checking that the manifest is present,
/// supported and still describes that summary.
pub fn open(dir: &Path) -> Result<(Manifest, Value)> {
    let shown = dir.display();
    let manifest_path = dir.join(MANIFEST);
    if !manifest_path.is_file() {
        bail!(
            "Capture {shown} is incomplete: {MANIFEST} is missing, so it was interrupted or is not a RebuildLens capture. Record it again."
        );
    }
    let manifest = read_manifest(&manifest_path)
        .with_context(|| format!("Capture {shown} has an unreadable manifest"))?;
    if let Some(recording) = &manifest.recording {
        recording.validate()?;
    }
    let (Some(stored), Some(native_bytes)) = (&manifest.capture, manifest.native_bytes) else {
        let status = manifest
            .recording
            .as_ref()
            .map_or("", |r| r.status.as_str());
        bail!(
            "Capture {shown} has no Turbo summary to compare (build {status}): {}",
            manifest
                .missing_reason
                .as_deref()
                .unwrap_or("no reason was recorded")
        );
    };
    ensure!(
        manifest.native_file.as_deref() == Some(NATIVE),
        "Capture {shown} names an unexpected evidence file"
    );
    let bytes = read_limited(&dir.join(NATIVE), NATIVE_MAX, "Captured summary")?;
    ensure!(
        bytes.len() as u64 == native_bytes,
        "Capture {shown} was modified: its summary has {} bytes, the manifest recorded {native_bytes}",
        bytes.len(),
    );
    ensure!(
        stored.producer.name.encode_utf16().count() <= 64
            && stored.producer.version.encode_utf16().count() <= 64,
        "Capture producer metadata exceeds64 characters"
    );
    let value: Value = serde_json::from_slice(&bytes)?;
    let described = capture::describe(&value)?;
    // Producer version may differ between the writer and this reader; the evidence may not.
    ensure!(
        Capture {
            producer: stored.producer.clone(),
            origin: stored.origin,
            ..described
        } == *stored,
        "Capture {shown} does not match its manifest; the summary was replaced or edited"
    );
    ensure!(
        (stored.origin == capture::EvidenceOrigin::Recorded) == manifest.recording.is_some(),
        "Capture {shown} has an inconsistent origin"
    );
    Ok((manifest, value))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn folder() -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("rebuildlens-bundle-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        dir
    }
    fn summary(dir: &Path) -> std::path::PathBuf {
        let path = dir.join("summary.json");
        fs::copy(
            concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../fixtures/turbo/before.json"
            ),
            &path,
        )
        .unwrap();
        path
    }
    #[cfg(unix)]
    #[test]
    fn bundle_native_symlinks_and_fifos_are_refused_without_blocking() {
        use std::{
            ffi::CString,
            os::unix::{ffi::OsStrExt, fs::symlink},
        };
        let dir = folder();
        let source = summary(&dir);
        let out = dir.join("capture");
        create(&source, &out).unwrap();
        fs::remove_file(out.join(NATIVE)).unwrap();
        symlink(&source, out.join(NATIVE)).unwrap();
        assert!(open(&out).is_err());
        fs::remove_file(out.join(NATIVE)).unwrap();
        let fifo = CString::new(out.join(NATIVE).as_os_str().as_bytes()).unwrap();
        assert_eq!(unsafe { libc::mkfifo(fifo.as_ptr(), 0o600) }, 0);
        assert!(open(&out).unwrap_err().to_string().contains("regular file"));
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn a_bundle_keeps_native_evidence_and_reopens() {
        let dir = folder();
        let source = summary(&dir);
        let out = dir.join("capture");
        let written = create(&source, &out).unwrap();
        assert_eq!(
            fs::read(out.join(NATIVE)).unwrap(),
            fs::read(&source).unwrap()
        );
        let (read, value) = open(&out).unwrap();
        assert_eq!(read, written);
        assert_eq!(
            value["turboVersion"],
            written.capture.as_ref().unwrap().tool_version.as_str()
        );
        let mut names: Vec<_> = fs::read_dir(&out)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        assert_eq!(names, [MANIFEST, NATIVE]);
        let error = create(&source, &out).unwrap_err().to_string();
        assert!(error.contains("never replaced"), "{error}");
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn interrupted_or_modified_bundles_are_never_complete() {
        let dir = folder();
        let source = summary(&dir);
        let out = dir.join("capture");
        create(&source, &out).unwrap();
        // Interrupted before the commit point: only the partial manifest exists.
        fs::rename(out.join(MANIFEST), out.join(format!(".{MANIFEST}.partial"))).unwrap();
        let error = open(&out).unwrap_err().to_string();
        assert!(error.contains("is incomplete"), "{error}");
        fs::rename(out.join(format!(".{MANIFEST}.partial")), out.join(MANIFEST)).unwrap();
        // Truncated summary.
        let original = fs::read(out.join(NATIVE)).unwrap();
        fs::write(out.join(NATIVE), &original[..original.len() / 2]).unwrap();
        assert!(open(&out).unwrap_err().to_string().contains("was modified"));
        // Same size, different evidence: one task's cache status edited.
        let edited = String::from_utf8(original.clone())
            .unwrap()
            .replacen("\"HIT\"", "\"MIS\"", 1);
        assert_eq!(edited.len(), original.len());
        fs::write(out.join(NATIVE), edited).unwrap();
        assert!(
            open(&out).is_err(),
            "unrecognized cache status no longer counts as a complete capability"
        );
        let removed = String::from_utf8(original)
            .unwrap()
            .replacen("\"inputs\"", "\"inputz\"", 1);
        fs::write(out.join(NATIVE), removed).unwrap();
        let error = open(&out).unwrap_err().to_string();
        assert!(error.contains("does not match its manifest"), "{error}");
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn dry_runs_are_refused_before_anything_is_written() {
        let dir = folder();
        let source = dir.join("dry.json");
        let mut value: Value = serde_json::from_slice(&fs::read(summary(&dir)).unwrap()).unwrap();
        value.as_object_mut().unwrap().remove("execution");
        fs::write(&source, value.to_string()).unwrap();
        let out = dir.join("capture");
        assert!(
            create(&source, &out)
                .unwrap_err()
                .to_string()
                .contains("dry-run")
        );
        assert!(!out.exists());
        fs::remove_dir_all(dir).unwrap();
    }
}
