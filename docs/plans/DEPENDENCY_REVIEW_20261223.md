# Dependency PR review - 23 December 2026

Combines and verifies the open Dependabot PRs #82 (GitHub Actions) and #83 (npm) on `main`.

Main changes: Vite 8.4, Playwright 1.65.2, Turbo 2.11.14, Oxlint 1.97.0, Oxfmt 0.82.0, Lucide 1.88.0, React Query 5.108.6 and Radix patch releases.

## Acceptance and risk

- Update the exact reviewed tool pins in `.engineering/policy.json` (`oxlint` 1.97.0, `oxlint-tsgolint` 7.0.2009, `oxfmt` 0.82.0). Shared-file hashes, lint rules and required checks are unchanged.
- Move the pinned visual-test image to the official Playwright `v1.65.2-noble` image, because the browser in the image must match `@playwright/test`. The digest was read from Microsoft's registry.
- Nine of fifteen visual baselines changed. Every difference was located and viewed: the only visible change is the font of two label styles (`.rule` and the step numbers) that fall back to the generic `monospace` family. Their CSS and the image's installed fonts are the same before and after, so the new Chromium selects a different default monospace font. Layout, text and icons are unchanged. The baselines were regenerated for that reason.
- `VERIFIED_TURBO` stays unchanged. The non-mutating corpus passes on Turbo 2.11.14, which is not the full compatibility matrix.
- `packages/ui/styles.css` differs only in whitespace inside one `calc()`, from the new formatter.

## Verification (macOS arm64, Node 22.21.0, pnpm 11.25.0, Rust 1.99.1)

- Passed: `pnpm install --frozen-lockfile`, `pnpm check`, `pnpm check:ui` (16/16 journeys), `pnpm package`, `pnpm smoke:package` (6/6), `pnpm test:packaged-ui` (3/3).
- Passed: `pnpm test:visual` against the regenerated baselines (15/15).
- Pending in CI: Linux x64 `check`, visual comparison, `security` scanners and `quality-gate`.
- The workflow action pins were compared with the tags of their official repositories.
