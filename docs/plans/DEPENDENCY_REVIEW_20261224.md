# Dependency PR review - 24 December 2026

Replaces the Dependabot PR #111, which could not pass: it updated `@playwright/test` without the pinned visual-test image, so the image had no matching browser.

Changes: Playwright 1.66.1, Vite 8.4.4, Turbo 2.11.17, Lucide 1.94.0, React Query 5.108.9, Radix Dialog 1.3.6 and Slot 1.5.4, Node and React types. Apart from Turbo, these are the versions ModuleLens and ResourceFitLens already use.

## Acceptance and risk

- Move the pinned visual-test image to the official Playwright `v1.66.1-noble` image (linux/amd64). The digest was read from Microsoft's registry and is the one the sibling projects pin.
- No visual baseline changed. All 15 comparisons pass against the existing images.
- Vite stays at 8.4.4 in the lockfile. 8.4.5 is three days old and inside the seven-day waiting period.
- `VERIFIED_TURBO` stays unchanged here. Turbo 2.11.17 is this repository's own tool; admitting it as a verified version needs the compatibility matrix (#95).

## Verification (macOS arm64, Node 26.15.1, pnpm 11.25.0, Rust 1.99.1)

- Passed: `pnpm check`, `pnpm check:ui` (23/23), `pnpm package`, the package smoke test (6/6), `pnpm test:packaged-ui` (23/23), `pnpm test:visual` (15/15).
- Runs in CI: Linux x64 `check`, `browser`, `visual`, `security` and `quality-gate` on Node 24.
