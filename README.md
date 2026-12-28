![RebuildLens — Why did this build run again?](assets/banner.svg)

<p align="center"><strong>Your build ran again. Find out why.</strong><br/>Compare real Turbo run summaries with a Rust CLI and a local evidence inspector.</p>

<p align="center"><a href="#get-started">Get started</a> · <a href="docs/STATUS.md">What works</a> · <a href="docs/COMPATIBILITY.md">Compatibility</a> · <a href="SUPPORT.md">Support</a> · <a href="CONTRIBUTING.md">Contribute</a></p>

> **Version 0.3.3.** [Download](https://github.com/straumandi/rebuildlens/releases/tag/v0.3.3) a self-contained archive for macOS on Apple Silicon or Linux x64. It is also [on npm](https://www.npmjs.com/package/@straumandi/rebuildlens). Planned work is listed in [status](docs/STATUS.md#next).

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

### With npm, pnpm, Yarn or Bun

```sh
npx @straumandi/rebuildlens demo                  # opens the recorded example in your browser
npm install --save-dev @straumandi/rebuildlens    # or: pnpm add -D, yarn add -D, bun add -d
npx rebuildlens compare                           # or: pnpm exec, yarn, bunx
```

This needs Node 22 or newer on **macOS on Apple Silicon** or **Linux x64** (glibc 2.34 or newer, not Alpine). It is the same program as in the release archive, without install scripts. To have `rebuildlens` on your `PATH` for every project, use `npm install --global @straumandi/rebuildlens`.

### From a release archive

Archives for **macOS on Apple Silicon** and **Linux x64** (glibc 2.34 or newer) contain the binary, the browser UI and a recorded real-build example. Comparing needs nothing else installed: no Node, Rust, pnpm or Turbo. Download the `.tar.gz`, its `.cdx.json` inventory and the `.SHA256SUMS` file (it covers both) into one folder, and verify them before extracting:

```sh
# macOS on Apple Silicon. On Linux x64 use rebuildlens-0.3.3-x86_64-unknown-linux-gnu and sha256sum -c.
name=rebuildlens-0.3.3-aarch64-apple-darwin
curl -fLO "https://github.com/straumandi/rebuildlens/releases/download/v0.3.3/$name.{tar.gz,cdx.json,SHA256SUMS}"
shasum -a 256 -c "$name.SHA256SUMS"
tar -xzf "$name.tar.gz"
cd "$name"
```

```sh
bin/rebuildlens demo                     # opens the recorded example in your browser
bin/rebuildlens compare share/rebuildlens/examples/turbo/before.json share/rebuildlens/examples/turbo/after.json
```

The archives are not signed or notarized by Apple. If you download with a browser instead of `curl`, macOS blocks the program with "Not Opened". After the checksum passes, run `xattr -d com.apple.quarantine rebuildlens-0.3.3-aarch64-apple-darwin.tar.gz` and extract again.

The `compare` line prints the explanation for the bundled real Turbo 2.10.13 builds and exits 0. Uninstall by deleting the extracted directory. See [releasing](docs/RELEASING.md) for the layout, inventory and verification details, and [compatibility](docs/COMPATIBILITY.md) for supported versions and troubleshooting.

### Compare your own builds

Use your existing Turbo 2.x project to produce actual summaries. `rebuildlens` below is `npx rebuildlens` if you installed it in the project, the extracted `bin/rebuildlens`, or `cargo run --` in a checkout.

```sh
# In your project. Build scripts execute as usual.
pnpm turbo run build --summarize
# Save the resulting .turbo/runs/<id>.json as before.json.
# Make the change you want to investigate, then run again.
pnpm turbo run build --summarize
# Save this run summary as after.json.

rebuildlens compare before.json after.json
rebuildlens compare before.json after.json --open
rebuildlens compare before.json after.json --json
rebuildlens compare before.json after.json --output report.html --html

# In a project whose builds ran with --summarize, no file names are needed
rebuildlens builds       # recorded builds, newest first
rebuildlens compare      # newest build against the previous one of the same tasks
rebuildlens history      # tasks that keep running again, over many builds

# Or let RebuildLens run each build unchanged and capture it (macOS/Linux)
rebuildlens record --output before.capture --trust -- pnpm turbo run build
# make the change you want to investigate
rebuildlens record --output after.capture --trust -- pnpm turbo run build
rebuildlens compare before.capture after.capture --open

# Keep each summary with a provenance manifest; compare accepts the bundles too
rebuildlens capture before.json --output before.capture
rebuildlens capture after.json --output after.capture
rebuildlens compare before.capture after.capture

# Or keep captures in one folder and choose the pair in the browser
rebuildlens open captures/
```

### From a checkout

Requires Rust 1.99.1 (pinned in `rust-toolchain.toml`), Node 22.16+ and pnpm 11.25.0. The versions used for the latest local checks are in the [release record](docs/RELEASE_CHECK_RECORD.md).

```sh
pnpm install --frozen-lockfile
pnpm build:web
cargo run -- demo
```

A capture bundle is a new directory holding the unchanged Turbo summary and a `manifest.json` written last. The manifest records the producer, adapter and Turbo version, that the evidence is an imported summary, and how complete each kind of evidence is. An interrupted capture has no manifest and is refused, and existing paths are never replaced. Dry-run JSON (`--dry=json`) is refused as evidence that a build ran. Builds that share no tasks are not comparable. Missing hashes or fingerprints stay unknown instead of being treated as unchanged. `record` runs your command exactly as given (no shell) with `TURBO_RUN_SUMMARY=true`, streams its output, keeps the first 1 MiB of each log, and records the exit status, timing, git revision and a command fingerprint. It does not store the command text. It exits with the build's own code if the build fails, 130 when cancelled, 124 on `--timeout`, and 2 when no comparable evidence was captured. Ctrl+C interrupts only the processes the build started and forces them to stop after `--grace` seconds. See [capture evidence](docs/CAPTURE.md).

`--no-browser` prints the local session link; `--port` selects a port (random by default). Local sessions accept new summary pairs through the browser; imported commands never execute. HTML export is a self-contained, readable JSON evidence document. Existing output files are not overwritten.

`open <folder>` starts a local session that lists the capture bundles in that folder with their origin (imported or recorded), build status, Turbo version, task count and evidence completeness. Pick a before and an after capture to compare; interrupted, empty, partial and unsupported captures are shown with what to do next, and a pending comparison never replaces the previous result until it succeeds.

The CLI honors `NO_COLOR`, emits plain output when piped, and uses exit code **0** for a completed comparison and **2** for invalid/incompatible evidence or operational errors. A normal cache miss is not a CI failure; `--fail-on regression` or `--fail-on miss` opts into exit **1**. See [CI usage](docs/CI.md) for the versioned JSON, exit codes and a GitHub Actions example.

## Use with AI agents

**As a Claude Code plugin.** This sets up the MCP tools and the skill below for all your projects. It gets the program from npm, so you only need Node 22 or newer with npm. In Claude Code:

```text
/plugin marketplace add straumandi/rebuildlens
/plugin install rebuildlens@rebuildlens
```

**In other editors and agents.** Install the server for [Cursor](https://cursor.com/install-mcp?name=rebuildlens&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkBzdHJhdW1hbmRpL3JlYnVpbGRsZW5zIiwibWNwIl19) or [VS Code](https://vscode.dev/redirect/mcp/install?name=rebuildlens&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40straumandi%2Frebuildlens%22%2C%22mcp%22%5D%7D) with one click, or as a Gemini CLI extension with `gemini extensions install https://github.com/straumandi/rebuildlens`. It is also in the [MCP Registry](https://registry.modelcontextprotocol.io) as `io.github.straumandi/rebuildlens`. The server works on the folder that is open in the editor.

[![rebuildlens on Glama](https://glama.ai/mcp/servers/straumandi/rebuildlens/badges/score.svg)](https://glama.ai/mcp/servers/straumandi/rebuildlens) The server is also listed on [Glama](https://glama.ai/mcp/servers/straumandi/rebuildlens).

[![RebuildLens MCP server](https://mcprush.com/badge/rebuildlens-mcp/card.svg)](https://mcprush.com/to/rebuildlens-mcp?ref=badge)

**As MCP tools** (since 0.1.1). `rebuildlens mcp` lets an agent list your recorded Turbo builds and explain why tasks ran again. It only reads files inside the project; it cannot start a build. Register it from the repository root:

```sh
claude mcp add rebuildlens -- npx -y @straumandi/rebuildlens mcp    # Claude Code
codex mcp add rebuildlens -- npx -y @straumandi/rebuildlens mcp     # Codex
```

Other clients and the exact limits are in [the MCP guide](docs/MCP.md).

**As commands.** The commands take no interactive input. `compare --brief` prints a short JSON answer, `--json` the full versioned report, and diagnostics go to stderr. `rebuildlens schema` prints the JSON Schemas.

**As a skill.** [`skills/rebuildlens/SKILL.md`](https://github.com/straumandi/rebuildlens/blob/main/skills/rebuildlens/SKILL.md) tells an agent which command to run, how to read the result and what it must not conclude. Copy the folder into your agent's skills directory (for Claude Code, `.claude/skills/`), or use the third-party [`skills`](https://github.com/vercel-labs/skills) installer, which also supports Codex, Cursor and others:

```sh
npx skills add straumandi/rebuildlens
```

The skill does not install the program itself. Comparing never runs anything. `record` runs your build, so it needs `--trust`; let the agent use it only when you asked for that build.

## Inspector

![RebuildLens split-frame identity in light and dark mode, including small-size previews](assets/brand-preview.webp)

The inspector opens with `rebuildlens demo` (or `cargo run -- demo` in a checkout); in a checkout, the matching project site runs through `pnpm dev:site`. The app and project site share a blue split-frame identity, with matching light and dark themes. The original vector logo is available in [assets/logo.svg](assets/logo.svg).

The first line says what happened in one sentence. Below it, every task has its reason; choose one to see what was different, which tasks it depends on, and what to do next. Search with Ctrl/Cmd+K, filter by changed input or unknown cause, reopen an exported report, and review an export before you share it. It works with the keyboard and on a phone.

![RebuildLens inspector: the result in one sentence, the list of tasks, and the reason why the selected task ran](assets/inspector-preview.webp)

<details>
<summary>See the matching project site</summary>

![RebuildLens project site: two recorded builds and the reason each task ran again](assets/site-preview.webp)

</details>

## Support boundaries

The first adapter accepts **Turbo 2.x, summary schema 1**, with actual cache status and execution metadata. Real Next.js, React + Vite and Node service builds are verified on **Turbo 2.9.18, 2.10.13, 2.11.10 and 2.11.17** with npm workspaces and on **2.11.10 and 2.11.17** with pnpm workspaces ([compatibility matrix](docs/TURBO_COMPATIBILITY.md)); reports from other 2.x versions say they are unverified. Dry-run plans and mismatched Turbo versions are rejected. Missing input maps remain visible.

React, Next.js, and Node projects can participate through their Turbo task cache. This does **not** observe inner Next.js compiler caches, route/data caches, package downloads, CI cache restoration, or remote cache storage. The [standalone Next.js feasibility gate](docs/NEXT_STANDALONE_FEASIBILITY.md) records six real Next.js 16.4.6 Webpack builds without Turbo. The result is coarse build evidence only; compiler cache hit/miss causes remain unknown and no standalone adapter is shipped pending Andi’s review. Nx, Gradle/Kotlin and runtime diagnostics remain future work. Existing Turbo summary viewers overlap with part of this workflow; the focus here is a short comparison and evidence-linked explanations.

## Local by design

The Rust service binds to `127.0.0.1`, uses a random bearer credential bootstrapped through a URL fragment, validates Host/Origin, and serves a bounded evidence-only API. It cannot launch build commands. There is no telemetry or hosted database.

Normalized reports omit command text, environment values (changed variables are listed by name), and source contents. Identifiers, paths, hashes, and timing remain; review before sharing. Raw native summaries can contain additional sensitive data and should stay local. Input documents are bounded to 8 MiB; analysis requests to 8 MiB total.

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

[MIT](LICENSE). Copyright © 2026 Andreas Armanious. Third-party attribution: [notices](docs/THIRD_PARTY_NOTICES.md) and [license review](docs/LICENSE_REVIEW.md).

## Support and security

Questions and defects: [support](SUPPORT.md). Suspected vulnerabilities: report them privately as described in [security](SECURITY.md). Community expectations: [conduct](CODE_OF_CONDUCT.md).

## Contributing and engineering

Start with [AGENTS.md](AGENTS.md), the [shared engineering standard](docs/engineering/STANDARD.md), and [tooling decisions](docs/engineering/TOOLING.md). Run `pnpm check`, `pnpm check:ui`, `pnpm test:visual` (Docker; see [visual testing](docs/VISUAL_TESTING.md)) and `pnpm check:security` for the documented PR baseline. Agents submit draft PRs; Andi merges.

---

<p align="center">Made with ♥ by <a href="https://github.com/straumandi"><strong>Andreas Armanious</strong></a><br/><sub>Independent developer tools. Built with care.</sub></p>
