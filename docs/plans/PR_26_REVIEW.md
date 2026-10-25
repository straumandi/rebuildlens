# PR #26 review follow-up — 25 October 2026

Acceptance: incomplete/redacted native fields must stay unavailable; capture and
compare share task-identity validation; bundle files cannot block before a byte
limit. Nonempty fingerprint/completion predicates now drive completeness and
explanation decisions, duplicate/empty IDs are refused before writing, and Unix
regular-file opens use no-follow/nonblocking flags (existing libc dependency graph).
Equal known keys with missing inputs never claim a key change; empty upstream
hashes cannot create links. Invalid/reversed/overflowing duration spans are absent.

Verification: pnpm check includes new negative cases, existing real Turbo2.10.13
runs, contracts and API tests. pnpm check:ui is required separately. Local
check:security is blocked at actionlint ENOENT; later scanners did not run.
MacOS arm64 is local evidence; changed-commit Linux checks remain CI evidence.
Separate read-only review caught additional cases; targeted regressions protect them.

Recorder acceptance: own-command Summary-line attribution with canonical freshness;
leader/owned-group cleanup, signal exit preservation; bounded Git/directory/line
reads; validated imported recording metadata; Unicode-safe partial error handling.
Tests cover unrelated concurrent and preexisting symlink-directory summaries,
ordinary-exit descendants, signal exits, invalid manifests and Unicode errors.
Real Turbo record-before/change/record-after still passes without argv changes.
Detached sessions remain outside group containment. Native output is trusted build
output, not cryptographic attestation. Early/incomplete logs mark truncation.
