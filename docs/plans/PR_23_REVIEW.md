# PR #23 review follow-up — 25 October 2026

Acceptance: the self-contained archive must include the local help and visual
assets its README links, with a check performed on the extracted installation.
The reviewed archive copied only README/LICENSE/notices, so README navigation,
release instructions, contributor guidance and images were broken outside a clone.

Approach: bundle existing docs, assets, contributor and agent guidance. Assert
local README targets exist in the extracted archive during the existing smoke
check. No new release automation, runtime dependencies or publication changes.

Verification: pnpm check, pnpm check:ui, pnpm package, pnpm smoke:package and
pnpm check:security; record actual outcomes before push. Residuals: platform
claims still require each actual platform run, and license inventory metadata is
not complete transitive distribution-notice clearance.
