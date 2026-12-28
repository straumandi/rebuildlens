# MCP server for coding agents

`rebuildlens mcp` serves three read-only tools over the [Model Context Protocol](https://modelcontextprotocol.io) on stdin and stdout. The agent's client starts it; there is no account, network port or background process. It is available since version 0.1.1.

## Set up

Register the server, from the repository root. It needs Node 22 or newer; `npx` downloads the program at the first start:

```sh
claude mcp add rebuildlens -- npx -y @straumandi/rebuildlens mcp    # Claude Code
codex mcp add rebuildlens -- npx -y @straumandi/rebuildlens mcp     # Codex
```

Clients that use a JSON file, such as a shared `.mcp.json` for Claude Code, take the same command:

```json
{
  "mcpServers": {
    "rebuildlens": {
      "command": "npx",
      "args": ["-y", "@straumandi/rebuildlens", "mcp"]
    }
  }
}
```

If `rebuildlens` is a dev dependency of the project, `npx` starts that version. If you installed the program in another way, write `rebuildlens` in place of `npx -y @straumandi/rebuildlens`. If the project allows only another package manager (`devEngines`), npm refuses to run there; use `pnpm dlx @straumandi/rebuildlens` or `yarn dlx -q @straumandi/rebuildlens` instead.

The project is, in this order: the folder in `--root`, the project that Claude Code names in `CLAUDE_PROJECT_DIR`, the folder that is open in the client if the client answers that question, or the folder in which the client starts the server. If several folders are open, or it is not the repository root, add `--root /path/to/repository`.

### Cursor, VS Code, Gemini CLI and Antigravity

- Cursor: [install the server](https://cursor.com/install-mcp?name=rebuildlens&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkBzdHJhdW1hbmRpL3JlYnVpbGRsZW5zIiwibWNwIl19) for all projects.
- VS Code: [install the server](https://vscode.dev/redirect/mcp/install?name=rebuildlens&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40straumandi%2Frebuildlens%22%2C%22mcp%22%5D%7D) for all projects.
- Gemini CLI: `gemini extensions install https://github.com/straumandi/rebuildlens`. The extension also contains the skill.
- Google Antigravity: `agy plugin install https://github.com/straumandi/rebuildlens`. The plugin also contains the skill. It needs a version newer than 0.3.3; older ones do not find the open project there.

The others need version 0.3.3 or newer of the program, because these editors can start a server outside the project. VS Code, Gemini CLI and Antigravity's command line were tested; the Cursor button was not tested in the Cursor editor itself, only the same server in Cursor's command-line agent.

### Claude Code plugin

The plugin registers this server and adds the [RebuildLens skill](https://github.com/straumandi/rebuildlens/blob/main/skills/rebuildlens/SKILL.md) in one step. It gets the program from npm, in exactly the version of the plugin, so you only need Node 22 or newer with npm. The first start needs the internet. Files in the project, such as `.npmrc` or `node_modules`, cannot change which program starts.

```sh
claude plugin marketplace add straumandi/rebuildlens
claude plugin install rebuildlens@rebuildlens
```

The server gets the folder of the open Claude Code project in `CLAUDE_PROJECT_DIR`. If you registered the server before with `claude mcp add`, remove that entry with `claude mcp remove rebuildlens`; otherwise Claude Code may offer the same tools twice.

## Tools

| Tool             | Input                                                       | Answer                                                                                                                                                                              |
| ---------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_builds`    | `limit` (default 10, at most 50)                            | The Turbo summaries in `.turbo/runs`, newest first, with task names, cache hits and misses. Files that are not a usable summary are listed with the reason                          |
| `compare_builds` | `before` and `after` (optional together), `task` (optional) | Each task that was not reused, causes first, with the changed inputs, dependencies or configuration. Without input it compares the newest build with the previous matching one      |
| `task_history`   | `limit` (default and at most 50), `like` (optional)         | For each task over many builds: how often it was reused, ran or failed, whether its key was the same when it ran again, and the last build that reused it. Most repeated time first |

`before` and `after` are Turbo summaries or capture bundles inside the project. "Matching" means the same task names and the same Turbo version. Answers are structured and come with a JSON Schema. Long lists are shortened, and every shortened list says how many entries were left out. Pass `task` to see up to 300 changes of one task.

`compare_builds` sends each explanation text once, in `explanations`. The `explanation` of a task is the `id` of its entry there. A field that would be empty or zero is left out, so an answer without `changesOmitted` is complete.

`task_history` is available since version 0.3.0. It counts only builds with the same task names and Turbo version as the newest build, or as the summary in `like`. Other builds are listed in `otherSeries` with a path to pass as `like`. How to read a task:

- `ranAgain` leaves out the first build that has the task. `sameKey` and `changedKey` compare its key with the last build that had it. A missing key is `unknownKey`, never "the same".
- `changedKey` is often correct: something changed. Use `compare_builds` with two of the builds to see what.
- `sameKey` does not prove that a cache entry was deleted or that a remote cache was unavailable. `cacheDisabled` means that `turbo.json` sets `cache: false` for the task, and a task that failed is not cached.
- `ranAgain.ms` adds up the recorded time of one task. Tasks can run at the same time, so these times do not add up to the duration of a build.
- `otherTasks` counts the tasks that were always reused, except when first seen.

The same answers are available in a terminal: `rebuildlens builds --json`, `rebuildlens compare --brief` and `rebuildlens history --json`.

## What it cannot do

- It runs no build and starts no other program. If there are no summaries yet, the agent has to ask you to run `turbo run <task> --summarize`, or run it with your permission.
- It writes no file.
- It reads only inside the project folder. Paths and links that lead outside are refused.
- It returns no file content, command text or environment value. Task names, file names and run IDs do reach the agent and therefore its model provider.

Protocol revisions: 2026-07-28 and the earlier ones that start with `initialize`. Tests: `tests/mcp.test.mjs`.
