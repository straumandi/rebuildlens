# Independent packaged first-use review — 26 October 2026

A separate reviewer with no prior context received only the macOS arm64 0.1.0
preview archive, its CycloneDX inventory and `SHA256SUMS`, verified them before
extracting, and followed the packaged README with an empty environment
(`env -i`, empty `PATH`): no Node, Rust, pnpm or Turbo was available.

| Command / observation                                   | Actual result                                                                                            |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `shasum -a 256 -c …SHA256SUMS` before extracting        | exit 0; archive and inventory OK                                                                         |
| `bin/rebuildlens --version`, `--help`                   | exit 0; help lists the commands and compare exit codes 0/1/2                                             |
| README `compare` on the bundled Turbo examples          | exit 0; 6 tasks: shared build/test input change, web build/test upstream hash change, api build/test HIT |
| Same with `--json`                                      | exit 0; valid JSON, `schemaVersion: 1`                                                                   |
| `--output report.html --html`, then the same path again | exit 0, then exit 2 with the file hash unchanged                                                         |
| `demo --no-browser`                                     | session link printed; `/` HTTP 200; `/api/report` 200 with the bearer token, 401 without; SIGINT exit 0  |
| Relative README links; support documents                | 26 of 26 resolve; SECURITY, SUPPORT, CONTRIBUTING, CODE_OF_CONDUCT and COMPATIBILITY present             |

No functional defect and no false claim was found: every document states that no
release is published and that no private security contact is verified.

Findings and resolution:

1. Refusing to overwrite an export printed "couldn't compare these builds" and a raw
   `File exists (os error 17)`, although the comparison succeeded. **Fixed:** the
   message now says the builds were compared, names the existing file and asks for a
   new `--output` path; the generic error header no longer claims a comparison failed.
   Regression assertion in `tests/integration.test.mjs`.
2. The README checksum step did not say the inventory must be downloaded too, so
   `shasum -c` failed with only the archive. **Fixed** in the README, with a
   documentation test.
3. The compatibility guide referred to an open PR by number. **Fixed:** it names the
   pending work (#9) instead.
4. `pnpm dev:site` was not labelled as a checkout command. **Fixed.**
5. CONTRIBUTING.md told contributors to "keep the repository private". **Reworded**
   as the owner's visibility decision.
6. The archive ships AGENTS.md, `docs/plans/*` and this review. **Open owner
   decision:** the README links AGENTS.md for contributors; whether internal plans
   belong in a user archive is left to the release review rather than changed here.

The review covers the analysis/install workflow on macOS arm64 only. It does not
establish Linux behaviour, `record` on a user project, a published release or a
security intake. The reviewer's temporary data was removed.
