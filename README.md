![RebuildLens — Why did this build run again?](assets/banner.svg)

<p align="center"><strong>Your build ran again. Find out why.</strong><br/>Compare real Turbo run summaries with a Rust CLI and a local evidence inspector.</p>

<p align="center"><a href="#get-started">Get started</a> · <a href="docs/STATUS.md">What works</a> · <a href="docs/IMPLEMENTATION_PLAN.md">Full roadmap</a> · <a href="CONTRIBUTING.md">Contribute</a></p>

> **Working source preview.** The CLI, comparison engine, authenticated local browser UI, exports, and matching project site are implemented. There is no published binary/npm release yet. This repository remains private during incubation; Pages is not published automatically.

## The question it answers

A build succeeds, but tasks run when you expected their cache to be reused. RebuildLens compares the recorded task keys, file fingerprints, outcomes, and dependency edges, then gives you an explanation you can inspect.

The bundled example is generated from **three actual Turbo 2.10.13 builds**: an initial build, an unchanged cached build, and a build after editing a shared source file. Two unaffected tasks reuse cache; the shared build/test record changed inputs; the web tasks link to changed upstream hashes.

| Recorded observation                             | Explanation                                                   |
| ------------------------------------------------ | ------------------------------------------------------------- |
| Different declared input fingerprints            | Show the changed paths and before/after fingerprints          |
| Changed upstream hash and native dependency edge | Show an investigation path; do not claim changed output bytes |
| Same key, second build misses                    | Reuse did not occur; storage/eviction cause remains unknown   |
| Native HIT                                       | Reused work, even when other metadata differs                 |
| Missing task/input evidence                      | Explicit unmatched/incomplete evidence                        |

A miss can be correct. Fingerprints do not reveal changed source text or establish that an input is unnecessary. Durations are observed task cost, not wall-clock time savings.

## Get started

### From a release archive

Archives for **macOS on Apple Silicon** and **Linux x64** contain the binary, the browser UI and a recorded real-build example, and need nothing else installed. Verify the checksum before extracting:

```sh
shasum -a 256 -c rebuildlens-<version>-aarch64-apple-darwin.SHA256SUMS
tar -xzf rebuildlens-<version>-aarch64-apple-darwin.tar.gz
./rebuildlens-<version>-aarch64-apple-darwin/bin/rebuildlens demo
```

Uninstall by deleting the extracted directory. See [releasing](docs/RELEASING.md) for the layout, inventory and verification details.

### From a checkout

Requires Rust stable, Node 22.16+, and pnpm. Tested locally on Linux x64 with Node 24.19 and Turbo 2.10.13.

```sh
pnpm install
pnpm build:web
cargo run -- demo
```

Use your existing Turbo project to produce actual summaries:

```sh
# In your project. Build scripts execute as usual.
pnpm turbo run build --summarize
# Save the resulting .turbo/runs/<id>.json as before.json.
# Make the change you want to investigate, then run again.
pnpm turbo run build --summarize
# Save this run summary as after.json.

# Back in the RebuildLens checkout
cargo run -- compare before.json after.json
cargo run -- compare before.json after.json --open
cargo run -- compare before.json after.json --json
cargo run -- compare before.json after.json --output report.html --html

# Or let RebuildLens run each build unchanged and capture it (macOS/Linux)
cargo run -- record --output before.capture --trust -- pnpm turbo run build
# make the change you want to investigate
cargo run -- record --output after.capture --trust -- pnpm turbo run build
cargo run -- compare before.capture after.capture --open

# Keep each summary with a provenance manifest; compare accepts the bundles too
cargo run -- capture before.json --output before.capture
cargo run -- capture after.json --output after.capture
cargo run -- compare before.capture after.capture

# Or keep captures in one folder and choose the pair in the browser
cargo run -- open captures/
```

A capture bundle is a new directory holding the unchanged Turbo summary and a `manifest.json` written last. The manifest records the producer, adapter and Turbo version, that the evidence is an imported summary, and how complete each kind of evidence is. An interrupted capture has no manifest and is refused, and existing paths are never replaced. Dry-run JSON (`--dry=json`) is refused as evidence that a build ran. Builds that share no tasks are not comparable. Missing hashes or fingerprints stay unknown instead of being treated as unchanged. `record` runs your command exactly as given (no shell) with `TURBO_RUN_SUMMARY=true`, streams its output, keeps the first 1 MiB of each log, and records the exit status, timing, git revision and a command fingerprint. It does not store the command text. It exits with the build's own code if the build fails, 130 when cancelled, 124 on `--timeout`, and 2 when no comparable evidence was captured. Ctrl+C interrupts only the processes the build started and forces them to stop after `--grace` seconds. See [capture evidence](docs/CAPTURE.md).

`--no-browser` prints the local session link; `--port` selects a port (random by default). Local sessions accept new summary pairs through the browser; imported commands never execute. HTML export is a self-contained, readable JSON evidence document. Existing output files are not overwritten.

`open <folder>` starts a local session that lists the capture bundles in that folder with their origin (imported or recorded), build status, Turbo version, task count and evidence completeness. Pick a before and an after capture to compare; interrupted, empty, partial and unsupported captures are shown with what to do next, and a pending comparison never replaces the previous result until it succeeds.

