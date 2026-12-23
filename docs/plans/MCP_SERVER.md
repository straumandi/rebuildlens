# MCP server and short answers for agents

Acceptance: a coding agent can answer "why did this task run again?" with one call and without knowing file names; the same answer is available in the CLI; the server cannot run, write or read anything beyond the project's evidence.

Approach: `brief.rs` reduces the existing report and lists `.turbo/runs`. `mcp.rs` exposes both through the official Rust SDK, [`rmcp`](https://github.com/modelcontextprotocol/rust-sdk). The CLI prints the same types.

Decisions:

- `rmcp` instead of a hand-written JSON-RPC loop: it covers the 2026-07-28 revision and older clients, and it is the protocol project's own SDK. Cost: 23 more crates, all in the archive inventory. Only `macros`, `server` and `transport-io` are enabled, so no HTTP or auth code is included. The lockfile holds 3.16.0, because 3.17.0 was one day old.
- Built into the CLI instead of an npm package: one program to install and one evidence engine.
- `record` is not a tool. It runs the project's build and its `--trust` flag means that a person reviewed the command. An agent must not be able to give that approval to itself.
- No MCP roots or sampling. The current revision deprecates them; the project folder comes from the command line.

Risks: summaries can hold very large graphs, so every list is limited and says what it left out. A changed `rmcp` major version needs the protocol tests to pass on both revisions.

Verification: `cargo test`, `tests/mcp.test.mjs` (real binary, both revisions, answers checked against their schemas, refused paths, bad input, clean exit). Also connected by hand with the official MCP Inspector and Claude Code 2.1.352, and registered in Codex. No model-driven session was run.
