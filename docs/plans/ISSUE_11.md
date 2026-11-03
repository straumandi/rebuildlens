# Release-quality UI states, keyboard flows and visual regression (#11)

Acceptance: as in the issue — next actions for every launch state, both themes, keyboard,
focus, announcements, reduced motion, zoom and mobile, a manual accessibility record,
deterministic visual baselines in a pinned environment, and tests against the real backend
and the packaged application.

Approach: no redesign. The capture picker gains a loading status and, for a folder without
two comparable captures, the exact `record` command to run next. Visual baselines run in the
digest-pinned amd64 Playwright image with software rendering, locally and in the required CI
`check` job, against production builds with fixed API data and a fixed clock
(docs/VISUAL_TESTING.md). Live journeys (`@live`) also run against the packaged binary
(`pnpm test:packaged-ui`). Components stay as they are; the capture picker was already split
out in #10, and no further boundary was needed.

Risks: emulated local runs are slow. Screen-reader and forced-colours passes were not
performed (docs/ACCESSIBILITY.md).

Verification: `pnpm check`; `pnpm check:ui`; `pnpm test:visual` (twice, identical);
`pnpm package && pnpm test:packaged-ui`.
