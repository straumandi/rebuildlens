# Standalone Next.js feasibility decision

Decision: **coarse build evidence only; unsupported for cache-cause comparison**.
No standalone adapter is implemented. Andi must review these findings before an
adapter is committed or support claims expand. Runtime diagnostics are separate.

The tested combination is Next.js **16.4.6**, its bundled **Webpack 5.98.0** selected by
`next build --webpack`, React/React DOM **19.3.1**, Node **22.21.0**, npm (exact
version in observations.json), macOS arm64. The lockfile pins transitive packages.
Webpack is selected explicitly to keep the bundler fixed and inspect ordinary
persistent build artifacts. Default Turbopack and other versions are untested;
this choice provides no evidence about them. No Turbo dependency or command is
present in the standalone fixture. The bundled compiler version is read from the installed compiler's exported
version; no cache-event contract is inferred from that internal version lookup.

## Reproduce

Use Node 22.21.0 (`nvm use 22.21.0` if using nvm), then from the repository root:

```sh
node scripts/next-feasibility.mjs
node --test tools/next-feasibility.test.mjs
```

The harness installs the committed fixture lockfile with `npm ci --ignore-scripts
--no-audit --no-fund` into its own temporary directory. It runs `npm run build`
(`next build --webpack`) six times, disables telemetry, removes NODE_OPTIONS,
limits each command to 180 seconds and each output to 2 MiB, and removes only its
own temporary directory in finally. It never removes a user's `.next` or cache.
It rewrites only fixture page text and poweredByHeader configuration in that copy.
No network font, data fetch, hosted build service or paid internal API is involved.
Package installation needs registry access; ordinary fixture builds need no app
network service. The harness overwrites only docs/evidence/next-standalone outputs.

## Evidence and capability table

[Observations](evidence/next-standalone/observations.json) contain runtime and tool
identities, input SHA256s, elapsed wall time, exit code, and cache inventories.
The six adjacent text files preserve real stdout/stderr with paths sanitized.
Times are measurements of this fixture, not inferred cache decisions.

| Field / question                          | Evidence / supported explanation                                                   | Unknown / limit                                                                                    |
| ----------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Build ran, succeeded, command and bundler | Fixed npm build command, real exit status and route/build output                   | Does not mean every module compiled                                                                |
| Unchanged source/config                   | Same SHA256s for the two controlled files                                          | Not a complete production input fingerprint                                                        |
| Source change                             | Deliberate heading edit, changed source hash                                       | Not an exclusive cause of any miss                                                                 |
| Config change                             | poweredByHeader toggle, changed config hash                                        | No cache-key/invalidation reason emitted                                                           |
| Cache directory absent/present            | Before/after file count and bytes                                                  | Presence never establishes restoration or reuse                                                    |
| Local restoration                         | Harness copies its owned saved cache in the last case                              | Not an actual CI restore or compiler hit                                                           |
| Compiler reuse / per-module hit/miss      | No stable hit/miss evidence in ordinary output                                     | **unknown**, including unchanged and restored cases                                                |
| Outer task miss with inner compiler reuse | **unknown**; there is no outer task-cache runner here                              | An executed build is not a task-cache miss; don't install Turbo to manufacture standalone evidence |
| CI restore key/matched key/outcome        | Not supplied by a CI provider in this local run                                    | **unknown**; need actual provider event/log                                                        |
| Remote caches / runtime caches            | Not observed                                                                       | Unsupported; no inference from missing logs                                                        |
| Build timing / overhead                   | Wall times in observations; inventories and writes outside measured build          | Six tiny builds cannot quantify production overhead or prove reuse from speed                      |
| Side effects                              | Dependency download, build output/cache, fixture-only edits and local report files | No user's caches modified; temporary workspace removed                                             |
| Platforms / bundlers                      | macOS arm64 / explicitly selected Webpack only                                     | Linux x64 blocked pending actual run; Turbopack untested                                           |

The official [CI caching guide](https://nextjs.org/docs/app/guides/ci-build-caching)
identifies `.next/cache` as build state to persist between CI builds. That is a
persistence recommendation, not a per-module hit/miss contract. The official
[CLI reference](https://nextjs.org/docs/app/api-reference/cli/next) documents
Webpack selection and build output. Neither ordinary output observed here nor
cache presence supplies a reliable cache-cause comparison contract. Internal
`.next` diagnostics/traces are deliberately not promoted to a supported API.

## Actionable capture guidance and review gate

For a real CI investigation preserve the exact Next.js, bundler, Node and package
manager versions; OS/architecture; lockfile and relevant non-secret configuration
fingerprints; exact redacted ordinary command, exit status and complete bounded
stdout/stderr; and the provider's actual cache restore/save event, requested key,
matched key and paths. Distinguish dependency-download caches from `.next/cache`.
A configured cache path or a directory left over on disk is insufficient. Do not
export secrets, absolute user paths, raw environment values or application source.

If restore logs are missing, say restoration unknown. If the build ran but no
compiler reuse events exist, say compiler reuse unknown. A same-key CI miss alone
does not establish eviction or remote availability. Keep Turbo task evidence
separate if the project already uses Turbo. Do not feed these coarse observations
to the Turbo parser or fabricate task IDs, keys, graph edges or miss reasons.

Owner review requested in the draft PR: accept this coarse/unsupported result or
select a separately validated evidence surface and combination for further work.
The external CI and outer-miss/inner-reuse case and Linux x64 runs remain blocked
on suitable evidence. Existing Turbo support remains the shipping adapter.
