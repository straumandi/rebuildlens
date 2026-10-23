# Preview PR review

Missing, null, empty or non-string task hashes were compared as values, producing unsupported same-key/changed-key claims and upstream links. Compare only nonempty hash pairs and preserve unavailable keys as unknown. Reject reversed or overflowing durations as unavailable instead of displaying zero or silently serializing Infinity. Add regressions and run baseline, real Turbo capture and browser journeys before pushing.

Verified: pnpm check passed (12 Rust tests, 24 contract tests, real Turbo 2.10.13 capture and 2 integrations); pnpm check:ui passed 9/9.
