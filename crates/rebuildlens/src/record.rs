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

#[derive(Default)]
struct StreamResult {
    bytes: u64,
    truncated: bool,
    summaries: BTreeSet<PathBuf>,
}
/// Keep bounded logs and recognize only native Summary lines emitted by this owned command.
async fn tee(
    mut from: impl AsyncRead + Unpin,
    mut to: impl AsyncWrite + Unpin,
    mut log: File,
) -> std::io::Result<StreamResult> {
    let mut buffer = [0u8; 16 * 1024];
    let mut stored = 0;
    let mut result = StreamResult::default();
    let mut line = Vec::new();
    let mut oversized = false;
    loop {
        let n = from.read(&mut buffer).await?;
        if n == 0 {
            break;
        }
        result.bytes += n as u64;
        let _ = to.write_all(&buffer[..n]).await;
        let keep = (LOG_MAX - stored).min(n as u64) as usize;
        if keep > 0 {
            log.write_all(&buffer[..keep])?;
            stored += keep as u64;
        }
        for byte in &buffer[..n] {
            if *byte == b'\n' {
                if !oversized
                    && let Ok(text) = std::str::from_utf8(&line)
                    && let Some(path) = text.trim().strip_prefix("Summary:")
                    && result.summaries.len() < 16
                {
                    result.summaries.insert(PathBuf::from(path.trim()));
                }
                line.clear();
                oversized = false;
            } else if line.len() < 8192 && !oversized {
                line.push(*byte);
            } else {
                line.clear();
                oversized = true;
            }
        }
    }
    let _ = to.flush().await;
    result.truncated = result.bytes > stored;
    Ok(result)
}

/// Bounded `git` query for revision identity; any failure means "unknown".
async fn git(cwd: &Path, args: &[&str]) -> Option<String> {
    let mut child = Command::new("git")
        .args(args)
        .current_dir(cwd)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .ok()?;
    let mut stdout = child.stdout.take()?;
    let mut bytes = Vec::new();
    let status = tokio::time::timeout(Duration::from_secs(10), async {
        (&mut stdout).take(65537).read_to_end(&mut bytes).await?;
        if bytes.len() > 65536 {
            return Err(std::io::Error::other("Git output exceeded64KiB"));
        }
        child.wait().await
    })
    .await
    .ok()?
    .ok()?;
    status
        .success()
        .then(|| String::from_utf8_lossy(&bytes).into_owned())
}
fn summaries(dir: &Path) -> Result<BTreeSet<PathBuf>> {
    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(BTreeSet::new()),
        Err(e) => return Err(e.into()),
    };
    let mut paths = BTreeSet::new();
    for (index, entry) in entries.enumerate() {
        ensure!(
            index < 10000,
            "Turbo run directory exceeds10000 entries; choose an isolated build workspace"
        );
        let path = entry?.path();
        if path.extension().is_some_and(|e| e == "json") {
            paths.insert(path);
        }
    }
    Ok(paths)
}

#[cfg(unix)]
fn signal_group(pid: u32, signal: i32) -> bool {
    // A negative pid addresses the process group the build was started in.
    unsafe { libc::kill(-(pid as i32), signal) == 0 }
}

