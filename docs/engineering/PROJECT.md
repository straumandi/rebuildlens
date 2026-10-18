# RebuildLens engineering profile

The initial product is an evidence-only Turbo summary comparison. A future recorder/runtime cache adapter expands the trust and measurement boundary and requires its own decision and test matrix. Imported commands never execute.

Highest-risk surfaces: dry-run versus actual-run classification; missing fingerprints; compatible task identities/version semantics; same-key misses; asserted propagation versus recorded graph links; exported identifiers. Use controlled real builds as ground truth, not only handcrafted snapshots.

Outstanding follow-ups: typed outcome protocol, stronger capture provenance/completeness, canonical contract generation, smaller UI feature modules, fresh CI and real-project compatibility. Do not present task-cache support as all Next.js caching support.

`pnpm test:adapter` now runs three real Turbo 2.10.13 builds in a temporary workspace and requires cached, changed-input and upstream-link findings without rewriting committed examples. `pnpm check` includes it. Integration tests require the production web build first; the shared check runner enforces that dependency.
