# Current implementation

The first source preview implements a useful comparison workflow; the broader implementation plan remains the target.

## Implemented

- Rust CLI and bounded Turbo 2.x/schema 1 summary parser, paired-task matching, deterministic findings, JSON Schema and report contracts.
- `rebuildlens record`: runs a Turbo build unchanged, preserves its exit status and logs (bounded), captures the summary atomically, and cancels only its own process group.
- Versioned capture manifests (producer, adapter, tool version, imported-summary origin, per-capability completeness) and immutable capture bundles; dry-run refusal, comparability checks and missing-evidence findings. See [capture evidence](CAPTURE.md).
- Changed file/dependency/configuration evidence, native dependency links, unmatched/missing evidence, actual cache outcomes, and explicit unknown causes.
- Authenticated, Host/Origin-checked loopback server. Browser evidence imports are analysis-only and cannot execute commands.
- [Threat model](engineering/THREAT_MODEL.md) with adversarial API/CLI tests, Fetch Metadata checks, Rust-side contract bounds on imported identifiers and terminal sanitizing.
- React task inspector, search/filters, evidence tabs, dependency navigation, copy, reviewed JSON export, light/dark themes, keyboard and mobile layouts.
- Matching static project site with the actual recorded explorer; README identity, contribution guide, private incubation and manual-only Pages workflow.
- Release archives for macOS arm64 and Linux x64 (binary, UI, recorded example, CycloneDX inventory, checksums), a packaged smoke test in CI, and an owner-triggered draft-release workflow. See [releasing](RELEASING.md).
- Reproducible real Turbo 2.10.13 fixture: initial build, cached unchanged build, changed-input build. Six tasks include direct changes, downstream links and unaffected cache hits.

## Validation

Seven Rust tests and two Node API/export integration tests pass. Three browser checks cover the recorded workflow in both themes, dependency navigation, export, mobile, live authenticated two-summary import, and the project site. Automated axe checks pass on inspected views; this is not comprehensive accessibility certification. Rust formatting/clippy, frontend type/format checks, and both production builds pass.

Local browser checks used Chromium 131 in separate invocations because the current Playwright browser could not be installed in this environment. CI uses Playwright-managed Chromium. CI status is separate from local results.

## Next

Validate additional Turbo versions and real project layouts; add a reviewed recording workflow; independently investigate standalone Next.js/CI evidence, then Nx and Gradle adapters. Add stronger capture completeness/provenance, a decision on npm distribution, and later runtime-cache instrumentation. Do not equate task-cache evidence with inner framework cache behavior.

The repository stays private. Neither the source preview nor its PR publishes Pages.
