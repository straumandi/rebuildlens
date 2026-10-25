//! `rebuildlens record`: runs the user's ordinary build once, unchanged, and saves a capture
//! bundle. The build runs in its own process group so cancellation reaches only the processes
//! it started; detached daemons (such as the Turbo daemon) and unrelated builds are left alone.
use crate::{
    bundle::{self, Manifest},
    capture::{self, EvidenceOrigin, Recording, RecordingStatus},
};
use anyhow::{Context, Result, ensure};
use std::{
    collections::BTreeSet,
    fs::{self, File},
    io::Write,
    path::{Path, PathBuf},
    process::Stdio,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt},
    process::Command,
};

/// Each stored log keeps at most this many bytes; the terminal still receives everything.
pub const LOG_MAX: u64 = 1024 * 1024;
pub const TIMEOUT_MAX: Duration = Duration::from_secs(6 * 60 * 60);

pub struct Options {
    pub argv: Vec<String>,
    pub cwd: PathBuf,
    pub output: PathBuf,
    pub timeout: Duration,
    /// Time between the interrupt and the forced stop of the build's process group.
    pub grace: Duration,
}
pub struct Outcome {
    pub manifest: Manifest,
    pub status: RecordingStatus,
    pub exit_code: Option<i32>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

/// Copies a child stream to the terminal and keeps the first `LOG_MAX` bytes in `log`.
async fn tee(
    mut from: impl AsyncRead + Unpin,
    mut to: impl AsyncWrite + Unpin,
    mut log: File,
) -> std::io::Result<(u64, bool)> {
    let mut buffer = [0u8; 16 * 1024];
    let (mut total, mut stored) = (0u64, 0u64);
    loop {
        let n = from.read(&mut buffer).await?;
        if n == 0 {
            break;
        }
        total += n as u64;
        // A closed terminal must not stop the build or the capture.
        let _ = to.write_all(&buffer[..n]).await;
        let keep = (LOG_MAX - stored).min(n as u64) as usize;
        if keep > 0 {
            log.write_all(&buffer[..keep])?;
            stored += keep as u64;
        }
    }
    let _ = to.flush().await;
    Ok((total, total > stored))
}

/// Bounded `git` query for revision identity; any failure means "unknown".
async fn git(cwd: &Path, args: &[&str]) -> Option<String> {
    let run = Command::new("git")
        .args(args)
        .current_dir(cwd)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .output();
    let output = tokio::time::timeout(Duration::from_secs(10), run)
        .await
        .ok()?
        .ok()?;
    output.status.success().then(|| {
        String::from_utf8_lossy(&output.stdout[..output.stdout.len().min(64 * 1024)]).into_owned()
    })
}

fn summaries(dir: &Path) -> BTreeSet<PathBuf> {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|e| e == "json"))
        .collect()
}

#[cfg(unix)]
fn signal_group(pid: u32, signal: i32) -> bool {
    // A negative pid addresses the process group the build was started in.
    unsafe { libc::kill(-(pid as i32), signal) == 0 }
}

/// Interrupts the build's process group, then forces it after `grace`. Returns how it ended,
/// or `None` if it could not be stopped.
#[cfg(unix)]
async fn stop(
    child: &mut tokio::process::Child,
    pid: u32,
    grace: Duration,
) -> Option<std::process::ExitStatus> {
    signal_group(pid, libc::SIGINT);
    if let Ok(Ok(status)) = tokio::time::timeout(grace, child.wait()).await {
        // Stragglers that ignored the interrupt still belong to this build.
        signal_group(pid, libc::SIGKILL);
        return Some(status);
    }
    signal_group(pid, libc::SIGKILL);
    tokio::time::timeout(Duration::from_secs(5), child.wait())
        .await
        .ok()
        .and_then(Result::ok)
}

#[cfg(not(unix))]
pub async fn record(_: Options) -> Result<Outcome> {
    anyhow::bail!("Recording is supported on macOS and Linux. Import Turbo summaries instead.");
}

