# Security reporting

Do not include a suspected vulnerability, exploit, secret, raw Turbo summary,
capture bundle, private package name or unredacted report in a public issue or
pull request.

## Report privately

Use GitHub's private vulnerability reporting: open the repository's **Security** tab
and choose **Report a vulnerability** ([direct link](https://github.com/straumandi/rebuildlens/security/advisories/new)).
Only the maintainer can read the report. If the form is unavailable, open an issue that
asks for a private contact and contains no details.

This is an independent project maintained on a best-effort basis. No response or fix
deadline is promised.

## Scope and useful details

Describe the affected version/commit, archive target, OS/architecture, Turbo
version, shortest reproduction and expected impact. Distinguish analysis-only
imports (`compare`, `open`, browser import) from `record --trust`, which runs your
build command. Prefer a synthetic summary. Remove environment values, command
text, absolute personal paths, private package names, source and session
credentials. Ask privately before sending a larger report or a capture bundle:
bundles keep the unredacted native summary.

Only the latest released version receives security fixes. Imported
summaries never execute; `record --trust` runs exactly the command you give it, and
the local API cannot start builds. See [the threat model](docs/engineering/THREAT_MODEL.md).
