# RebuildLens engineering profile

The initial product is an evidence-only Turbo summary comparison. A future recorder/runtime cache adapter expands the trust and measurement boundary and requires its own decision and test matrix. Imported commands never execute.

Highest-risk surfaces: dry-run versus actual-run classification; missing fingerprints; compatible task identities/version semantics; same-key misses; asserted propagation versus recorded graph links; exported identifiers. Use controlled real builds as ground truth, not only handcrafted snapshots.

Outstanding follow-ups: stronger capture provenance/completeness, smaller UI feature modules, fresh CI and real-project compatibility. Do not present task-cache support as all Next.js caching support. Cache status, rule and difference kind are Rust enums generated into TypeScript unions; the browser validates every report against the generated contract (docs/plans/GENERATED_CONTRACTS.md). An unrecognized Turbo cache status becomes `UNKNOWN` with the `unknown` rule, never a miss.

`pnpm test:adapter` now runs three real builds using the exact Turbo version pinned in package.json in a temporary workspace and requires cached, changed-input and upstream-link findings without rewriting committed examples. `pnpm check` includes it. Integration tests require the production web build first; the shared check runner enforces that dependency.

Trust boundaries and residual risks: [THREAT_MODEL.md](THREAT_MODEL.md). New endpoints, inputs and exports update it with their tests.