/// Reap the leader and verify that no process in its owned group remains.
#[cfg(unix)]
async fn kill_remaining(pid: u32) -> bool {
    signal_group(pid, libc::SIGKILL);
    let deadline = tokio::time::Instant::now() + Duration::from_secs(5);
    loop {
        let exists = unsafe { libc::kill(-(pid as i32), 0) } == 0;
        if !exists && std::io::Error::last_os_error().raw_os_error() == Some(libc::ESRCH) {
            return true;
        }
        if tokio::time::Instant::now() >= deadline {
            return false;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}
#[cfg(unix)]
async fn stop(
    child: &mut tokio::process::Child,
    pid: u32,
    grace: Duration,
) -> Option<std::process::ExitStatus> {
    signal_group(pid, libc::SIGINT);
    let status = match tokio::time::timeout(grace, child.wait()).await {
        Ok(Ok(status)) => Some(status),
        _ => {
            signal_group(pid, libc::SIGKILL);
            tokio::time::timeout(Duration::from_secs(5), child.wait())
                .await
                .ok()
                .and_then(Result::ok)
        }
    };
    if kill_remaining(pid).await {
        status
    } else {
        None
    }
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
        o.argv.len() <= 100001,
        "Build command exceeds100000 arguments"
    );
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
    let existing = summaries(&runs)?
        .into_iter()
        .map(|p| p.canonicalize())
        .collect::<std::io::Result<BTreeSet<_>>>()?;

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
    let mut out = tokio::spawn(tee(
        child.stdout.take().context("No build output")?,
        tokio::io::stdout(),
        File::create(logs.join("stdout.log"))?,
    ));
    let mut err = tokio::spawn(tee(
        child.stderr.take().context("No build diagnostics")?,
        tokio::io::stderr(),
        File::create(logs.join("stderr.log"))?,
    ));
    let mut terminate = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;
    let (status, exit) = tokio::select! {
        result = child.wait() => {
            let exit = result?;
            let status = if exit.success() { RecordingStatus::Completed } else { RecordingStatus::BuildFailed };
            let status = if kill_remaining(pid).await {status} else {RecordingStatus::StopFailed};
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
        let o = (&mut out).await??;
        let e = (&mut err).await??;
        Ok::<_, anyhow::Error>((o, e))
    })
    .await;
    let (stdout, stderr) = match drained {
        Ok(Ok(counts)) => counts,
        _ => {
            out.abort();
            err.abort();
            (
                StreamResult {
                    truncated: true,
                    ..Default::default()
                },
                StreamResult {
                    truncated: true,
                    ..Default::default()
                },
            )
        }
    };
    let reported: BTreeSet<_> = stdout.summaries.union(&stderr.summaries).cloned().collect();

    let recording = Recording {
        program: Path::new(&o.argv[0])
            .file_name()
            .map_or_else(|| o.argv[0].clone(), |n| n.to_string_lossy().into_owned())
            .chars()
            .take(128)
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
        stdout_bytes: stdout.bytes,
        stderr_bytes: stderr.bytes,
        logs_truncated: stdout.truncated || stderr.truncated,
    };
    let mut manifest = Manifest {
        capture: None,
        native_file: None,
        native_bytes: None,
        recording: Some(recording),
        missing_reason: None,
    };
    // A directory race or timestamp is not ownership evidence. Require one fresh native
    // Summary path reported on this command's streams and contained in the selected runs dir.
    let written = if reported.len() == 1 {
        let path = reported.iter().next().unwrap();
        let path = if path.is_absolute() {
            path.clone()
        } else {
            cwd.join(path)
        };
        path.canonicalize()
            .ok()
            .filter(|p| p.parent() == runs.canonicalize().ok().as_deref() && !existing.contains(p))
    } else {
        None
    };
    match written {
        None => {
            manifest.missing_reason = Some(
                "No single fresh Turbo summary was reported by the owned build. Concurrent, silent or ambiguous summaries are not attributed. Record one Turbo command from the repository root.".into(),
            )
        }
        Some(path) => match describe(&path) {
            Ok((bytes, mut described)) => {
                described.origin = EvidenceOrigin::Recorded;
                bundle::write_native(&o.output, &bytes)?;
                manifest.capture = Some(described);
                manifest.native_file = Some(bundle::NATIVE.into());
                manifest.native_bytes = Some(bytes.len() as u64);
            }
            Err(e) => {
                let mut reason = format!("The Turbo summary could not be used: {e:#}");
                reason = reason.chars().take(500).collect();
                manifest.missing_reason = Some(reason);
            }
        },
    }
    bundle::commit(&o.output, &manifest)?;
    Ok(Outcome {
        exit_code: exit.and_then(|e| e.code().or_else(|| e.signal().map(|s| 128 + s))),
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
