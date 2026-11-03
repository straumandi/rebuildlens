# Capture evidence

RebuildLens compares two captures. A capture is a native Turbo 2.x run summary (schema `"1"`): imported (`turbo run --summarize`, given directly or saved with `capture`), or recorded by `rebuildlens record`, which runs the build itself.

## Manifest

Every report's `before.capture` and `after.capture`, and every bundle's `manifest.json`, use the versioned `Capture` shape (schema version 1):

| Field                 | Meaning                                                                                                                                                                                |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `producer`            | RebuildLens name and version that described the capture                                                                                                                                |
| `adapter`             | `turbo-run-summary`, adapter contract version 1                                                                                                                                        |
| `tool`, `toolVersion` | `turbo` and the summary's `turboVersion`                                                                                                                                               |
| `origin`              | `imported-summary`: Turbo's own record of the build. RebuildLens did not observe that build, so its contents are producer assertions.                                                  |
| `runId`, `taskCount`  | Summary run ID and number of tasks                                                                                                                                                     |
| `completeness`        | `complete`, `partial` or `missing` for execution, cache status, task hashes, file input fingerprints, external dependency fingerprints, task graph, task definitions and global inputs |

Command text, environment values and host paths are not copied into the manifest or report. **The bundle also contains the original, unredacted `turbo-summary.json`, copied byte for byte.** That file can contain commands, environment metadata and private paths. Review the raw summary before sharing a capture directory.

## Validation before analysis

- **Format:** schema `"1"`, Turbo 2.x, 1–10 000 tasks, unique task IDs, and string lengths within the report contract (IDs 1024, hashes 256, input paths and fingerprints 4096, dependencies 10 000 per task). Anything else fails with the field named. Summaries are capped at 8 MiB.
- **Dry runs:** a summary without a top-level execution record, or a task without execution metadata, is refused. `--dry=json` predicts cache status without running tasks.
- **Comparability:** both captures must have the same Turbo version and at least one common task. Task identity is `package#task`, so a moved checkout still matches. Different commands (text omitted), different repository subdirectories, and added or removed tasks produce warnings. Unmatched tasks are never paired or treated as renames.

## Missing evidence stays unknown

- A task whose hash is absent, empty or invalid in either build gets `missing-evidence`. It is never a "same key" or "changed key" finding.
- Missing or invalid file fingerprint maps in either build remain `missing-evidence`, including an equal known task key; redacted null fingerprints cannot establish changed files.
- An upstream link requires nonempty recorded hashes on both sides of the dependency.
- External dependency fingerprints and task definitions are compared only when both builds recorded them.
- Each incomplete capability adds a report warning naming the build and the capability.

## Bundles

`rebuildlens capture <summary> --output <new-dir>` validates the summary, creates the directory (never an existing one), and copies the summary byte for byte to `turbo-summary.json`. It then writes `manifest.json` through a temporary file and a rename. The rename is the commit point, so an interrupted capture has no manifest, and `compare` refuses it as incomplete.

On reading, manifest and native evidence must be regular files; Unix readers use no-follow/nonblocking opens to reject symlinks and devices/FIFOs without blocking. The manifest must be version 1, the summary's byte length must match `nativeBytes`, and the re-described summary must equal the stored capture. That catches truncated or replaced summaries and edits that change capabilities. It is not a cryptographic seal: an edit that keeps the length and the capabilities (for example a changed cache status) is not detected.

## Choosing captures in the browser

`rebuildlens open <folder>` lists the folder's immediate subdirectories (hidden names and symlinks are skipped, at most 200 entries) by reading only their manifests. Each is `ready` (a summary exists; it can still be partial), `empty` (a recording without a summary) or `invalid` (no manifest, an unsupported version or a manifest that does not validate). The browser may only name a listed directory; IDs containing path separators, leading dots or symlinks are refused. Comparing re-verifies both bundles in full, exactly as the CLI does. The listing shows the program name and argument count of a recorded command, never its text.

## Recording

`rebuildlens record --output <new-dir> [--cwd DIR] [--timeout S] [--grace S] --trust -- <command…>`

- **Consent and execution:** `--trust` is required, and the command runs exactly as given, without a shell, from `--cwd`. Importing or comparing a capture never runs anything.
- **Unchanged build:** the only addition is `TURBO_RUN_SUMMARY=true`, which makes Turbo write its run summary to `.turbo/runs` without changing arguments, outputs or cache behavior. stdin is closed. stdout and stderr stream to the terminal unchanged.
- **Manifest `recording`:** program name, argument count, a command fingerprint (FNV-1a 64-bit of the NUL-joined argv; the text is not stored), git revision and dirty flag when available, start and end times, exit code or signal, status, byte counts, and whether the stored logs were truncated.
- **Attribution:** one fresh summary must be named by a native `Summary:` line on the owned command streams, within the canonical `.turbo/runs` directory. A newer file from a concurrent build is not sufficient. Silent, multiple or unreported summaries stay unavailable. This is an owned-command assertion, not cryptographic proof of native origin.
- **Status:** `completed`, `build-failed`, `cancelled`, `timed-out` or `stop-failed`. A failed or cancelled build keeps a summary only when this attribution is available, and the report warns that it is partial. If no summary exists, the bundle records the run with `capture: null` and a `missingReason`, and `compare` refuses it.
- **Bounds:** Git output is limited during reading (64 KiB), run-directory enumeration to 10000 entries and recognized Summary lines to 8 KiB/16 paths. Imported recording fields are validated for bounds, timestamps and consistent status before use. each log keeps the first 1 MiB (`logs/stdout.log`, `logs/stderr.log`). The timeout is 1 s to 6 h (default 1 h), and the summary limit is 8 MiB. The manifest is still written last.
- **Cancellation:** the build runs in its own process group. Remaining group members are also stopped after an ordinary leader exit. Ctrl+C or SIGTERM to RebuildLens, or the timeout, sends SIGINT to that group. After `--grace` seconds (default 10, at most 120), or once the leader exits, remaining members get SIGKILL. Detached daemons (the Turbo daemon starts in its own session) and unrelated processes are never signalled. If the group does not exit within 5 s of SIGKILL, the status is `stop-failed`, and RebuildLens says so instead of claiming the build stopped.
- **Exit codes:** 0 recorded; the build's own nonzero code (128+signal for a signal exit); 130 cancelled; 124 timed out; 2 when no comparable evidence was captured, the build could not be stopped, or RebuildLens failed.
- **Platforms:** macOS and Linux. Other platforms import summaries instead.
