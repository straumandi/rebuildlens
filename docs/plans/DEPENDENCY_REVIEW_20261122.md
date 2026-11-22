# Dependency PR review - 22 November 2026

Combines and verifies open Dependabot PRs #64–#70 on `main` (`c922624`):

- Cargo: `uuid` `1.29.2 -> 1.29.3` (#64), `clap` `4.6.7 -> 4.6.8` (#65, includes `syn` `3.0.10`)
- npm/tooling: `vite` `^8.3.5 -> ^8.3.8` (#66), `turbo` `2.11.10 -> 2.11.11` (#67), `@tailwindcss/vite` `4.3.4 -> 4.3.5` (#68, aligned `tailwindcss` to `4.3.5` to avoid duplicate lockfile entries), `oxfmt` `0.75.0 -> 0.79.0` (#69), `oxlint-tsgolint` `7.0.2005 -> 7.0.2007` (#70).

## Acceptance and risk

- Update exact reviewed tool pins in `.engineering/policy.json` (`oxfmt` `0.79.0`, `oxlint-tsgolint` `7.0.2007`) without altering shared-file hashes, lint rules, or required checks.
- Keep `tailwindcss` and `@tailwindcss/vite` aligned at `4.3.5` in `package.json` and `pnpm-lock.yaml`.
- Verify `turbo` `2.11.11` against the real non-mutating Turbo semantic corpus (`pnpm test:adapter`) while keeping historical `2.10.13` recordings and `VERIFIED_TURBO` unchanged (`docs/TURBO_COMPATIBILITY.md` stays honest about the full compatibility matrix).

## Verification (macOS arm64, Node 22.21.0, pnpm 11.25.0, Rust 1.99.1)

- Passed: `pnpm install --frozen-lockfile`, `pnpm check` (policy/tooling, `oxfmt 0.79.0`, `oxlint` + `tsgolint 7.0.2007`, `tsc`, Rust fmt/clippy/tests/build, schema contracts, `vite 8.3.8` web + site builds, real `turbo 2.11.11` semantic corpus, 21 integration tests).
- Passed: `pnpm check:ui` (16/16 Playwright journeys across themes, keyboard, mobile, 320 px zoom, axe).
- Passed: `pnpm package`, `pnpm smoke:package` (6/6 checks), `CI=1 pnpm test:packaged-ui` (3/3 live packaged journeys).
- Pending in CI: Linux x64 `check`, `test:visual` in the pinned container, `security` scanners, and `quality-gate`.
