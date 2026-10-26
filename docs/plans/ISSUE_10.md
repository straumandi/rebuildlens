# Capture selection, partial results and CI comparison (#10)

Acceptance: list/open CLI captures with origin, project/build identity, command identity, time
and completeness; choose before/after without confusing recorded samples with live evidence;
targeted next actions for comparable, incompatible, failed/cancelled, partial, empty and
unsupported captures; the previous completed result stays distinct while a comparison is
pending; keyboard-navigable unknown causes and unmatched tasks; versioned JSON and exit
semantics with an explicit, independently tested stricter policy; a GitHub Actions example
without a hosted service or write token; offline reopening with visible provenance.

Approach: `catalog.rs` lists a session folder's immediate bundle directories by manifest only
(ready / empty / invalid, ≤ 200, no symlinks, no absolute paths) and resolves API IDs back to
directories inside that folder; comparison re-verifies both bundles with `bundle::open`.
`rebuildlens open <folder>` serves that folder; `/api/report` returns 404 when a session starts
without a comparison so the browser shows an empty state instead of the recorded sample.
`policy.rs` implements `--fail-on none|regression|miss`; unmatched, failed and unknown statuses
never match. The browser adds a `Captures` feature module, per-run provenance, unknown/unmatched
filters with counts, and offline report reopening. Report schema is unchanged (version 1).

Risks: the same-version check in the picker mirrors the engine's comparability rule and is a
convenience only; the engine remains authoritative. Explanation semantics are #9 (draft PR
#27); this change does not alter rules. Recorded command text is never shown, only program
name and argument count. Linux x64 is covered by CI, not run locally.

Verification: `cargo test` (catalog states, ID containment, limits, policy matrix);
`node --test tests/captures.test.mjs` (real `open` session, listing, compare by ID, refused
IDs/extra fields/cross-site, exit codes 0/1/2 with JSON on stdout); Playwright capture-folder
journey in both themes (keyboard selection, blocked same-capture pair, held then failed
comparison keeps the previous result, unknown-cause filter, export and offline reopen, axe,
mobile width); `pnpm check`; `pnpm check:ui`.
