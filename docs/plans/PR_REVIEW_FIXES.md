# PR review fixes — 26 October 2026

## Acceptance criteria

Review the current PR diff for introduced correctness and security defects in capture discovery, comparison selection, and exit policy. Reproduce confirmed findings, add focused regression coverage, and push only related fixes to the existing PR branch. Preserve unrelated work and leave owner merge decisions unchanged.

## Approach and risks

Read repository policy, PR context, CI and existing tests; seek a separate review pass. Check evidence and negative cases at I/O boundaries, especially cancellation, containment, bounded work and stale evidence. Keep generated contracts canonical. Avoid speculative rewrites.

## Verification and handoff

Run the documented baseline and browser checks on final code, plus real adapter/engine checks for changed risk areas. Record exact results and any blockers here before pushing. Existing CI was green at review start; this does not establish correctness of subsequent fixes.

## Confirmed findings and fixes

- Unmatched tasks incorrectly triggered `--fail-on miss`. Policies now require matched, known successful before outcomes; a real CLI regression covers the missing-before task.
- Unchecked manifest fields and incorrect UTF-16 clipping invalidated the entire catalog response. Validate metadata once when reading manifests and isolate malformed entries.
- Filesystem causes disclosed absolute capture paths. Catalog and comparison errors now redact the session folder; API negative cases cover symlinked manifests.
- Refreshed controls displayed replacement options while retaining deleted IDs internally. Show the unavailable ID explicitly and block comparison until a valid pair is chosen; browser regression exercises the submitted IDs.
- The CI example omitted the SBOM required by its checksum file and the parent capture directory. Add both steps and clarify policy semantics.

## Verification result

- `pnpm install --frozen-lockfile`: passed with pnpm 11.25.0.
- `pnpm check`: passed, including Rust 49 tests, generated contracts, actual Turbo 2.10.13 runs, and 21 integration tests.
- `pnpm check:ui`: passed, 12 tests, including both themes, keyboard, responsive layouts and axe.
- `pnpm format:check` and `git diff --check`: passed after documentation updates.
- `pnpm check:security`: blocked locally at `actionlint --version` (ENOENT); subsequent scanners did not run. GitHub must verify the pushed commit.
- Separate review and self-review completed. No schema field changes, so generated outputs are unchanged.

Remaining limits: the documented example has not run in a hosted workflow; it requires published release artifacts. No owner merge or release action was taken.
