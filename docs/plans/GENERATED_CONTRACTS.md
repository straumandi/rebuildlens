# Generated contracts at every boundary

Issue #4. Branch `feat/generated-contracts`, stacked on `fix/a11y-baseline` (draft PR #20), because `main` does not yet contain the application.

## Acceptance criteria

- Rust is the only handwritten contract. `rebuildlens schema --contract report|api` emits JSON Schema 2020-12; `pnpm contracts:generate` writes the schemas, TypeScript types and standalone validators; `pnpm check:contracts` fails on any stale file.
- Cache status (`HIT`, `MISS`, `FAILED`, `UNAVAILABLE`, `UNKNOWN`), explanation rule and difference kind are closed enums. A task absent from one build is `UNAVAILABLE`; an unrecognized Turbo status is `UNKNOWN` with the `unknown` rule rather than a miss.
- Report `schemaVersion` is a constant. Rust (including the demo loader) and the browser reject other versions with a message naming both versions.
- Contract objects are closed (`additionalProperties: false` / `deny_unknown_fields`) with bounded strings and arrays.
- The browser validates `/api/report`, `/api/compare` results, API error bodies and the bundled example before use. Non-JSON or responses over 16 MiB fail with an actionable error; contract errors are not retried. Imported Turbo summaries are Turbo's format and remain validated by the engine.
- The real Turbo recorder (`pnpm test:adapter` and `pnpm demo:record`) validates its report against the generated contract.

## Approach

schemars → json-schema-to-typescript (types) + Ajv standalone (validators), shared with ModuleLens and ResourceFitLens through standard 1.1.0. See TOOLING.md for the comparison.

## Verification

- `cargo test` — unknown cache status, versioned round trip, unknown-field rejection.
- `pnpm test:adapter` — three real Turbo 2.10.13 builds; the resulting report satisfies the generated contract.
- `pnpm test:contracts` — bundled example and real CLI `compare --json` validate; 16 negative report fixtures (version, missing/unknown/nested fields, invalid or lowercase enums, Infinity, negative/string numbers, oversized strings, malformed nesting), `1e400` overflow and closed API errors; report schema equals the API schema's report.
- `pnpm test:integration` — real authenticated responses and error bodies satisfy their validators.
- Browser journey: a format-2 session report and an out-of-contract comparison both show an error and render nothing from the payload.

## Risks and limits

- Unrecognized Turbo cache status text is no longer echoed; it is reported as `UNKNOWN`. Inspect the native summary for the raw value.
- Generated types make Rust `Option` fields optional (`durationMs?: number | null`); the UI renders them as not captured.
- Output bounds are enforced by the browser contract. Since #5 the engine also rejects imported identifiers over their contract bound (TRUST_HARDENING.md).
