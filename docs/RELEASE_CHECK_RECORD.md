# Release/support check record

## 0.3.3 release candidate (27 December 2026)

Checked at `efc3693`; only this record and the date in the changelog were changed afterwards. The tagged commit's own evidence is its
_Release archives (manual)_ run. This record does not approve publication.

| Item                          | Result                                                                                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Environment                   | macOS arm64, Rust 1.99.1, Node 26.15.1, pnpm 11.25.0                                                                                                   |
| `pnpm check`                  | passed                                                                                                                                                 |
| `pnpm check:ui`               | passed, 23 journeys                                                                                                                                    |
| `pnpm test:visual`            | 15 views unchanged                                                                                                                                     |
| Clean package and smoke       | passed, 6 checks, `sourceDirty: false`, 141 inventory components                                                                                       |
| `pnpm smoke:npm`              | passed with the macOS package from this archive                                                                                                        |
| VS Code 1.151.1               | RebuildLens as a server for all projects, before the version change: the new program finds the builds of the open folder, the published 0.3.2 does not |
| Gemini CLI 0.74.1             | extension installed, connected and skill found, with the published 0.3.2                                                                               |
| Cursor editor                 | **not tested**; it is not installed on this computer                                                                                                   |
| Claude plugin directory check | `claude plugin validate ./skills --profile directory --strict` reports nothing                                                                         |
| MCP Registry                  | `npm/server.json` accepted by `mcp-publisher validate`; not published yet                                                                              |
| `pnpm test:packaged-ui`       | passed, 23 journeys                                                                                                                                    |
| Compatibility                 | the report of the example differs from the one of the published 0.3.2 archive only in the program version                                              |
| `pnpm compat:matrix`          | not run again; the supported Turbo versions and the adapter did not change since 0.3.0                                                                 |
| `pnpm audit`                  | passed at level high                                                                                                                                   |
| `pnpm check:security`         | not run locally; see the PR's `security` job                                                                                                           |
| Linux x64 archive             | not run locally; see the PR's CI                                                                                                                       |
| Publication                   | **Not performed**                                                                                                                                      |

Known limitations: archives are not signed or notarized.

## 0.3.2 release candidate (26 December 2026)

Checked at `294fb8c`; only this record was added afterwards. The tagged commit's own evidence is its
_Release archives (manual)_ run. This record does not approve publication.

| Item                    | Result                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Environment             | macOS arm64, Rust 1.99.1, Node 26.15.1, pnpm 11.25.0                                                               |
| `pnpm check`            | passed                                                                                                             |
| `pnpm check:ui`         | passed, 23 journeys                                                                                                |
| `pnpm test:visual`      | 15 views unchanged                                                                                                 |
| Clean package and smoke | passed, 6 checks, `sourceDirty: false`, 141 inventory components                                                   |
| `pnpm smoke:npm`        | passed with the macOS package from this archive                                                                    |
| Closed output           | the published 0.3.1 can end the local session; the new test fails on the old code and passes on the new            |
| MCP Registry            | `npm/server.json` accepted by `mcp-publisher validate`; not published yet                                          |
| `pnpm test:packaged-ui` | passed, 23 journeys                                                                                                |
| Compatibility           | the report of the example in 0.3.2 differs from the one of the published 0.3.1 archive only in the program version |
| `pnpm compat:matrix`    | not run again; the supported Turbo versions and the adapter did not change since 0.3.0                             |
| `pnpm audit`            | passed at level high                                                                                               |
| `pnpm check:security`   | not run locally; see the PR's `security` job                                                                       |
| Linux x64 archive       | not run locally; see the PR's CI                                                                                   |
| Publication             | **Not performed**                                                                                                  |

Known limitations: archives are not signed or notarized.

## 0.3.1 release candidate (26 December 2026)

Checked at `d9e669c`; only this record and a fix in the npm smoke test were added
afterwards. The tagged commit's own evidence is its
_Release archives (manual)_ run. This record does not approve publication.

