# v0.1 release readiness and owner publication sequence (#15)

## Launch record - 0.1.0

RebuildLens 0.1.0 is public. Everything below this section is the dated preparation record, kept for history; statements there about a private repository, a blocked security route or pending steps are superseded.

- **Tag and builds:** `v0.1.0` points to `479ca1d`. The [dry run](https://github.com/straumandi/rebuildlens/actions/runs/51077273443) and the [release run](https://github.com/straumandi/rebuildlens/actions/runs/51078190165) passed the package smoke tests on macOS arm64 and Linux x64. The extracted release archives were identical to the inspected dry-run archives.
- **Secret scan:** pinned Gitleaks 8.30.1 found no leaks in 189 commits across every ref, including merge commits and pull request refs, after tagging. The release archives and CI logs were clean. In issue and pull request text it flagged only commit hashes in Dependabot changelog links.
- **Visibility:** public since 22 December 2026. Private vulnerability reporting is enabled and the CI of all external contributors needs approval. No test report from a second account was sent.
- **Release and site:** published on 23 December 2026: [release](https://github.com/straumandi/rebuildlens/releases/tag/v0.1.0), [site](https://straumandi.github.io/rebuildlens/) ([Pages run](https://github.com/straumandi/rebuildlens/actions/runs/51218477236)).
- **Public smoke:** signed-out downloads of both archives matched their checksums and the inspected files. `--version` ran on macOS arm64 and in an Ubuntu 24.04 x64 container; `compare` on the bundled Turbo summaries exited 0 on macOS. The live site loaded without failed requests and its links resolved. Phone width and both themes were not rechecked on the live site.

## Current candidate preparation - 15 November 2026

Based on main `4c2c98e`; the PR records the final tested head and fresh CI. All functional launch issues are closed. Publication preparation (#15) and release tracker #19 remain open. This is the recommended first 0.1 candidate: comparison and inspection require no Node, Rust, Turbo or Docker installation.

- Full fetched history: pinned Gitleaks 8.30.1 scanned 117 commits with `git --log-opts=--all --redact` and found no leaks. This covers fetched refs at this audit time, not future commits, unfetched refs or third-party services. The PR security workflow scans the current source tree; repeat the full-history audit on the final publication refs.
- Package acceptance now checks **both** archive and inventory checksums, exact embedded/sidecar inventory bytes, product/version and source provenance, and every shipped file for this builder's checkout/home paths.
- Inventory properties `sourceCommit`, `sourceTree` and `sourceDirty` identify the source base and whether local changes were present. A dirty build is development evidence; the owner must use a clean reviewed commit for publication. Checksums and this metadata are not signatures or third-party attestations.
- Repository settings were read, not changed: private, no Pages site, no topics. History rewriting, private security-intake verification, visibility, release publication and Pages remain owner-operated steps. The prior owner decision about author e-mail is preserved; no history was rewritten.
- Final native archive, browser and CI evidence is linked in the PR and the [candidate plan](plans/V01_RELEASE_CANDIDATE.md). An unrun or failed check is still a blocker.
- **22 December 2026 owner decisions:** keep the existing repository and its full history, and leave the institutional author e-mail in old commits. This replaces the 3 November decision to rewrite authorship; no history is rewritten. Pinned Gitleaks 8.30.1 over mirror clones with every ref, including pull request refs, found no leaks in 187 commits on 22 December with `main` at `59748f0`. Repeat it after this PR merges, right before the visibility change.
- **0.1.0 release PR:** the documents and site in the tagged commit describe the published release. They are accurate once the repository is public, private vulnerability reporting is enabled and the draft release is published, so do those together, in the order below. The PR does not tag, publish or change visibility.

## Earlier preparation record

The following dated audit is retained for history; its open-issue counts, versions and pending scans are **not** the current candidate verdict. Use the current section and final PR evidence above.

Prepared 26 October 2026 on the #12 documentation branch, based on `main` at
`ce6bd3d`, whose Engineering quality run
[40250665818](https://github.com/straumandi/rebuildlens/actions/runs/40250665818)
succeeded. This record prepares publication. **It does not authorize it.** No
visibility, release, package or Pages change was made. Every step in
[the owner sequence](#owner-operated-sequence) waits for Andi's explicit decision.

## Readiness at a glance

| Area                    | State                                                                                                                                                                         |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Launch issues           | **Not ready.** Checked 3 November 2026. Open: #14 (compatibility matrix merged in PR #43; issue not yet closed), #15 (this checklist). #4, #5, #6, #9, #11 and #12 are closed |
| Required PR gate        | Ruleset "Protect main" active: PR required, `quality-gate` check required, review threads resolved, no deletion or force push                                                 |
| Secrets in history      | None found by pattern scan; full `gitleaks git` history scan **pending** (see below)                                                                                          |
| Personal data           | **Owner decision:** an institutional e-mail address is the author of 39 commits                                                                                               |
| Release artifacts       | macOS arm64 archive audited: no build-machine paths, credentials or session tokens; Linux x64 must be inspected from the release dry run                                      |
| Static site             | Recorded real Turbo fixture only, `/rebuildlens/` base path, one origin and no API calls (tested); setup copy corrected in #41                                                |
| Private security intake | **Blocked:** private-vulnerability-reporting API returns 404; no route verified ([SECURITY.md](../SECURITY.md))                                                               |
| Pages capability        | **Unconfirmed:** no Pages site exists and the account plan is not visible to the API token; private-repository Pages needs a paid plan                                        |
| Package names           | No npm package or crate is planned for v0.1. The names were unregistered on 23 October 2026 ([releasing](RELEASING.md)); availability is not ownership                        |

## Audit: repository history

Method: `git log --all -p` over all 74 commits on every fetched ref, searched for
GitHub/npm/Slack/OpenAI/AWS token formats, private-key headers, bearer and session
credentials, absolute home paths and e-mail addresses.

- **Credentials and paths:** none found.
- **Author identities:** 19 commits use the GitHub no-reply address, 11 are Dependabot,
  5 are an agent identity, and **39 use an institutional e-mail address**, including
  new commits, because the local git identity still uses it. Publishing the
  repository publishes these addresses. Accept it or rewrite authorship before the
  visibility change (a rewrite changes commit IDs and merged-PR history), and switch
  to the no-reply address for future commits.
- **Captured evidence:** `fixtures/turbo/*.json` are summaries of throwaway packages
  generated by `pnpm demo:record`; `fixtures/next-standalone` is a minimal
  repository-authored app. Neither contains private source.
- **Limitation:** CI's `gitleaks dir` scans the current tree, not history. Run
  `gitleaks git --redact` (pinned 8.30.1) over the full history before the visibility
  change; rotate any real secret rather than only deleting it.

## Audit: release artifacts

`pnpm package` + `pnpm smoke:package` on macOS 27 arm64: 77 files, 6 smoke checks
passed. Every extracted file was searched for the build checkout, home directory,
credentials and session tokens: none found. The archive holds no `node_modules`
(compare needs no tools), so the shim leak found in ModuleLens does not apply here.
Archives are not code-signed or notarized; provenance is SHA256SUMS plus the
CycloneDX inventory (119 components with declared licenses).

## Release candidate versus published scope

Scope: [compatibility](COMPATIBILITY.md) and [status](STATUS.md). Turbo 2.x summary
schema 1 with the 2.10.13 fixture; task-cache evidence only; macOS arm64 and Linux x64
archives; `record` on macOS/Linux. Not in scope and stated as such: inner Next.js or
bundler caches, remote cache storage, Nx, Gradle, runtime diagnostics, Windows, npm or
crates. The [release check record](RELEASE_CHECK_RECORD.md) needs a new section for
the tagged commit with its CI runs and both platforms' smoke results.

## Prepared materials

- **Release notes:** the `Unreleased` section of [CHANGELOG.md](../CHANGELOG.md) is the
  draft. Move it under the version in the release PR and lead with the user journey:
  compare two real Turbo runs and see which declared input or upstream hash made a
  task execute.
- **Repository description (proposed):** "Your build ran again. Find out why: compare
  real Turbo run summaries in a local, evidence-based inspector." The current
  description ("…rebuilt everything") overstates the typical case.
- **Proposed topics:** `turborepo`, `build-cache`, `monorepo`, `developer-tools`, `rust`,
  `cli`. Not applied; changing repository settings is the owner's action.
- **Package metadata:** `Cargo.toml` now names the repository; license MIT; version 0.1.0.
- **Screenshots:** `assets/inspector-preview.webp`, `brand-preview.webp`,
  `site-preview.webp`, all from the recorded fixture.
- **Concise demo:** `bin/rebuildlens demo`. Core concept in one line: one shared source
  edit makes two tasks miss on changed inputs and two downstream tasks miss on a changed
  upstream hash, while unrelated tasks stay cached; each finding links to the evidence.

## Owner-operated sequence

Each step needs Andi's explicit go-ahead. Stop at the first failure.

1. **Finish the open launch issues** listed above, or record an explicit scope decision.
2. **Prerequisites (owner decisions of 3 November 2026):** security route: GitHub
   private vulnerability reporting, enabled and verified in step 7; author e-mail:
   kept as is, no rewrite (22 December 2026);
   site: GitHub Pages, published only after the repository is public (step 9).
3. **History scan** with `gitleaks git --redact`; rotate anything real.
4. **Release PR** per [releasing](RELEASING.md#release-procedure-owner): version,
   changelog, release check record section; merge through the gate.
5. **Tag and dry run:** tag `v0.1.0`, run _Release archives (manual)_ with `publish`
   unchecked, inspect both artifacts (contents, inventories, checksums, smoke logs) and
   repeat the path/secret scan on the Linux archive.
6. **Draft release:** run it again with `publish` checked and review the draft.
7. **Visibility:** change the repository to public; confirm description and topics. Do
   not change visibility to work around a Pages limitation.
   Then enable private vulnerability reporting (Settings → Security) and send a test
   report from a second account; record receipt in SECURITY.md before announcing.
8. **Publish the release.**
9. **Pages:** select GitHub Actions as the source and run the manual site workflow with
   `publish_site=true` ([publishing](PUBLISHING.md)).
10. **Post-publication smoke:** from a clean machine and a signed-out browser, download
    both archives, verify `SHA256SUMS`, follow the README archive steps (expect the
    bundled `compare` to exit 0), and check the Pages URL, `/rebuildlens/` assets, links,
    both themes and a phone width. Attach the results to #15 and #19.

### Rollback

- Draft release: delete it. Published release with a defect: return it to draft or
  delete it and publish a patch version; never replace assets or move a published tag.
- Pages: disable it or re-run the workflow from the previous good commit.
- Visibility: switching back to private does not recall clones, forks, caches or search
  indexes. Treat anything published as public permanently and rotate exposed secrets.
