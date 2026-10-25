# Trust, input-boundary and export-privacy hardening

Issue #5. Branch `fix/trust-boundary-hardening`, stacked on the unmerged preview branch `feat/local-comparison-preview` (which contains #4's generated contracts).

## Acceptance criteria

- A concise threat model covers the local session, browser bootstrap, imported summaries, secrets in summaries, filesystem writes, terminal output and exports: [THREAT_MODEL.md](../engineering/THREAT_MODEL.md). There is no executable tooling yet; #7 must extend the model first.
- Regression tests cover same-length/missing-scheme credentials, cross-site `Sec-Fetch-Site`, sibling-port and `null` origins, malformed/wrong-type/oversized/over-long summaries, command and environment text never copied, inert imported markup, terminal injection through task IDs, planted symlinks at export paths, endless inputs and missing UI assets.
- Rust enforces the report contract's bounds on imported identifiers (previously only the browser did), using the same constants as the schema annotations, and rejects rather than truncates them.
- Imports stay analysis-only; no new execution endpoint.
- Property tests protect the summary parser and sanitizer invariants.

## Findings fixed

- `/api/compare` returned axum plain text for malformed or wrong-type bodies.
- Imported identifiers over the contract bound passed the Rust engine, so `compare --open` could serve a report the browser then rejected.
- Timestamp differences could overflow to infinity and serialize as `null` without being marked unavailable deliberately.
- Terminal output kept Unicode bidirectional overrides.
- The export warning mentioned "image identities" (ResourceFitLens copy) instead of the identifiers RebuildLens actually exports.

## Verification

- `cargo test`: bounds and rejection, schema agreement, overflowing durations, constant-time comparison, sanitizer; proptest over field mutations of a real-shaped summary pair.
- `pnpm test:integration`: existing integration plus `tests/trust.test.mjs` against the real binary.
- `pnpm test:adapter`: three real Turbo builds still produce the recorded findings.
- `pnpm check:ui`: existing export preview and import journeys.

## Tool decision: proptest

proptest is added as a Rust dev-dependency for the summary-parser and sanitizer invariants: it generates structured mutations and shrinks a failure to a minimal input. quickcheck has weaker string strategies and shrinking; cargo-fuzz needs nightly and a separate harness; bolero adds more machinery than these pure functions need. It does not ship in the binary. TOOLING.md is a shared, hash-checked standard, so this record stays here until a coordinated standard update adds the row in all three repositories.
