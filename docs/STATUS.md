# Current implementation

This is a main-based packaged preview, not a published release. Exact check
evidence for a commit lives in [the release record](RELEASE_CHECK_RECORD.md);
refresh it for each release candidate instead of copying old results. The broader
[implementation plan](IMPLEMENTATION_PLAN.md) remains the target design.

## Implemented

- Rust CLI and bounded Turbo 2.x/schema 1 summary parser, paired-task matching, deterministic findings, JSON Schema and report contracts.
- `rebuildlens record`: runs a Turbo build unchanged, preserves its exit status and logs (bounded), captures the summary atomically, and cancels only its own process group.
- Versioned capture manifests (producer, adapter, tool version, imported-summary origin, per-capability completeness) and immutable capture bundles; dry-run refusal, comparability checks and missing-evidence findings. See [capture evidence](CAPTURE.md).
- Changed file/dependency/configuration evidence, native dependency links, unmatched/missing evidence, actual cache outcomes, and explicit unknown causes.
- Authenticated, Host/Origin-checked loopback server. Browser evidence imports are analysis-only and cannot execute commands.
- [Threat model](engineering/THREAT_MODEL.md) with adversarial API/CLI tests, Fetch Metadata checks, Rust-side contract bounds on imported identifiers and terminal sanitizing.
- React task inspector, search/filters (executed, changed inputs, unknown cause, unmatched), evidence tabs, dependency navigation, copy, reviewed JSON export, offline reopening of exported reports, per-build provenance, light/dark themes, keyboard and mobile layouts.
- `open <folder>`: a capture picker that lists bundles with state, provenance and completeness, explains interrupted/empty/partial/unsupported captures, and keeps the previous comparison while a new one is pending.
- CI semantics: versioned `--json` report, exit 0/1/2 with an explicit `--fail-on regression|miss` policy, and a [GitHub Actions example](CI.md).
- Matching static project site with the actual recorded explorer; README identity, private incubation and manual-only Pages workflow.
- [Compatibility/troubleshooting](COMPATIBILITY.md), contributor/support/conduct guidance and non-sensitive bug/feature issue forms. Private security intake is **blocked** until the owner verifies a route; see [SECURITY.md](../SECURITY.md).
- Release archives for macOS arm64 and Linux x64 (binary, UI, recorded example, CycloneDX inventory, checksums), a packaged smoke test in CI, and an owner-triggered draft-release workflow. See [releasing](RELEASING.md).
- Reproducible real Turbo 2.10.13 fixture: initial build, cached unchanged build, changed-input build. Six tasks include direct changes, downstream links and unaffected cache hits.

## Validation

Visual baselines run in a pinned container ([visual testing](VISUAL_TESTING.md)), live journeys also run against the packaged binary, and a manual [accessibility record](ACCESSIBILITY.md) accompanies axe. `pnpm check` runs the Rust unit and property tests, real Turbo adapter capture, contract checks, and the API, trust, capture, recording and capture-folder integration tests. `pnpm check:ui` runs the Playwright journeys: the recorded workflow in both themes, dependency navigation, export, mobile, the live two-summary import, the capture folder picker (both themes, keyboard, pending and failed comparisons, offline reopening) and the project site. Automated axe checks pass on inspected views; this is not comprehensive accessibility certification. CI status is separate from local results.

## Next

Real Next.js/React/Node layouts are verified on Turbo 2.9.18, 2.10.13 and 2.11.10 with npm and on 2.11.10 with pnpm ([matrix](TURBO_COMPATIBILITY.md), #14). Release-quality UI states and pinned visual baselines are in place (#11). Release work still open: the owner-operated publication checklist (#15; see [release readiness](RELEASE_READINESS.md)). Later: Nx and Gradle adapters and runtime-cache diagnostics (#16–#18). Do not equate task-cache evidence with inner framework cache behavior.

No release, package or Pages publication has been performed; the repository stays private until Andi decides otherwise.
