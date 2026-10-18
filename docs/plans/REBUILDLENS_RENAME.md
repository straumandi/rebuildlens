# RebuildLens rename

Owner decision: 18 October 2026. Apply the product rename to draft PR #2.

## Acceptance criteria

- Product identity is RebuildLens in the CLI, application, site, banner, exports, examples, and project documentation.
- Cargo workspace/package/directory and executable references use `rebuildlens`; package metadata, theme/session keys, and download names agree.
- Preserve actual captured Turbo evidence and the unchanged report schema. This source preview has no published CLI compatibility alias.
- Preserve links and default Pages routing for the real `straumandi/cachewhy` repository. Repository administration is not performed by this branch change.
- Preserve the reviewed shared engineering files and their hashes across all three projects. Historical names in standard 1.0.0 are intentional, explained in the README.
- Remove old-brand raster captures instead of presenting them as current. Browser journeys generate fresh review artifacts; a future curated screenshot refresh must use real captures.

## Verification and handoff

Local frozen dependency install, policy consistency and two quality-gate tests, Oxfmt, Oxlint, strict TypeScript, and both production builds passed after the rename. An initial parallel invocation of the environment's pnpm wrapper triggered competing automatic installs; rerunning the install serially and invoking the installed tools completed cleanly. No dependency versions changed.

Rust and browser integration verification must run on the pushed commit in GitHub CI: this environment has no Cargo/Rust toolchain or browser executable. Do not treat the prior green run as evidence for this commit. Keep PR #2 draft until current required checks pass. No merge, release, Pages deployment, or visibility change is part of this task.
