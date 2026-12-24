# Turbo compatibility matrix (#14)

Exact versions and layouts validated end to end with real builds. Reproduce with
`cargo build --locked && pnpm compat:matrix --out docs/evidence/compat-matrix.json`; the
script builds a temporary monorepo, installs it from the npm registry and never touches
your projects. Last recording: [evidence/compat-matrix.json](evidence/compat-matrix.json), 24 December 2026,
macOS 27 arm64, Node 26.15.1. An earlier recording with Node 22.21.0 and npm 10 (3 November 2026) covered every
version except 2.11.17 with the same results.

## Verified

| Package manager / layout                               | Turbo   | Summary schema | Result |
| ------------------------------------------------------ | ------- | -------------- | ------ |
| npm 11 workspaces: `apps/{web,app,api}`, `packages/ui` | 2.9.18  | `"1"`          | passed |
| npm 11 workspaces, same layout                         | 2.10.13 | `"1"`          | passed |
| npm 11 workspaces, same layout                         | 2.11.10 | `"1"`          | passed |
| pnpm 11 workspaces, same layout                        | 2.11.10 | `"1"`          | passed |
| npm 11 workspaces, same layout                         | 2.11.17 | `"1"`          | passed |
| pnpm 11 workspaces, same layout                        | 2.11.17 | `"1"`          | passed |

The monorepo is the target audience in miniature: `apps/web` is a Next.js 16.4.3 App Router
app (static export), `apps/app` a React 19.3.1 + Vite 7.3.7 app, `apps/api` a Node service
compiled with TypeScript 5.9.3 and tested with `node --test`, and `packages/ui` a shared
React component package. Eight tasks (`build`, `test` per package). No JVM is involved.

Other Turbo 2.x versions are still parsed, but every report from them carries the warning
"Turbo X is not in the verified set (2.9.18, 2.10.13, 2.11.10, 2.11.17)". Turbo 1.x, dry runs and
mixed versions are refused.

## Investigations reproduced from real summaries

Each combination checks these explanations against the change that was actually made:

| Investigation                                | What RebuildLens reports                                                                                                                                                                                 |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First rebuild of a fresh Next.js app         | `@compat/web#build`/`#test` miss with **changed inputs** `next-env.d.ts` and `tsconfig.json`: `next build` writes them on its first run. Every other task is reused; a further rebuild reuses everything |
| Edit `packages/ui/src/Button.tsx`            | `@compat/ui#build`/`#test`: **changed input** naming `src/Button.tsx`. `@compat/web#*` and `@compat/app#*`: **upstream link** to the changed hash. `@compat/api#*`: reused                               |
| Edit a root `README.md` (not an input)       | Every task reused                                                                                                                                                                                        |
| Relocated checkout (another directory)       | Every task matched by `package#task`; nothing reported as unmatched                                                                                                                                      |
| Next.js `out/` neither an output nor ignored | `@compat/web#build` misses on every build: **changed inputs** list 17 files under `out/`, the previous build's own export. Fix: declare `out/**` in `outputs` and ignore it                              |

Exported reports from every investigation were checked for the checkout path and command
text: neither is present.

**First use:** on a freshly cloned Next.js app, record one extra baseline. The first
`next build` writes `next-env.d.ts` and may rewrite `tsconfig.json`, so the second recording
still shows the Next.js tasks as changed inputs; RebuildLens names exactly those files. From
the third recording on, an unchanged rebuild reuses everything.

An independent reviewer with only the packaged archive recorded builds of this monorepo,
edited `packages/ui/src/Button.tsx`, and reached the correct finding (changed input in
`@compat/ui`, upstream links for both apps, the API reused) about 45 seconds after extracting,
without reading raw summaries. Their friction points (checkout-only commands in the README,
unnamed upstream tasks in terminal output, undocumented `compare` flags, the extra first
baseline) are addressed here and in the documentation PR for #12.

## Performance on this machine

| Measurement                                                          | Observed                                                                               |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Cold build of the eight tasks                                        | 4.1–5.4 s                                                                              |
| Fully cached build, direct (median of 3)                             | 63–82 ms                                                                               |
| Same cached build through `rebuildlens record` (median of 3)         | 96–123 ms: about 23–57 ms of recording overhead (git revision, bounded logs, manifest) |
| `compare` of the eight-task summaries, peak memory                   | 8 MiB                                                                                  |
| `compare` of a 2 004-task graph (1.5 MB summary), time / peak memory | 0.19 s / 29 MiB                                                                        |

These are single-machine observations, not guarantees; other work ran on the machine during the recording. No bottleneck needed fixing at this
scale; the 8 MiB summary limit (about 10 000 tasks of this shape) stays the bound.

## Not covered

- Inner Next.js, webpack, Turbopack or Vite caches, remote cache storage and CI cache
  restoration. Turbo's task summary does not record them; RebuildLens says so in every report.
- Yarn and Bun workspaces, Turbo versions other than those listed, Windows and Linux in this
  matrix (Linux runs the fixture integration test in CI).
- Turbo remote caching (`--cache=remote`) and `--affected`.
