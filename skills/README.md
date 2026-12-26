# RebuildLens for coding agents

Your agent can answer "why did this Turborepo task run again instead of using its cache?" from the run summaries that Turbo records.

- **Tools (MCP server `rebuildlens`)**: `list_builds`, `compare_builds` and `task_history` read recorded builds and say which input, dependency or setting changed.
- **Skill `rebuildlens`**: how to record builds, read the result, and what the evidence does not prove.

## Install in Claude Code

```text
/plugin install rebuildlens --marketplace straumandi/rebuildlens
```

## Use it

Record two builds with `turbo run build --summarize`, then ask, for example: "Why did web#build run again?"

You need Node.js 22 or newer with npm, on macOS with Apple Silicon or Linux x64 (glibc 2.34 or newer). Windows is not supported yet.

## What runs, and what it can see

The plugin has no hooks and needs no account. At the start of a session, your agent runs `npx` with the npm package [`@straumandi/rebuildlens`](https://www.npmjs.com/package/@straumandi/rebuildlens), in exactly the version of this plugin. The first start downloads it from the npm registry. The package has no install scripts, and files in your project cannot change which program starts. The server runs on your computer, talks to the agent over stdin and stdout, and stops with the session.

- **Reads:** Turbo run summaries (`.turbo/runs`) and RebuildLens captures inside the open project. Links that lead outside are refused.
- **Never:** starts a build, starts another program, writes a file, or opens a network connection.
- **Reaches your agent, and so its model provider:** task names, file names, run IDs, hashes and times. No file content, command text or environment value.

There is no telemetry. The skill can suggest `rebuildlens record`, which runs your build. It needs `--trust`, and the skill tells the agent to use it only when you asked for that build.

## More

[Guide to the tools](https://github.com/straumandi/rebuildlens/blob/main/docs/MCP.md) · [Source code, MIT license](https://github.com/straumandi/rebuildlens) · [Report a problem](https://github.com/straumandi/rebuildlens/issues) · [Report a vulnerability](https://github.com/straumandi/rebuildlens/blob/main/SECURITY.md)
