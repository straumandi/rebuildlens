# Turbo compatibility on real Next.js, React and Node projects (#14)

Acceptance: representative Next.js, React and Node fixtures using Turbo task caching; exact
Turbo/schema/package-manager/layout declarations with unverified versions gated; several real
changed-input/reuse/unknown investigations followed by another developer; recording overhead
and comparison time/memory on a larger graph; relocated captures, offline comparison and
privacy-default exports; packaged first use without reading raw summaries.

Approach: `scripts/compat-matrix.mjs` (`pnpm compat:matrix`) generates one realistic monorepo in
a temporary directory, installs real dependencies, and runs real builds per package manager
and Turbo version, asserting each explanation against the change actually made. A 2 004-task
graph scaled from the recorded fixture measures comparison cost. `--prepare` leaves an
installed monorepo for an independent first-use review with the packaged archive.

Findings: a fresh Next.js app misses once on `next-env.d.ts`/`tsconfig.json` (RebuildLens names
them); an undeclared, unignored static-export folder makes the Next.js task miss on every build
(RebuildLens lists the `out/` files). The reviewer reached a correct finding in about 45 s;
their friction points led to named upstream tasks in terminal output, described `compare`
flags and a documented extra first baseline. README fixes are in the #12 documentation PR.

Gate: summaries from Turbo versions outside 2.9.18, 2.10.13 and 2.11.10 carry an
"unverified" report warning instead of being implied supported.

Not covered: Yarn/Bun, Linux in this matrix, remote cache, `--affected`, inner framework caches.

Verification: `pnpm compat:matrix --out docs/evidence/compat-matrix.json` (4/4 passed),
`cargo test`, `pnpm check`, `pnpm check:ui`, independent first-use review.
