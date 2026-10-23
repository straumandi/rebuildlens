# Contract PR review follow-up

## Acceptance and approach

Review the issue #4 diff against its actual PR base and fix demonstrated boundary failures. Preserve generated contracts and the rebuildlens stack. Add regressions for each behavior fix, run the baseline and UI suites, then update the existing draft PR.

## Findings

- Response caps checked string length only after buffering the full body. Read bytes incrementally, cancel at the transport budget, and classify malformed JSON as a contract error.

## Verification

Passed `pnpm check`: 9 Rust tests, 24 contract/response tests, real Turbo 2.10.13 adapter capture and 2 integrations. Passed `pnpm check:ui`: 9 journeys. Base remains `fix/a11y-baseline` while draft #20 is open.

Passed `pnpm audit --audit-level high` in all three repos. Full local `pnpm check:security` is blocked by missing pinned scanner binaries (`actionlint` is not installed); the shared installer supports Linux x64 only. GitHub CI must confirm the security gate for the pushed revisions.