| Item                    | Result                                                                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Environment             | macOS arm64, Rust 1.99.1, Node 26.15.1, pnpm 11.25.0                                                                                                          |
| `pnpm check`            | passed                                                                                                                                                        |
| `pnpm check:ui`         | passed, 23 journeys                                                                                                                                           |
| `pnpm test:visual`      | 15 views unchanged                                                                                                                                            |
| Clean package and smoke | passed, 6 checks, `sourceDirty: false`, 141 inventory components                                                                                              |
| `pnpm smoke:npm`        | passed with the macOS package from this archive                                                                                                               |
| npm, version 0.3.0      | the nine published Lens packages are identical to the tested files; `npx @straumandi/rebuildlens` runs on macOS arm64 and in `node:24-bookworm` for Linux x64 |
| `pnpm test:packaged-ui` | passed, 23 journeys                                                                                                                                           |
| Compatibility           | the report of the example in 0.3.1 differs from the one of the published 0.3.0 archive only in the program version                                            |
| `pnpm compat:matrix`    | not run again; the supported Turbo versions and the adapter did not change since 0.3.0                                                                        |
| `pnpm audit`            | passed at level high                                                                                                                                          |
| `pnpm check:security`   | not run locally; see the PR's `security` job                                                                                                                  |
| Linux x64 archive       | not run locally; see the PR's CI                                                                                                                              |
| Publication             | **Not performed**                                                                                                                                             |

Known limitations: archives are not signed or notarized.

## 0.3.0 release candidate (24 December 2026)

Checked at `e4d7491`; only this record and the two site images were added afterwards. The tagged
commit's own evidence is its _Release archives (manual)_ run. This record does not approve publication.

| Item                    | Result                                                                                                                                                                                 |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Environment             | macOS arm64, Rust 1.99.1, Node 26.15.1, pnpm 11.25.0                                                                                                                                   |
| `pnpm check`            | passed                                                                                                                                                                                 |
| `pnpm check:ui`         | passed, 23 journeys                                                                                                                                                                    |
| `pnpm test:visual`      | 13 views unchanged; the two site images changed only in the version of the download commands, both reviewed                                                                            |
| Clean package and smoke | passed, 6 checks, `sourceDirty: false`, 141 inventory components                                                                                                                       |
| `pnpm test:packaged-ui` | passed, 23 journeys                                                                                                                                                                    |
| Compatibility           | reports written by the published 0.1.0, 0.1.1, 0.1.2, 0.2.0 and 0.2.1 archives match the report format of 0.3.0; `compare --json` differs from all of them only in the program version |
| `pnpm compat:matrix`    | not run again; the supported Turbo versions and the adapter did not change since 0.2.1                                                                                                 |
| `pnpm audit`            | passed at level high                                                                                                                                                                   |
| `pnpm check:security`   | not run locally; see the PR's `security` job                                                                                                                                           |
| Linux x64               | not run locally; see the PR's CI                                                                                                                                                       |
| Publication             | **Not performed**                                                                                                                                                                      |

Known limitations: archives are not signed or notarized.

## 0.2.1 release candidate (24 December 2026)

Checked at `421288a`; only this record and the two site images were added afterwards. The tagged
commit's own evidence is its _Release archives (manual)_ run. This record does not approve publication.

| Item                    | Result                                                                                                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Environment             | macOS arm64, Rust 1.99.1, Node 26.15.1, pnpm 11.25.0                                                                                                                      |
| `pnpm check`            | passed                                                                                                                                                                    |
| `pnpm check:ui`         | passed, 23 journeys                                                                                                                                                       |
| `pnpm test:visual`      | 13 views unchanged; the two site images changed only in the version of the download commands, both reviewed                                                               |
| Clean package and smoke | passed, 6 checks, `sourceDirty: false`, 141 inventory components                                                                                                          |
| `pnpm test:packaged-ui` | passed, 23 journeys                                                                                                                                                       |
| Compatibility           | reports written by the published 0.1.0, 0.1.1, 0.1.2 and 0.2.0 archives match the report format of 0.2.1; `compare --json` differs from 0.2.0 only in the program version |
| `pnpm compat:matrix`    | passed, 6 combinations including Turbo 2.11.17 (in the PR before this one)                                                                                                |
| `pnpm audit`            | passed at level high                                                                                                                                                      |
| `pnpm check:security`   | not run locally; see the PR's `security` job                                                                                                                              |
| Linux x64               | not run locally; see the PR's CI                                                                                                                                          |
| Publication             | **Not performed**                                                                                                                                                         |

