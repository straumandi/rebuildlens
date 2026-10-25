# Trust PR review

Review the actual PR diff, fix demonstrated failures, add boundary regressions, and run the baseline and relevant browser/engine checks before pushing.

Reversed imported timestamps became zero-duration observations despite the unavailable-duration policy. Preserve them as unavailable for both runs and tasks; add a regression for both levels.

Verified: pnpm check passed (17 Rust tests, 24 contract tests, real Turbo adapter, 5 API/trust integrations); pnpm check:ui passed 9/9. Full security validation remains in GitHub CI because the pinned scanner binaries are unavailable locally.
