# Security reporting

Do not include a suspected vulnerability, exploit, secret, raw Turbo summary,
capture bundle, private package name or unredacted report in a public issue or
pull request.

## Private intake status — 26 October 2026

A private reporting route is **not yet verified**. The repository is private and
GitHub's private-vulnerability-reporting API returned HTTP 404 for the owner's
access check; the owner's public profile supplies no reporting email. This is an
explicit public-release blocker, not evidence that a nonexistent route is
monitored. Do not rely on `/security/advisories/new` until a maintainer has
verified it.

**Decided route (owner, 3 November 2026):** GitHub private vulnerability reporting.
GitHub offers it only for public repositories, so it is enabled right after the
visibility change and verified from a second account before the release is announced.
Until that check passes, no route is verified.

Existing collaborators should contact the owner through an already established
private channel and share a minimal description first, without credentials or
customer data. This document does not invent a contact address, promise response
times or ask for public disclosure. Before public release the owner must select a
private intake, verify receipt from another account, publish the exact route here,
and record the check in [the release record](docs/RELEASE_CHECK_RECORD.md).

## Scope and useful details

Describe the affected version/commit, archive target, OS/architecture, Turbo
version, shortest reproduction and expected impact. Distinguish analysis-only
imports (`compare`, `open`, browser import) from `record --trust`, which runs your
build command. Prefer a synthetic summary. Remove environment values, command
text, absolute personal paths, private package names, source and session
credentials. Ask privately before sending a larger report or a capture bundle:
bundles keep the unredacted native summary.

No published version currently has a supported security-maintenance window. Imported
summaries never execute; `record --trust` runs exactly the command you give it, and
the local API cannot start builds. See [the threat model](docs/engineering/THREAT_MODEL.md).
