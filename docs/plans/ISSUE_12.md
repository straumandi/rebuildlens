# Accurate public documentation and support workflows (#12)

Base: origin/main at ce6bd3d, not the open #27 explanation-invariants branch.
Acceptance: packaged quick start with a reproducible example, prerequisites, exit
semantics, supported versions and limits; README/STATUS/IMPLEMENTATION_PLAN/AGENTS/
site reconciled with the current scope; compatibility/troubleshooting guide and an
exact release check record; SECURITY.md with a verified private route, issue forms,
contributor onboarding and conduct/support policy; MIT/attribution review; checked
links, examples, alt text and no personal paths, secrets or misleading claims.

Approach: lead the README with the checksum-verified archive and the archive's own
bundled Turbo summaries, then the user's own builds with `rebuildlens` instead of
`cargo run`, then the checkout. Pin the contributor toolchain from the repository
files. Mirror the support set already reviewed in ResourceFitLens (#15 there) so the
three Lens repositories share one intake story. Fix the stale threat-model claim that
RebuildLens never runs a build (`record --trust` does) and add its boundary row.
Package the support documents and smoke-test their presence in the extracted archive;
`tools/documentation.test.mjs` checks the link graph, issue-form fields and release
boundaries in `pnpm check`.

Risks/gates: the private-vulnerability-reporting API returns 404 and no verified
alternate intake exists; SECURITY.md documents it as a launch blocker instead of
inventing a contact. AGENTS.md is generated from the shared standard and is not edited
here. Publication, Linux checks for this branch, transitive license-text review and
the remaining release issues (#4, #5, #6, #9, #11, #14, #15) stay open.

Verification: pnpm check, pnpm check:ui, pnpm package, pnpm smoke:package, an
independent packaged first-use review (docs/FIRST_USE_REVIEW.md) and the release
check record (docs/RELEASE_CHECK_RECORD.md).