Known limitations: archives are not signed or notarized.

## 0.2.0 release candidate (24 December 2026)

Checked at `4f73f7c`; only this record and the two site images were added afterwards. The tagged
commit's own evidence is its _Release archives (manual)_ run. This record does not approve publication.

| Item                    | Result                                                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Environment             | macOS arm64, Rust 1.99.1, Node 26.15.1, pnpm 11.25.0                                                                            |
| `pnpm check`            | passed                                                                                                                          |
| `pnpm check:ui`         | passed, 23 journeys                                                                                                             |
| `pnpm test:visual`      | 13 views unchanged; the two site images changed only in the version of the download commands, both reviewed                     |
| Clean package and smoke | passed, 6 checks, `sourceDirty: false`, 141 inventory components                                                                |
| `pnpm test:packaged-ui` | passed, 3 journeys                                                                                                              |
| Compatibility           | reports written by the published 0.1.0, 0.1.1 and 0.1.2 archives open in 0.2.0; `compare --json` gives the same report as 0.1.2 |
| `pnpm audit`            | passed at level high                                                                                                            |
| `pnpm check:security`   | not run locally; see the PR's `security` job                                                                                    |
| Linux x64               | not run locally; see the PR's CI                                                                                                |
| Publication             | **Not performed**                                                                                                               |

Known limitations: archives are not signed or notarized.

## 0.1.2 release candidate (24 December 2026)

Checked at `fc6b376`; only this record and the two site images were added afterwards. The tagged
commit's own evidence is its _Release archives (manual)_ run. This record does not approve publication.

| Item                    | Result                                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| Environment             | macOS arm64, Rust 1.99.1, Node 26.15.1, pnpm 11.25.0                                                        |
| `pnpm check`            | passed                                                                                                      |
| `pnpm check:ui`         | passed, 23 journeys                                                                                         |
| `pnpm test:visual`      | 13 views unchanged; the two site images changed only in the version of the download commands, both reviewed |
| Clean package and smoke | passed, 6 checks, `sourceDirty: false`, 141 inventory components                                            |
| `pnpm test:packaged-ui` | passed, 3 journeys                                                                                          |
| Compatibility           | reports written by the published 0.1.0 and 0.1.1 archives open in 0.1.2                                     |
| `pnpm audit`            | passed at level high                                                                                        |
| `pnpm check:security`   | not run locally; see the PR's `security` job                                                                |
| Linux x64               | not run locally; see the PR's CI                                                                            |
| Publication             | **Not performed**                                                                                           |

Known limitations: archives are not signed or notarized.

## 0.1.1 release candidate (23 December 2026)

Checked at `bc9442b`, the release PR's main commit; only this record was added afterwards. The
tagged commit's own evidence is its _Release archives (manual)_ run. This record does not
approve publication.

| Item                    | Result                                                                                   |
| ----------------------- | ---------------------------------------------------------------------------------------- |
| Environment             | macOS arm64, Rust 1.99.1, Node 22.21.0, pnpm 11.25.0                                     |
| `pnpm check`            | passed                                                                                   |
| `pnpm check:ui`         | passed, 16 journeys                                                                      |
| `pnpm test:visual`      | 13 views unchanged; the two site images changed only in the download link, both reviewed |
| Clean package and smoke | passed, `sourceDirty: false`, 141 inventory components                                   |
| `pnpm test:packaged-ui` | passed, 3 journeys                                                                       |
| `pnpm audit`            | passed at level high                                                                     |
| `pnpm check:security`   | not run locally; see the PR's `security` job                                             |
| Linux x64               | not run locally; see the PR's CI                                                         |
| Publication             | **Not performed**                                                                        |

