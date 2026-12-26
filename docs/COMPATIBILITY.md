# Compatibility and troubleshooting

This is the supported surface of version 0.3.3. Use a checksum-verified archive from
the [release](https://github.com/straumandi/rebuildlens/releases/tag/v0.3.3),
or build one with the pinned checkout toolchain.

| Surface                | Established scope                                                                                                                                           | Boundary                                                                                                                               |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Evidence adapter       | Turbo 2.x run summaries, summary schema `"1"`, with execution metadata; verified on 2.9.18, 2.10.13, 2.11.10 and 2.11.17 ([matrix](TURBO_COMPATIBILITY.md)) | Other 2.x versions are parsed but reported as unverified. Dry-run (`--dry=json`) summaries and mismatched Turbo versions are refused   |
| Cache layer            | Turbo task cache: task keys, declared input fingerprints, external dependency fingerprints, dependency edges, cache status, durations                       | No inner Next.js/webpack/Turbopack compiler caches, runtime/route caches, package downloads, CI cache restores or remote cache storage |
| Reports                | Versioned report `schemaVersion: 1` with Rust-generated validators; capture manifests version 1                                                             | Readers must reject other versions; do not edit fields until a report happens to parse                                                 |
| Packaged app           | macOS arm64 and Linux x64 (glibc 2.34 or newer) archives and npm packages                                                                                   | No native Windows, Intel macOS, musl or crates distribution                                                                            |
| Analysis prerequisites | Extracted binary, UI and examples only                                                                                                                      | No Node, Rust, pnpm or Turbo needed to compare; your own Turbo produces the summaries                                                  |
| Recording              | `record --trust` on macOS and Linux runs your build unchanged with `TURBO_RUN_SUMMARY=true`                                                                 | Other platforms import summaries instead. The browser cannot start builds                                                              |
| Contributor toolchain  | Rust 1.99.1, pnpm 11.25.0, Node 22.16+; exact check versions in the [release record](RELEASE_CHECK_RECORD.md)                                               | Lockfiles are authoritative; use frozen installs                                                                                       |
| Browser                | Pinned Playwright Chromium/axe journeys, both themes, keyboard and mobile layouts                                                                           | Automated axe checks are not an accessibility certification                                                                            |

Read the documentation shipped with the version you actually run.

## Symptoms and next steps

| Symptom                                            | Next step                                                                                                                                                                                               |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Archive checksum fails                             | Stop before extracting or running anything; obtain the complete archive and its matching `SHA256SUMS` from the same reviewed run                                                                        |
| macOS says "Not Opened"                            | The archives are not signed or notarized. Verify the checksum, run `xattr -d com.apple.quarantine` on the archive and extract again, or download with `curl`                                            |
| Binary will not start on Linux                     | Check that it is x64 with glibc 2.34 or newer, for example Ubuntu 22.04 or Debian 12. Alpine is not supported. Before glibc 2.39 the program works, but Linux prints a "weak version" warning on stderr |
| pnpm or Yarn refuses a new version                 | Both wait about a day before they install a freshly published version. Use the version before it, or `npx`                                                                                              |
| `the package @straumandi/rebuildlens-… is missing` | The program is an optional dependency of `@straumandi/rebuildlens`. Install again on this computer, without `--omit=optional`; do not copy `node_modules` from another system                           |
| Browser assets missing                             | Keep `bin/` and `share/` together; re-extract the full archive. In a checkout run `pnpm build:web`. `APP_ASSETS` must point at a trusted share directory or checkout                                    |
| Local session is unauthorized                      | Open the fresh link printed by that process; keep its fragment credential private. Reports never contain a session credential                                                                           |
| "dry run" / missing execution refusal              | Re-run the build with `--summarize` (not `--dry=json`) so the summary records what executed                                                                                                             |
| Different Turbo versions / no shared tasks         | Compare two summaries from the same Turbo version and task graph; unmatched tasks are listed, never paired as renames                                                                                   |
| Interrupted or empty capture                       | A capture without `manifest.json` is incomplete by design; record or capture it again into a new directory                                                                                              |
| `missing-evidence` or unknown cause                | The summary lacks a hash or fingerprint map; RebuildLens will not treat absent evidence as unchanged. Check `inputs`/`outputs` in `turbo.json`                                                          |
| Same key, second build missed                      | Reuse did not occur; storage, eviction or remote-cache causes are outside the summary and stay unknown                                                                                                  |
| `record` exits 124 / 130 / `stop-failed`           | Timeout, cancellation, or the process group did not stop within 5 s of SIGKILL. Check for leftover processes before re-running                                                                          |

Exit codes: `compare` exits 0 when both builds were compared (cache misses are
normal), 1 only when an explicit `--fail-on regression|miss` policy matched, and 2
for invalid, incomplete or incomparable evidence or an operational failure.
`record` exits with the build's own code, 130 when cancelled, 124 on timeout and 2
when no comparable evidence was captured. See [CI usage](CI.md) and
[capture evidence](CAPTURE.md).

Use [support](../SUPPORT.md) and [security status](../SECURITY.md) with redacted,
synthetic reproductions.
