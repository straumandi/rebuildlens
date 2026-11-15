# Turbo 2.11.10 dependency review

Acceptance: actual runs still satisfy cached, changed-input, force, missing-output, uncached, failure and cancellation oracles. Every summary must identify the exact package.json producer pin; version ranges remain rejected. Historical 2.10.13 recordings stay unchanged.

The native harness hard-coded 2.10.13 and failed on the first real 2.11.10 summary. Read the exact producer pin from package.json while retaining the version assertion and all semantic assertions. Run the complete baseline, including the real Turbo corpus. Verification is recorded below before push.

The cleanup protocol double now uses the test runner's exact Node executable.
Its env-based shebang selected a different PATH runtime (Node 26 while the runner
used Node 22), and under concurrent builds the 600 ms deadline expired before
it wrote its container ID. All cleanup/deadline assertions and budgets remain.

Verification: frozen pnpm install and full `pnpm check` passed locally (macOS arm64,
Node 22.21.0), including Rust tests/build, contracts, production builds and the
real tool/API integration suites. The final cleanup test change additionally
passed `pnpm check:policy`; formatting passed. No visual snapshots were changed.
Browser, security and applicable Linux engine gates still require fresh CI;
no new real Docker/k6 run was performed locally for this tooling change.
