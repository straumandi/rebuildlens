# Standalone Next.js evidence gate (#13)

Base: origin/fix/a11y-baseline; draft PR is stacked on that branch.

Acceptance: standalone pinned fixture; reliable evidence vs cache presence;
controlled unchanged/source/config/absent cases; outer/inner distinction;
capability table and unsupported result; Andi review before an adapter.

Approach: own temporary copy and pinned npm lockfile, ordinary Webpack build,
six actual runs, sanitized outputs, input SHA256s and cache inventories. Keep
compiler reuse unknown. Change support copy without changing the Rust engine,
comparison schema, or capture-manifest work owned by #8.

Risks: a tiny fixture does not establish real-project coverage or performance.
Filesystem inventories are observations, not cache hit evidence. No hosted CI
restoration event or outer task runner exists here. Linux x64 and Andi review
remain explicit gates. Exact reproduction is in the capability report.

Verification: pnpm check; pnpm check:ui; pnpm check:security;
Node 22.21.0 scripts/next-feasibility.mjs (six real builds).

Final local evidence: six real standalone builds completed on macOS arm64 with
Node 22.21.0/npm 10.9.4/Next.js 16.4.3/bundled Webpack 5.98.0. Logs are staged
and published as one complete set only after all builds succeed (separate review
identified incremental evidence replacement as a risk). `pnpm check` passed,
including the evidence tests and existing real Turbo 2.10.13 adapter integration.
`pnpm check:ui` passed nine journeys with themes/keyboard/mobile/axe checks; support
copy screenshots reviewed. `pnpm check:security` blocked at actionlint ENOENT;
later scanners did not run. Linux x64, actual CI restore events and an observed
outer task miss plus inner compiler reuse remain unavailable. Andi review is
pending; no standalone adapter was added.
