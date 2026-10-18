## RebuildLens invariants
- Distinguish task caches, inner framework caches, CI restoration, dependency downloads, and runtime caches.
- Actual-run evidence and dry-run plans are not interchangeable.
- A changed fingerprint is not changed source text; a dependency edge is not proof of changed output bytes.
- A same-key miss does not establish eviction or remote-cache availability. Missing evidence is never unchanged evidence.
- Adapter/rule changes need actual supported Turbo/tool runs and negative fixtures; real summaries must corroborate findings.
- Do not delete user caches, force rebuilds, alter task inputs, or execute imported commands without explicit authorization.
