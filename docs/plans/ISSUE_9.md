# Turbo explanation semantics (#9)

Base: main (originally stacked on fix/a11y-baseline). Scope excludes #8 capture
manifest/completeness/comparability parser changes and #13's standalone Next.js
feasibility work.

Acceptance: expanded native outcomes; HIT priority; unknown missing evidence;
native graph correlation; outer/inner separation; stable vocabulary/order/cost;
property/negative evidence invariants.

Approach: preserve tagged report rules/contracts, tighten paired known-value
comparisons and persistent edges, combine task warnings within the contract bound,
and add non-mutating real Turbo scenarios plus test-only property generation.

Risks: raw summary parsing still has separate #8 compatibility/completeness work;
no fixture implies remote/CI availability or Next.js internals. Native interruption
can exit0 with no completed tasks. Exact external-lock/runtime-toolchain and Linux
combinations need more real evidence; don't convert absence to a positive result.

Verification: pnpm check; pnpm check:ui; pnpm check:security; explicit native corpus
recording; real three-build existing adapter check; Rust examples/property invariants.
Details, reproducible commands and scope in docs/TURBO_SEMANTICS.md.

Handoff: pnpm check passed (18 Rust tests including property cases, existing
three-build adapter plus 14 expanded native runs and actual SIGINT, generated
contracts, lint/types/build and two API/export integration tests). pnpm check:ui
passed nine browser journeys; UI components are unchanged. Explicit --record
regenerated sanitized native evidence on macOS arm64 / Node26.3.0 / Turbo2.10.13.
Separate rule/corpus review found two weak native assertions; both now assert exact
observed outcomes. Final self-review passed. Local security is blocked by missing
actionlint (ENOENT); later scanners did not run. Linux x64 and additional external
lock/runtime/toolchain variants remain required evidence; #8 is a separate pending
capture-validation dependency. No imported/user commands or caches were executed.

The new proptest1.12.0 dependency is test-only, with Cargo.lock pinning its graph.
Alternatives/trial rationale are in TURBO_SEMANTICS.md; shared engineering policy
files remain unchanged. Reproduce with pnpm install --frozen-lockfile, pnpm check,
pnpm check:ui, pnpm check:security and the explicit --record command above.

Merge preparation: Linux CI exposed differing SIGINT inheritance in the controlled
npm-launched fixture. The waiting fixture now registers an explicit SIGINT handler
before its ready marker. The owned process-group interrupt and the10s deadline
remain unchanged; timeout failures include bounded native output for diagnosis.
Local baseline passed; this requires a fresh Linux CI run before merge.
The diagnostic CI rerun showed no ready marker: GitHub Actions makes Turbo's auto
log order grouped even with --ui=stream. Cancellation now explicitly requests
--log-order=stream, so the ready marker is observable before the waiting task ends.
The unchanged14-run corpus and SIGINT case pass with CI=true GITHUB_ACTIONS=true.

Completion: the remaining lock/toolchain evidence is now native. Probing Turbo
2.10.13 showed that a locked external version edit changes the per-task
external-dependency hash and key; .node-version as a global dependency and root
engines change the key; an undeclared toolchain file or a different Node on PATH
keeps the key and replays the old output. The corpus asserts all of these (18 runs
in normal mode, 19 with --alt-node, which recorded v22.21.0 output replayed under
v26.3.0). Native output now scrubs the resolved npm path and home directory; the
earlier corpus held /opt/homebrew/bin/npm. Reproduce with
node scripts/test-turbo-semantics.mjs --record --alt-node <second Node bin dir>.