Known limitations: archives are not signed or notarized.

## 0.1.0 release candidate (22 December 2026)

Checked at `505511f`, the release PR's main commit; only this record was added afterwards. The
tagged commit's own evidence is its _Release archives (manual)_ run. This record does not
approve publication.

| Item                        | Result                                                                                              |
| --------------------------- | --------------------------------------------------------------------------------------------------- |
| Environment                 | macOS arm64, Rust 1.99.1, Node 22.21.0, pnpm 11.25.0                                                |
| `pnpm check`                | passed                                                                                              |
| `pnpm check:ui`             | passed, 16 journeys                                                                                 |
| `pnpm test:visual`          | baselines updated; only the two site images changed, both reviewed                                  |
| Clean package and smoke     | passed, 6 checks, `sourceDirty: false`, 119 inventory components                                    |
| `pnpm test:packaged-ui`     | passed, 3 journeys                                                                                  |
| `pnpm audit`                | passed at level high                                                                                |
| Secret scan of full history | passed, Gitleaks 8.30.1, 187 commits on all refs before this PR                                     |
| `pnpm check:security`       | not run locally; see the PR's `security` job                                                        |
| Linux x64                   | not run locally; see the PR's CI                                                                    |
| macOS Gatekeeper            | browser-downloaded archives are blocked until the documented `xattr` step; `curl` downloads are not |
| Private security reporting  | **not verified**; possible only after the repository is public                                      |
| Publication                 | **Not performed**                                                                                   |

Known limitations: archives are not signed or notarized. None beyond the documented scope.

## Earlier record (October 2026)

Date: 26 October 2026. Base: origin/main at ce6bd3d. Issue #12 documentation PR;
this is a check record, not approval to release, publish Pages or change visibility.

Observed remotely: repository private, MIT license reported, no GitHub releases
listed. The main Engineering quality run 40250665818 (push of ce6bd3d) succeeded;
its Linux jobs are evidence for that commit, not for this branch, whose own CI run
must be read from the PR.

| Item                    | Local check / remaining gate                                                                                                                                                            |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rust                    | rustc 1.99.1 (pinned); locked Cargo graph                                                                                                                                               |
| JS                      | Node 22.21.0, pnpm 11.25.0; locked dependencies                                                                                                                                         |
| UI                      | React 19.3.1, Vite 7.3.7, Playwright 1.64.1 (Chromium), axe 4.14.0                                                                                                                      |
| Fixture                 | real Turbo 2.10.13 summaries (`fixtures/turbo`, regenerated by `pnpm demo:record`); report schema 1, capture manifest 1                                                                 |
| Platforms               | local macOS 27.0 arm64; Linux x64/glibc 2.39+ requires this branch's CI; no other platform claim                                                                                        |
| Packaged first use      | `pnpm package` and `pnpm smoke:package` (6 checks) passed; independent review in [FIRST_USE_REVIEW.md](FIRST_USE_REVIEW.md); inventory lists 119 components, all with declared licenses |
| Private security intake | **Blocked:** the private-vulnerability-reporting API returned 404; no public reporting email. The owner must choose and verify a private route before launch                            |
| Publication             | **Not performed:** no release, Pages or visibility change is authorized by this work                                                                                                    |
| Explanation semantics   | **Not claimed complete:** #9 (open PR #27) and #14 version/layout validation remain release work                                                                                        |

The MIT owner notice is unchanged. [Third-party notices](THIRD_PARTY_NOTICES.md)
keep the Octicons attribution and the [license review](LICENSE_REVIEW.md) records
asset provenance. Declared license metadata is not a legal clearance or proof that
every transitive notice is bundled.

Before public launch: verify the private intake from another account, inspect both
platform artifacts, checksums and inventories, finish the open release issues,
refresh this record for the final commit, and have Andi approve release, site and
visibility separately. Do not use this file to waive CI.

Local results for this branch are listed in the PR. `pnpm check:security` is
blocked locally because the pinned scanners (actionlint, zizmor, gitleaks,
cargo-deny) are not installed; the CI `security` job runs them.
