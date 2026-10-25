# Capture evidence

RebuildLens compares two captures. Today a capture is a native Turbo 2.x run summary (`turbo run --summarize`, schema `"1"`), supplied directly or saved as a capture bundle. A record command that runs the build itself is separate work (#7).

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
