# RebuildLens for Claude

Claude can answer "why did this Turborepo task run again instead of using its cache?" from the run summaries that Turbo records.

This plugin is one skill, a text file with instructions. It teaches Claude how to record builds, which command compares them, how to read the result, and what the evidence does not prove.

## Install the program first

The skill uses the RebuildLens program, which is not part of this plugin. Follow the [install steps](https://github.com/straumandi/rebuildlens#get-started). It runs on macOS with Apple Silicon and Linux x64 (glibc 2.34 or newer). Windows is not supported yet. If the program is missing, Claude tells you so and points to the same steps.

## Use it

Record two builds with Turbo's `--summarize` option, then ask, for example:

- "Why did web#build run again?"
- "Which tasks keep running again, and which cost the most time?"
- "CI rebuilt everything. Compare these two run summaries and tell me what changed."

If something does not work, see [help](https://github.com/straumandi/rebuildlens/blob/main/SUPPORT.md).

## What runs, and what it can see

The plugin itself starts nothing: it has no hooks, no server and no scripts. Claude runs the program as a normal command, so your permission settings apply.

Comparing builds only reads Turbo run summaries and captures. The program can also record a build, which runs your build command. It then needs an option that says a person reviewed the command, and the skill tells Claude to use it only when you asked for that build.

- **Reaches Claude:** task names, file names, names of environment variables, run IDs, hashes and times. Your permission settings decide whether Claude may read the recorded files itself; they can also contain commands and paths.
- **Reaches us:** nothing. The program has no telemetry and needs no account.

## More

If you want Claude to have these answers as tools, the program also contains a local MCP server: see the [guide to the tools](https://github.com/straumandi/rebuildlens/blob/main/docs/MCP.md).

[Privacy policy](https://github.com/straumandi/rebuildlens/blob/main/PRIVACY.md) · [Source code, MIT license](https://github.com/straumandi/rebuildlens) · [Report a problem](https://github.com/straumandi/rebuildlens/issues) · [Report a vulnerability](https://github.com/straumandi/rebuildlens/blob/main/SECURITY.md)