The CLI honors `NO_COLOR`, emits plain output when piped, and uses exit code **0** for a completed comparison and **2** for invalid/incompatible evidence or operational errors. A normal cache miss is not a CI failure; `--fail-on regression` or `--fail-on miss` opts into exit **1**. See [CI usage](docs/CI.md) for the versioned JSON, exit codes and a GitHub Actions example.

## Inspector

![RebuildLens split-frame identity in light and dark mode, including small-size previews](assets/brand-preview.webp)

The interactive source preview is available through `cargo run -- demo`; the matching project site runs through `pnpm dev:site`. The app and project site share a blue split-frame identity, with matching light and dark themes. The original vector logo is available in [assets/logo.svg](assets/logo.svg).

Search tasks with Ctrl/Cmd+K, filter executions, changed inputs, unknown causes or unmatched tasks, reopen an exported report as offline evidence, inspect a finding, compare fingerprints, follow dependencies, and review exports. The workspace uses slate surfaces, ink typography, and an electric-blue accent. Build pairs and task outcomes lead into a focused finding, followed by its evidence trail. Search, selected-task feedback, and narrow-screen layouts keep the investigation usable on smaller screens. Explanations lead; raw evidence stays one click away.

![RebuildLens inspector in dark mode with a selected task, finding, and evidence trail](assets/inspector-preview.webp)

<details>
<summary>See the matching project site</summary>

![RebuildLens project site with the new split-frame identity and recorded evidence preview](assets/site-preview.webp)

</details>

## Support boundaries

The first adapter accepts **Turbo 2.x, summary schema 1**, with actual cache status and execution metadata. Real Next.js, React + Vite and Node service builds are verified on **Turbo 2.9.18, 2.10.13 and 2.11.10** with npm and pnpm workspaces ([compatibility matrix](docs/TURBO_COMPATIBILITY.md)); reports from other 2.x versions say they are unverified. Dry-run plans and mismatched Turbo versions are rejected. Missing input maps remain visible.

React, Next.js, and Node projects can participate through their Turbo task cache. This does **not** observe inner Next.js compiler caches, route/data caches, package downloads, CI cache restoration, or remote cache storage. The [standalone Next.js feasibility gate](docs/NEXT_STANDALONE_FEASIBILITY.md) records six real Next.js 16.4.3 Webpack builds without Turbo. The result is coarse build evidence only; compiler cache hit/miss causes remain unknown and no standalone adapter is shipped pending Andi’s review. Nx, Gradle/Kotlin, runtime diagnostics, and automatic recording remain future work. Release archives are built and smoke-tested, but none has been published. Existing Turbo summary viewers overlap with part of this workflow; the focus here is a short comparison and evidence-linked explanations.

## Local by design

The Rust service binds to `127.0.0.1`, uses a random bearer credential bootstrapped through a URL fragment, validates Host/Origin, and serves a bounded evidence-only API. It cannot launch build commands. There is no telemetry or hosted database.

Normalized reports omit command text, environment values, and source contents. Identifiers, paths, hashes, and timing remain; review before sharing. Raw native summaries can contain additional sensitive data and should stay local. Input documents are bounded to 8 MiB; analysis requests to 8 MiB total.

## Architecture

```mermaid
flowchart TD
  Summaries["Two actual Turbo summaries"] --> Adapter["Rust versioned parser"]
  Adapter --> Engine["Task matching and deterministic rules"]
  Engine --> CLI["Terminal and portable exports"]
  Engine --> API["Authenticated read-only local API"]
  API --> UI["React evidence inspector"]
  Fixtures["Reproducible Turbo builds"] --> Adapter
```

One Rust crate separates model, CLI, export helpers, and local serving. React/TypeScript, Vite, Tailwind, Radix dialogs, and TanStack Query power the app and project site. JSON Schema is generated from Rust; TypeScript types and runtime validators generated from it guard the UI boundary. Immutable files replace a database in this slice.

## Development

```sh
cargo fmt --all --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo build --locked
pnpm typecheck
pnpm format:check
pnpm test:integration
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e

# Regenerate real fixture summaries and the demo report
pnpm demo:record
# App and site development
pnpm dev
pnpm dev:site
```

The fixture generator builds in a temporary directory, uses only its own local Turbo cache, and removes that temporary directory afterward. It does not modify a user's project or clean their caches.

The project site builds to `apps/site/dist` at `/rebuildlens/` (`PAGES_BASE` overrides it). Publication is a separate manual action: see [publishing](docs/PUBLISHING.md). See [design](docs/DESIGN.md), [current status](docs/STATUS.md), and [the full target plan](docs/IMPLEMENTATION_PLAN.md).

## References and license

- [Turbo run summaries](https://turborepo.dev/docs/reference/run#--summarize)
- [Turbo caching](https://turborepo.dev/docs/crafting-your-repository/caching)
- [Next.js CI build caching](https://nextjs.org/docs/app/guides/ci-build-caching)

[MIT](LICENSE). Copyright © 2026 Andreas Armanious.

## Contributing and engineering

Start with [AGENTS.md](AGENTS.md), the [shared engineering standard](docs/engineering/STANDARD.md), and [tooling decisions](docs/engineering/TOOLING.md). Run `pnpm check`, `pnpm check:ui`, and `pnpm check:security` for the documented PR baseline. Agents submit draft PRs; Andi merges.

---

<p align="center">Made with ♥ by <a href="https://github.com/straumandi"><strong>Andreas Armanious</strong></a><br/><sub>Independent developer tools. Built with care.</sub></p>
