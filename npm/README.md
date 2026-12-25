# RebuildLens

Your build ran again. Find out why.

RebuildLens compares real Turborepo run summaries and explains for each task why it ran again instead of using its cache: which files, dependencies or settings changed. It works on your computer, without an account, and never runs your build unless you ask it to.

## Try it

```sh
npx @straumandi/rebuildlens demo
```

`pnpm dlx`, `yarn dlx` and `bunx` work too. The demo opens a recorded comparison in your browser.

## Use it in your project

```sh
npm install --save-dev @straumandi/rebuildlens

npx turbo run build --summarize    # twice, with a change in between
npx rebuildlens compare            # why did tasks run again?
npx rebuildlens history            # which tasks keep running again?
```

## Use it with a coding agent

```sh
claude mcp add rebuildlens -- npx -y @straumandi/rebuildlens mcp
codex mcp add rebuildlens -- npx -y @straumandi/rebuildlens mcp
```

Then ask, for example, "Why did my build run again?". The three tools only read recorded builds.

## Requirements

- macOS on Apple Silicon, or Linux x64 with glibc 2.34 or newer (not Alpine). Before glibc 2.39, for example on Debian 12, Linux prints a harmless "weak version" warning.
- Node.js 22 or newer
- a project that uses Turbo 2.x

The program itself is in a separate package for each system. Your package manager installs only the matching one. There are no install scripts. Don't leave out optional dependencies, for example with `--omit=optional`.

[Documentation](https://github.com/straumandi/rebuildlens#readme) · [MCP guide](https://github.com/straumandi/rebuildlens/blob/main/docs/MCP.md) · [Changes](https://github.com/straumandi/rebuildlens/blob/main/CHANGELOG.md) · [Report a problem](https://github.com/straumandi/rebuildlens/issues)
