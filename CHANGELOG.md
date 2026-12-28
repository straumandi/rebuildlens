# Changelog

All notable changes to RebuildLens are recorded here. Versions follow [Semantic Versioning](https://semver.org/). The release procedure is in [docs/RELEASING.md](docs/RELEASING.md).

## Unreleased

- Fixed: clients that speak MCP 2026-07-28, for example Google Antigravity, start the MCP server in another folder, and it did not find the project. Without `--root` it now asks these clients too which folder is open.
- New: a plugin for Google Antigravity with the MCP server and the skill. See [the MCP guide](docs/MCP.md#set-up).

## 0.3.3 - 2026-12-27

Summary: [release notes](docs/release-notes/v0.3.3.md).

- Fixed: a command whose output was not read to the end, for example `rebuildlens compare … --json | head`, printed an error and ended with exit code 101. It now keeps its real exit code. If the output can't be written, for example because the disk is full, it says so and ends with exit code 2.
- Fixed: installed for all projects in VS Code, the MCP server started in the home folder and did not find the project. Without `--root` it now uses the folder that is open in the client, if the client says so. See [the MCP guide](docs/MCP.md#set-up).
- New: one-click installation for Cursor and VS Code, and an extension for Gemini CLI. The plugin for Claude Code also works as a Cursor plugin.

## 0.3.2 - 2026-12-26

Summary: [release notes](docs/release-notes/v0.3.2.md).

- Fixed: the local session ended with an error if its output was closed while it started, for example by a script that only reads the address.
- The MCP server is listed in the [MCP Registry](https://registry.modelcontextprotocol.io) as `io.github.straumandi/rebuildlens`.

## 0.3.1 - 2026-12-26

Summary: [release notes](docs/release-notes/v0.3.1.md).

- New: `@straumandi/rebuildlens` on npm, for npm, pnpm, Yarn and Bun. Try it with `npx @straumandi/rebuildlens demo`. It is the same program as in the release archives.
- The Claude Code plugin starts the program through npm. You no longer have to install it first, but you need Node 22 or newer with npm.
- Linux: the documentation asked for glibc 2.39. The program also works with glibc 2.34 and newer, for example on Ubuntu 22.04 and Debian 12.

## 0.3.0 - 2026-12-24

Summary: [release notes](docs/release-notes/v0.3.0.md).

- New: `rebuildlens history` and the MCP tool `task_history` show over up to 50 recorded builds which tasks keep running again: how often each was reused, ran or failed, whether its key was the same, and when it was last reused. See [the MCP guide](docs/MCP.md#tools).
- Fixed: the MCP server followed `.turbo/runs` if it was a link to a folder outside the project. It now refuses, as it already did for files that a client names. The commands in the terminal still follow such a link.

## 0.2.1 - 2026-12-24

Summary: [release notes](docs/release-notes/v0.2.1.md).

- Turbo 2.11.17 is a verified version. Reports from it no longer carry the warning about an unverified version.
- New: a Claude Code plugin sets up the MCP server and the skill together. The program itself must be installed first. See [the MCP guide](docs/MCP.md#claude-code-plugin).
- The footer of the inspector is a page area of its own for screen readers.

## 0.2.0 - 2026-12-24

Summary: [release notes](docs/release-notes/v0.2.0.md).

- **Changed format:** `compare --brief` and the MCP tool `compare_builds` send each explanation once. A task has `explanation`, the `id` of an entry in the new list `explanations`, in place of its own `title`, `explanation` and `nextStep` texts. Fields that would be empty or zero are left out. The full report (`compare --json`) is unchanged.

## 0.1.2 - 2026-12-24

Summary: [release notes](docs/release-notes/v0.1.2.md).

- New inspector layout. The first line says the whole result in one sentence, the task list gives every task its reason, and the selected task shows the answer, the differences, linked tasks and the next step without tabs. On phones the list and the answer take turns. Reports and command-line output are unchanged.
- The inspector shows code in the system's code font on macOS instead of the browser's fallback.
- The capture picker starts with the two newest recorded builds, older one first. Before, it took the first two folder names, so `after` could end up before `before`.

## 0.1.1 - 2026-12-23

Summary: [release notes](docs/release-notes/v0.1.1.md).

- `rebuildlens mcp` serves read-only tools for coding agents: `list_builds` and `compare_builds`. It reads only inside the project folder and cannot start a build. See docs/MCP.md.
- `rebuildlens builds` lists the Turbo summaries of a project. `compare` without file names compares the newest build with the previous one of the same tasks, and `compare --brief` prints a short JSON answer. `schema --contract brief|builds` describes both.
- A cache miss caused by a declared environment variable now names the variable instead of saying that the full cause is unknown. Changed global files, `globalEnv` variables and `engines` are named in the global-metadata warning. Values and their hashes stay out of the report.

## 0.1.0 - 2026-12-22

First public release. Summary: [release notes](docs/release-notes/v0.1.0.md).

- Release candidate preparation: both package/inventory checksums and embedded inventory identity are verified; source commit/tree/dirty metadata is recorded; all installed files receive the build-path audit. Candidate notes are in docs/release-notes/v0.1.0.md.

- Compatibility matrix (`pnpm compat:matrix`): real Next.js, React + Vite and Node service builds verified on Turbo 2.9.18, 2.10.13 and 2.11.10 with npm workspaces and on 2.11.10 with pnpm workspaces. Reports from other Turbo versions carry an "unverified" warning. See docs/TURBO_COMPATIBILITY.md.
- The capture picker shows a loading status and, for a folder without two comparable captures, the exact `record` command to run next.
- Pixel-exact visual baselines for app/site views and launch states in a digest-pinned Playwright container (`pnpm test:visual`), and live journeys against the packaged binary (`pnpm test:packaged-ui`), both in CI. Manual accessibility record in docs/ACCESSIBILITY.md.
- `rebuildlens open <folder>` lists capture bundles with origin, build status, Turbo version, task count and completeness, and compares a chosen pair in the browser. Interrupted, empty, partial and unsupported captures show a next action; a pending comparison keeps the previous result.
- `compare --fail-on regression|miss` makes CI fail on lost cache reuse or any execution. The default never fails on a cache miss. See docs/CI.md for exit codes and a GitHub Actions example.
- The inspector reopens exported reports as offline evidence, shows each build's provenance, and filters unknown causes and unmatched tasks.
- Self-contained release archives for macOS arm64 and Linux x64 with a CycloneDX inventory and SHA256 checksums, smoke-tested outside the checkout.
- The UI and recorded demo are located relative to the installed binary instead of the build machine.