#[cfg(unix)]
pub async fn record(o: Options) -> Result<Outcome> {
    use std::os::unix::process::ExitStatusExt;
    ensure!(!o.argv.is_empty(), "Give the build command after --");
    ensure!(
        o.timeout > Duration::ZERO && o.timeout <= TIMEOUT_MAX,
        "Choose a timeout between 1 second and 6 hours"
    );
    let cwd = o
        .cwd
        .canonicalize()
        .with_context(|| format!("Build folder {} could not be opened", o.cwd.display()))?;
    ensure!(cwd.is_dir(), "{} is not a folder", cwd.display());
    bundle::create_dir(&o.output)?;
    let logs = o.output.join("logs");
    fs::create_dir(&logs)?;
    let revision = git(&cwd, &["rev-parse", "HEAD"])
        .await
        .map(|s| s.trim().to_owned())
        .filter(|s| s.len() <= 64 && s.chars().all(|c| c.is_ascii_hexdigit()));
    let dirty = match revision {
        Some(_) => git(&cwd, &["status", "--porcelain", "--untracked-files=no"])
            .await
            .map(|s| !s.trim().is_empty()),
        None => None,
    };
    let runs = cwd.join(".turbo/runs");
    let existing = summaries(&runs);

    let started_at_ms = now_ms();
    let mut child = Command::new(&o.argv[0])
        .args(&o.argv[1..])
        .current_dir(&cwd)
        // Turbo writes its run summary without any change to the build's arguments.
        .env("TURBO_RUN_SUMMARY", "true")
        // A separate group never reads the terminal, so stdin is closed rather than shared.
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0)
        .kill_on_drop(true)
        .spawn()
        .with_context(|| format!("Could not start {}", o.argv[0]))?;
    let pid = child
        .id()
        .context("The build exited before it could be supervised")?;
    let out = tokio::spawn(tee(
        child.stdout.take().context("No build output")?,
        tokio::io::stdout(),
        File::create(logs.join("stdout.log"))?,
    ));
    let err = tokio::spawn(tee(
        child.stderr.take().context("No build diagnostics")?,
        tokio::io::stderr(),
        File::create(logs.join("stderr.log"))?,
    ));
    let mut terminate = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;
    let (status, exit) = tokio::select! {
        result = child.wait() => {
            let exit = result?;
            let status = if exit.success() { RecordingStatus::Completed } else { RecordingStatus::BuildFailed };
            (status, Some(exit))
        }
        _ = tokio::time::sleep(o.timeout) => match stop(&mut child, pid, o.grace).await {
            Some(exit) => (RecordingStatus::TimedOut, Some(exit)),
            None => (RecordingStatus::StopFailed, None),
        },
        _ = tokio::signal::ctrl_c() => match stop(&mut child, pid, o.grace).await {
            Some(exit) => (RecordingStatus::Cancelled, Some(exit)),
            None => (RecordingStatus::StopFailed, None),
        },
        _ = terminate.recv() => match stop(&mut child, pid, o.grace).await {
            Some(exit) => (RecordingStatus::Cancelled, Some(exit)),
            None => (RecordingStatus::StopFailed, None),
        },
    };
    let ended_at_ms = now_ms();
    // Output pipes close once every process in the group has exited.
    let drained = tokio::time::timeout(Duration::from_secs(5), async {
        let o = out.await??;
        let e = err.await??;
        Ok::<_, anyhow::Error>((o, e))
    })
    .await;
    let ((stdout_bytes, out_cut), (stderr_bytes, err_cut)) = match drained {
        Ok(Ok(counts)) => counts,
        _ => ((0, true), (0, true)),
    };

    let recording = Recording {
        program: Path::new(&o.argv[0])
            .file_name()
            .map_or_else(|| o.argv[0].clone(), |n| n.to_string_lossy().into_owned())
            .chars()
            .take(256)
            .collect(),
        argument_count: o.argv.len() - 1,
        command_fingerprint: capture::fingerprint(&o.argv),
        revision,
        dirty,
        started_at_ms,
        ended_at_ms,
        exit_code: exit.and_then(|e| e.code()),
        signal: exit.and_then(|e| e.signal()),
        status,
        stdout_bytes,
        stderr_bytes,
        logs_truncated: out_cut || err_cut,
    };
    let mut manifest = Manifest {
        capture: None,
        native_file: None,
        native_bytes: None,
        recording: Some(recording),
        missing_reason: None,
    };
    // The newest summary this build wrote; older ones belong to earlier builds.
    let written = summaries(&runs)
        .difference(&existing)
        .filter_map(|p| Some((fs::metadata(p).ok()?.modified().ok()?, p.clone())))
        .max();
    match written {
        None => {
            manifest.missing_reason = Some(
                "The build wrote no new Turbo run summary. Record a Turbo command (for example `turbo run build`) from the repository root.".into(),
            )
        }
        Some((_, path)) => match describe(&path) {
            Ok((bytes, mut described)) => {
                described.origin = EvidenceOrigin::Recorded;
                bundle::write_native(&o.output, &bytes)?;
                manifest.capture = Some(described);
                manifest.native_file = Some(bundle::NATIVE.into());
                manifest.native_bytes = Some(bytes.len() as u64);
            }
            Err(e) => {
                let mut reason = format!("The Turbo summary could not be used: {e:#}");
                reason.truncate(1000);
                manifest.missing_reason = Some(reason);
            }
        },
    }
    bundle::commit(&o.output, &manifest)?;
    Ok(Outcome {
        exit_code: exit.and_then(|e| e.code()),
        status,
        manifest,
    })
}

fn describe(path: &Path) -> Result<(Vec<u8>, capture::Capture)> {
    let bytes = bundle::read_limited(path, bundle::NATIVE_MAX, "Turbo summary")?;
    let value = serde_json::from_slice(&bytes)?;
    Ok((bytes, capture::describe(&value)?))
}

/// Exit code for `record`: the build's own code when it failed, 130 when cancelled, 124 on
/// timeout, and 2 when the build succeeded but no comparable evidence was captured.
pub fn exit_code(outcome: &Outcome) -> u8 {
    match outcome.status {
        RecordingStatus::Completed if outcome.manifest.capture.is_some() => 0,
        RecordingStatus::Completed | RecordingStatus::StopFailed => 2,
        RecordingStatus::BuildFailed => outcome
            .exit_code
            .and_then(|c| u8::try_from(c).ok())
            .filter(|c| *c != 0)
            .unwrap_or(1),
        RecordingStatus::Cancelled => 130,
        RecordingStatus::TimedOut => 124,
    }
}
