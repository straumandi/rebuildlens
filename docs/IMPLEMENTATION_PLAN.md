# RebuildLens implementation plan

Status: a packaged preview (comparison, recording, capture picker, CI policy, release archives) is implemented on main; no release is published. See [STATUS.md](STATUS.md) for shipped capabilities, validation and limits. This document preserves the broader target design; unimplemented interfaces below remain proposed.

## 1. Product contract

RebuildLens compares two recorded builds and explains why work executed instead of being reused. Every explanation must identify the changed evidence, the affected task, and the limits of what was captured.

The first complete application consists of versioned build-tool adapters, a Rust CLI/comparison engine, a local browser interface, portable reports, and CI-friendly output. JavaScript/TypeScript projects, including Next.js, React, and Node applications, are an explicit target. It needs no hosted service or account.

**First successful journey:** record two ordinary builds, select a task that unexpectedly executed, see a changed input with its supporting evidence, follow a relevant upstream connection, and export the explanation.

The owner selected **both build and runtime cache diagnostics, with build diagnostics first**. The first milestones validate JavaScript build/CI adapters; Gradle remains a separate adapter. Next.js runtime caching is a later capability with its own instrumentation, observation schema, and acceptance gate.

React is not a universal build-cache implementation, and Node applications can use many build tools. Detect the actual tool and cache layer, not just a framework name. An executed task can be correct and inexpensive; the product should help investigation without declaring every execution wasteful.

## 2. Owner decisions and remaining recommendations

| Decision                   | Status                                                                 | Consequence                                                                                                              |
| -------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Repository visibility      | Owner selected private incubation                                      | Only the owner decides when useful functionality is ready to publish                                                     |
| Core and adapter languages | Owner selected Rust + Kotlin after reviewing alternatives              | Rust powers shared analysis/local serving; Kotlin is specific to Gradle and optional for JS-only users                   |
| Frontend stack             | Owner selected React + TypeScript                                      | Use Vite, Tailwind, and shadcn/ui for the local browser interface                                                        |
| Product scope              | Owner selected both, build first                                       | Build/CI diagnostics first, Next.js runtime cache debugging later                                                        |
| Ecosystem coverage         | Owner requested Next.js/React/Node support                             | JS/TS evidence adapters are first-class; JavaScript users do not need a JVM                                              |
| Initial adapter order      | Proposed: Turbo evidence prototype plus standalone Next.js feasibility | Confirm actual evidence availability before declaring supported diagnostic depth; Nx and Gradle remain separate adapters |
| Application shape          | Proposed: CLI + local browser UI                                       | Reuse normal build commands and support offline inspection                                                               |
| Visual direction           | Proposed: focused investigation view                                   | Changed inputs and evidence precede a large dependency graph                                                             |

The owner selected these languages and frontend direction after comparing Rust/Kotlin, Kotlin/JVM, and TypeScript/Kotlin backends. Detailed library versions, capture integration, and release targets remain recommendations to validate during implementation.

## 3. Technology decisions and tradeoffs

### Rust core

Use Rust for capture ingestion, normalization, task matching, comparison rules, report generation, CLI commands, and local API lifecycle. Recommended candidates are `clap`, Tokio, Axum, `serde`, `serde_json`, `schemars`, and `tracing`. Verify compatible versions during bootstrap and commit Cargo.lock.

Rust fits a reusable analysis engine and bounded processing of potentially large bundles. Portable prebuilt binaries help CLI and CI adoption. The benefit is a maintainable shared core; hashing and language choice alone do not guarantee faster investigations.

A Kotlin/JVM-only implementation could reduce the number of languages and integrate naturally with Gradle. Its tradeoff is requiring a JVM for report analysis and serving. Rust adds release packaging and a cross-language contract, so prove the capture-to-analysis boundary before committing to a broad UI.

### JavaScript/TypeScript build adapters

Use Rust directly to ingest versioned JSON evidence when possible. Add a Node/TypeScript helper only where invoking a tool API or observing JavaScript execution is necessary. The Rust core must not require a JVM or recreate tool-specific hash algorithms to support JS projects.

| Adapter/layer               | Evidence approach                                                                                                  | Scope boundary                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Turborepo task cache        | Import actual run summaries; inspect supported dry-run metadata separately                                         | Explains task-level reuse; does not expose every internal Next.js cache decision         |
| Nx task cache               | Validate versioned task/input/outcome evidence in a dedicated spike                                                | Do not assume parity with Turbo or depend silently on paid Nx Cloud internals            |
| Standalone Next.js build/CI | Capture version, build command/bundler, declared cache persistence/restoration evidence, and supported diagnostics | `.next/cache` presence alone cannot prove reuse or explain individual compiler decisions |
| Gradle task cache           | Kotlin adapter and version-gated debug/event evidence                                                              | JVM/Kotlin needed only for this adapter                                                  |

Turborepo's summaries provide a concrete initial evidence source, but existing viewers already exist. RebuildLens must validate an advantage in concise, actionable comparisons, evidence provenance, and workflow integration rather than ship another summary renderer.

Standalone Next.js is an explicit feasibility track: users must not install Turbo merely to inspect an existing app. If supported diagnostics expose only coarse evidence, display that capability level and offer the known CI/cache checks. Do not claim the same explanations available for task-runner caches.

Package-manager download caches, task-output caches, compiler caches, and CI archive caches are separate layers. A missing CI archive can prevent reuse of an inner build cache, but report that chain only when both restoration and tool evidence are captured. Local captures cannot establish hosted CI events that were not supplied.

### Kotlin Gradle adapter

Use Kotlin for the in-build adapter, packaged as a versioned JAR. Evaluate an explicitly supplied init script that loads the adapter without requiring permanent build-file changes. Keep it local and pinned; do not require a plugin portal account or silently download a different adapter at runtime.

Start with supported task-completion/build-service APIs for execution outcomes and timing where applicable. Those events are not a guaranteed source of all cache keys, implementation identities, normalized input fingerprints, or dependency edges. Build a capability table before promising fine-grained capture.

Gradle's documented cache-debug output is a candidate evidence source for fingerprints. It is not a stable machine-readable protocol. Isolate its parser by tested Gradle version, preserve evidence references, and report unrecognized output as incomplete capture. Avoid relying on internal APIs unless a separate, documented compatibility decision justifies them.

Never replace Gradle's own normalized input fingerprints with a generic recursive file hash and present the result as equivalent. Gradle's path sensitivity, classpath normalization, and task-specific semantics matter.

### Frontend and persistence

Use React + TypeScript + Vite for a client-rendered inspection interface. Bundle static assets with the Rust release. Use Tailwind CSS + shadcn/ui for accessible primitives, TanStack Query for local API/task state, and ordinary React state for filters and selection. No SSR or hosted database is needed.

Store immutable JSON manifests and bounded evidence files in the OS application-data directory. A directory bundle is the initial exchange format. Introduce an archive format only with file-count, size, and path-traversal protections. Defer SQLite until actual run-history queries justify it.

## 4. Architecture and responsibilities

```mermaid
flowchart TD
  CLI["Rust CLI / build launcher"] --> Adapters["Versioned evidence adapters"]
  Adapters --> JS["Turbo / Nx task evidence"]
  Adapters --> Next["Standalone Next.js build / CI evidence"]
  Adapters --> Gradle["Gradle + optional Kotlin adapter"]
  JS --> Bundle["Manifest + bounded capture evidence"]
  Next --> Bundle
  Gradle --> Bundle
  Bundle --> Engine["Rust comparison engine"]
  UI["React local browser UI"] --> API["Axum session API"]
  API --> Engine
  Engine --> Rules["Deterministic explanation rules"]
  Rules --> Reports["CLI / JSON / portable HTML"]
  API --> CLI
```

Separate recording from analysis. Comparing existing bundles must work without the captured tool or a JVM. Opening a report must never execute captured commands or load project build logic. Adapter capabilities, not framework detection alone, determine available explanations.

| Proposed path            | Responsibility                                               |
| ------------------------ | ------------------------------------------------------------ |
| `crates/model`           | Capture/report schemas and generated contract definitions    |
| `crates/capture`         | Invocation lifecycle, bundle writer, parser adapters         |
| `crates/compare`         | Task matching, input differences, evidence rules             |
| `crates/server`          | Local session API and bundled frontend serving               |
| `crates/cli`             | Record, compare, inspect, and export commands                |
| `adapters/gradle`        | Kotlin capture JAR and init-script integration               |
| `adapters/turbo`         | Versioned summary ingestion and task-run evidence            |
| `adapters/nx`            | Dedicated Nx evidence adapter after feasibility validation   |
| `adapters/next-build`    | Next.js build/CI observations and capability checks          |
| `packages/node-adapters` | Optional Node helpers when actual tool APIs are needed       |
| `packages/contracts`     | Generated TypeScript schemas/types and validators            |
| `apps/web`               | Browser application and component tests                      |
| `fixtures/gradle`        | Small builds with known execution/cache behavior             |
| `fixtures/js`            | Next.js, React, and Node projects with distinct cache layers |
| `packaging`              | Binary/JAR distribution and clean-machine checks             |

Use Cargo and a small pnpm workspace, plus the adapter's Gradle build. Keep their versions locked and their contracts tested; avoid additional monorepo infrastructure initially.

## 5. Capture and comparison model

A `CaptureManifest` records schema/adapter versions, cache layer, supported capabilities, build ID, selected command, tool/runtime/bundler versions, OS, checkout identity, relevant non-secret execution settings, timestamps, exit status, and completeness. Gradle/JDK fields apply only to their adapter; JS captures record Node/package-manager/tool identities where relevant. Capture command arguments only through a redaction policy because they can contain credentials.

Each `TaskObservation` records a build-qualified task identity, task type, outcome, available cache eligibility/reason, cache-key evidence, implementation identity, named input fingerprints, output-property identities, timing, dependency evidence, and provenance references. Every field distinguishes present, unavailable, redacted, and not applicable.

Identify tasks by adapter, cache layer, build/workspace identity, and tool-native task ID. Included Gradle builds can contain the same task path; Turbo packages have their own task identities. Hash equality is meaningful only within compatible tool/layer/algorithm semantics. Renamed tasks and changed topology need explicit mapping or an unmatched result, rather than guessed correspondence. Next.js coarse observations must not invent task IDs or dependency graphs unavailable from the tool.

A `Comparison` records both capture identities, compatibility checks, matched/unmatched tasks, changed evidence, rules evaluated, and warnings. A `Finding` includes a stable rule ID, plain-language title, affected tasks, evidence IDs, observed/inferred/unknown category, suggested investigation, and limitations.

### Comparison semantics

| Observation                                   | Product interpretation                                                     |
| --------------------------------------------- | -------------------------------------------------------------------------- |
| Same task, changed implementation fingerprint | Implementation changed under the recorded capture semantics                |
| Named input fingerprint changed               | That declared input differs; inspect available underlying evidence         |
| Same cache key, task executed                 | Reuse did not occur; do not invent a cache-storage or eviction explanation |
| Task up-to-date                               | Incremental reuse; keep distinct from a build-cache hit                    |
| Task skipped, no source, or not cacheable     | Preserve the actual outcome; do not count it as a failed cache hit         |
| Missing task or fingerprint                   | Unmatched/incomplete evidence, never silently unchanged                    |
| Different capture/tool semantics              | Warn, limit comparison, or reject incompatible fields                      |

Differences in toolchain, bundler, or build-tool versions are relevant context, but are not automatically the cause of every changed cache key. A changed key does not establish that the remote cache was consulted or contained an entry. Runtime observations will use a distinct schema rather than masquerade as task-cache events.

## 6. Recording and explanation pipeline

1. Resolve the project, explicit build executable, output location, and supported adapter version. Show the exact invocation with sensitive values redacted.
2. Start capture around the developer's chosen build. Do not append `clean`, delete caches, alter task inputs, or force reruns unless explicitly requested.
3. Capture supported task events and bounded debug evidence. Keep adapter events in a dedicated output file/channel rather than mixing them with arbitrary build stdout.
4. Finalize atomically with an end marker and completeness metadata. Failed and cancelled builds remain identifiable partial captures.
5. Match comparable tasks and evidence. Analyze changed implementations/inputs before ranking upstream connections.
6. Generate explanations with links to the observations that support them. Export the same normalized result used by the CLI and UI.

For Turbo, collect actual-run summaries through a verified explicit integration. Dry-run data describes a plan and must not be presented as observed execution/cache outcomes. Detect the tool without rewriting `package.json`, forcing a monorepo, or silently adding a task runner. Every adapter declares its supported versions, evidence sources, capture side effects, and diagnostic depth.

Dependency collection must avoid unexpectedly realizing tasks or evaluating lazy providers. M0 must establish a safe capture strategy and document unsupported graph coverage. Adapter instrumentation must be tested for changes to configuration-cache behavior, execution order, outputs, and measurable overhead.

### Initial explanation rules

- Changed task/action implementation when directly recorded.
- Changed named input fingerprint with its evidence reference.
- Changed file content when an opt-in snapshot is available.
- Relocation-sensitive paths where the captured normalization evidence supports that explanation.
- Repeated generated output changes where an observed generator/output/input chain connects them.
- Cache ineligibility or execution reason when explicitly supplied by the tool.

An input hash cannot reveal that a timestamp changed. That specific explanation requires captured content or comparable generator evidence. Matching input/output fingerprints and declared graph connections can support propagation; a graph edge alone supports only an investigation path.

Rank findings by relevance to the selected task and strength of evidence. Use task durations as observed execution cost. Do not sum parallel task durations into claimed wall-clock savings. Any saved-time estimate needs a comparable measured reuse run and its assumptions.

## 7. CLI, local API, and lifecycle

Proposed commands:

```sh
# Intended interface; not implemented
rebuildlens record --name before -- pnpm turbo run build --summarize
rebuildlens record --name after -- pnpm turbo run build --summarize
rebuildlens compare before after --open
rebuildlens record --adapter next-build --name next-build -- pnpm build
rebuildlens record --adapter gradle --name gradle-build -- ./gradlew assemble --build-cache
rebuildlens inspect before
rebuildlens export comparison-id --format html --output report.html
```

Users who want to test clean-build cache reuse must request the appropriate clean/rebuild sequence themselves. Two ordinary consecutive builds may primarily show up-to-date checks; the UI should explain that distinction rather than manufacture a cache-miss investigation.

The `next-build` example is a proposed interface subject to its feasibility gate. It does not promise task-level miss reasons from arbitrary `pnpm build` scripts. Resolve the declared tool/version and explain unavailable layers rather than infer a framework's private cache protocol.

| Operation | Proposed local API          | Behavior                                                   |
| --------- | --------------------------- | ---------------------------------------------------------- |
| Session   | `GET /api/session`          | Project boundary, capture capabilities, supported versions |
| Run list  | `GET /api/captures`         | Local run metadata and completeness                        |
| Record    | `POST /api/recordings`      | Start an explicitly reviewed build invocation              |
| Compare   | `POST /api/comparisons`     | Validate capture IDs and create a comparison task          |
| Result    | `GET /api/comparisons/:id`  | Findings, task differences, and evidence references        |
| Evidence  | `GET /api/evidence/:id`     | Bounded approved capture evidence                          |
| Progress  | `GET /api/tasks/:id/events` | Session-authenticated event stream                         |
| Cancel    | `DELETE /api/tasks/:id`     | Stop the owned operation and preserve partial results      |

Bind to loopback, require a random session credential, validate Host/Origin, and scope reads to known bundle/evidence IDs. Use fetch-based streaming with authorization headers or a reviewed cookie/CSRF design. Avoid credentials in logs and exported URLs.

The first browser release may limit recording to CLI-issued invocations and expose analysis-only API operations until build-command authorization is implemented. Imported reports cannot supply executable commands. Never accept an arbitrary shell string from report contents.

Recording states: preparing, building, finalizing, complete, failed, or cancelled. Comparison states: validating, matching, analyzing, complete, incomplete, failed, or cancelled. Preserve the last completed comparison while a new one runs.

Cancellation must target the invocation owned by RebuildLens. Gradle can use shared daemons; do not terminate every daemon or unrelated builds. Validate cancellation behavior per launch strategy and visibly report a build that could not be stopped promptly.

## 8. UI/UX design

### Information architecture and first run

Main views: capture history, comparison, task detail, export, and compatibility/settings. Start with “Choose two builds to compare,” plus a bundled example. Avoid an empty analytics dashboard or a mandatory hosted connection.

Show the cache layer prominently: Turbo task, Nx task, Next.js build, CI restoration, or Gradle task. Each capture exposes its adapter capabilities. A Turbo cache miss does not imply the inner Next.js compiler cache missed; the UI must keep those observations separate. Next.js runtime investigation will be a later distinct workspace, not an unexplained extra badge in build results.

```mermaid
flowchart TD
  Choose["Choose two recorded builds"] --> Check{"Comparable evidence available?"}
  Check -->|Yes| Summary["Show executions and changed inputs"]
  Check -->|Partial| Warning["Explain missing evidence"]
  Warning --> Summary
  Check -->|No| Repair["Show a targeted capture command"]
  Summary --> Task["Select a task"]
  Task --> Proof["Inspect input difference and provenance"]
  Proof --> Export["Review and export report"]
```

At desktop widths, use a filterable task list on the left, a selected-task explanation/comparison in the center, and evidence details beside or below it. On smaller screens, switch between list and detail while preserving selection. Deep-link local routes to comparison/task IDs without exposing session credentials.

### Core screens

| Screen              | Primary information                                    | Primary action                |
| ------------------- | ------------------------------------------------------ | ----------------------------- |
| Capture picker      | Command, tool versions, checkout, time, completeness   | Select baseline and candidate |
| Comparison overview | Outcome counts, unmatched tasks, capture limitations   | Investigate an executed task  |
| Task detail         | Before/after outcome and input/implementation changes  | Open strongest evidence       |
| Evidence detail     | Fingerprints, optional content difference, provenance  | Copy a concise explanation    |
| Dependency context  | Relevant observed path around the selected task        | Move to an upstream task      |
| Export              | Included metadata, paths, snapshots, redaction preview | Save JSON or portable HTML    |

Present a sentence explaining the result before a trace or graph. Keep “observed input change,” “possible propagation,” and “unknown cause” visibly distinct. Full graph browsing is optional; a short path and table usually communicate an investigation better.

Use neutral surfaces, one accent, semantic status tokens, a system sans-serif for prose, and monospace for task paths/fingerprints. Support light/dark/system themes, selectable evidence, and full-path copy. No external fonts or CDN assets are needed.

### Required states and accessibility

Provide useful states for no captures, capture in progress, failed build with usable evidence, cancelled recording, unsupported adapter, incompatible builds, no changed inputs, missing snapshots, unmatched tasks, and partial export. Unknown must not look successful; a failed build need not hide all captured data.

Target WCAG 2.2 AA behavior: semantic tables, visible focus, text labels alongside colors, keyboard-operated filters/panels, reduced motion, readable zoom, and announced progress. Dependency views need a tabular alternative. Test an entire investigation without a mouse in both themes.

## 9. Privacy, trust, and correctness boundaries

Executing a build executes repository code. Recording a user-issued command is explicit execution; viewing an existing report must remain analysis-only. Adapter processes are not a sandbox.

Default captures exclude source snapshots and environment values. Build logs and command arguments can still contain secrets: apply bounded collection, structured redaction, explicit raw-log retention, and an export preview. Hashes can expose information through guessing; do not describe fingerprints as anonymization.

Treat imported JSON/HTML as untrusted data. Validate schemas and sizes, escape log/control sequences and HTML, reject path traversal, and never follow report-provided executable links. Exported reports must not contain the local session credential or issue background network requests. Include a schema version and explain redacted evidence.

Never suggest removing a correctness-critical input merely to improve cache reuse. Rules should describe the difference and offer a reviewable investigation, not silently modify build configuration.

## 10. Milestones and acceptance gates

| Milestone                         | Deliverable                                                           | Acceptance gate                                                                                         |
| --------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| M0: JS capture proof              | Turbo summary prototype, standalone Next.js spike, capability table   | A JS input change is evidenced; unsupported Next.js internals remain unknown; no forced Turbo migration |
| M1: Bootstrap                     | Cargo/pnpm, adapter contracts, fixture commands                       | Fresh checkout builds; Rust/TypeScript accept representative payloads; JS-only use needs no JVM         |
| M2: CLI comparison                | Record/import two JS builds, align tasks, show one evidenced change   | Stable, changed-input, and missing-evidence fixtures produce correct distinct outcomes                  |
| M3: Explanation engine            | Input/config/dependency rules and layer separation                    | Task-level evidence is not mislabeled as an inner compiler-cache cause; same-key misses remain honest   |
| M4: Local application             | Capture picker, task comparison, evidence, themes, export             | User completes the successful journey using real backend data with keyboard and mouse                   |
| M5: Reliability and CI            | Partial bundles, CI restoration evidence, cancellation, JSON policies | Missing evidence cannot silently pass; only owned work is cancelled; hosted CI details require capture  |
| M6: Adapter breadth and packaging | Independently gated Nx/Gradle adapters, prebuilt analyzer/UI          | Each adapter passes its fixtures; optional Kotlin JAR does not become a requirement for JS use          |
| M7: Release readiness             | Real-project investigations and support matrix                        | Explanations are reproduced and capture overhead documented; publication remains the owner's choice     |
| R0: Later runtime proof           | Version-specific Next.js instrumentation prototype                    | A controlled cache hit/miss/invalidation sequence is observed without changing application semantics    |
| R1: Later runtime workspace       | Timeline, cache identity, invalidation/revalidation evidence          | Explains supported stale-data cases with correlated evidence and explicit server/browser boundaries     |

M0 is the build go/no-go gate. If an adapter cannot capture sufficiently granular evidence reliably, narrow its promised explanation set before building UI around unavailable data. Review the first shipping adapter with the owner after the Turbo and standalone Next.js evidence spikes; the prototype order is not a promise of equal support.

### First implementation batch

1. Add Next.js, React, and Node fixtures using supported task-runner caching, plus a standalone Next.js project without Turbo.
2. Capture two real Turbo summaries with a controlled input/config change; independently map standalone Next.js build/CI evidence.
3. Define a small versioned manifest with completeness and provenance fields.
4. Parse two captures in Rust and show a real changed input in the terminal.
5. Add incomplete evidence, normal cache reuse, and nested Turbo/Next.js caching cases to prevent false explanations.
6. Record side effects, existing-viewer overlap, and adapter limits; review the support matrix before starting the browser UI. Validate Kotlin/Gradle independently when that adapter is implemented.

## 11. Validation strategy

Use real Turbo/Nx/Next.js build fixtures for JS adapters and Gradle TestKit for the Gradle adapter, plus Rust rule tests and Playwright browser-to-backend journeys. Expected results must come from known fixture behavior and actual tool outcomes, not snapshots of the analyzer alone.

JS cases include task/global input changes, relevant lockfile changes, captured environment-fingerprint differences without secret values, missing outputs, forced execution, disabled cache, same-key unavailable artifacts, unsupported summary schemas, dry-run versus actual execution, standalone Next.js without a task runner, absent/present CI restoration evidence, and an outer task miss with inner compiler reuse. Verify each Next.js version/bundler combination separately; do not infer Webpack/Turbopack equivalence.

Required cases: same build twice, local cache reuse after explicitly requested output removal, correct source invalidation, timestamp output, implementation change, toolchain change, relocation, no-source/skipped/non-cacheable tasks, included-build task collisions, changed task graph, absent cache entry, parallel execution, failed/cancelled build, truncated logs, unsupported parser format, redacted input, and missing snapshots.

Check that recording preserves task outputs and cache semantics. Test configuration-cache interaction explicitly rather than claim compatibility by assumption. Compare instrumented and uninstrumented fixture behavior and measure capture overhead separately from normal unit tests.

For document/report integrity, test malformed bundles, incompatible schemas, source-size bounds, escaping, and offline HTML use. For packaging, test clean machines with and without recording prerequisites.

## 12. Release criteria and later owner choices

A useful first release explains supported changes with evidence, handles unknowns honestly, and makes the local investigation easier than raw fingerprint logs. It needs dependable capture, understandable UI, exports, cancellation, compatibility documentation, and clean installation.

Revisit with the owner after the terminal slice: Gradle version breadth; init-script versus explicit plugin installation; optional snapshot defaults; which CI workflow matters first; whether run history needs SQLite; and which build system deserves the next adapter. Do not broaden to universal build diagnostics before the first adapter is dependable.

### Later Next.js runtime capability

The owner selected runtime debugging as a later stage. Its question is “why is this page/data cached, stale, or revalidated?” rather than “why did a build task execute?” Plan an opt-in Node/Next.js integration and, where browser-local behavior matters, a separate browser evidence source.

Use a versioned `RuntimeObservation` model for request/cache identity, relevant key/tag metadata, observed hit/miss, invalidation/revalidation events, timestamps, correlation IDs, and evidence coverage. Do not collect payloads, cookies, or secret-bearing keys by default. Redact identifiers before report export.

Next.js caching models differ by version and configuration. Prove a supported hit/miss/invalidation sequence using real fixtures, including current cache-component behavior where applicable, rather than wrapping every `fetch` and claiming comprehensive cache visibility. Request memoization, data/component caching, route output, and browser/router caches can require different evidence sources. Separate observed events from inferred causes and preserve unknowns.

Runtime acceptance requires an explanatory timeline for controlled stale-data and revalidation cases, correlation across only the layers actually observed, bounded instrumentation overhead, and unchanged application results. No runtime support is claimed by the first build release. Review the scope with the owner after the build application is useful.

Keep the repository private during incubation. Milestones do not authorize changing its visibility.

## 13. Primary references

- [Turborepo run summaries and dry runs](https://turborepo.dev/docs/reference/run)
- [Turborepo caching and existing viewers](https://turborepo.dev/docs/crafting-your-repository/caching)
- [Nx caching](https://nx.dev/docs/concepts/how-caching-works)
- [Next.js CI build caching](https://nextjs.org/docs/app/guides/ci-build-caching)
- [Next.js application caching](https://nextjs.org/docs/app/getting-started/caching)

- [Gradle cache-miss debugging](https://docs.gradle.org/current/userguide/build_cache_debugging.html)
- [Gradle build cache concepts](https://docs.gradle.org/current/userguide/build_cache_concepts.html)
- [Gradle common caching problems](https://docs.gradle.org/current/userguide/common_caching_problems.html)
- [BuildEventsListenerRegistry](https://docs.gradle.org/current/javadoc/org/gradle/build/event/BuildEventsListenerRegistry.html)
- [TaskSuccessResult](https://docs.gradle.org/current/javadoc/org/gradle/tooling/events/task/TaskSuccessResult.html)
- [Gradle TestKit](https://docs.gradle.org/current/userguide/test_kit.html)
- [Axum](https://docs.rs/axum/latest/axum/)
- [React](https://react.dev/learn/creating-a-react-app)
- [shadcn/ui with Vite](https://ui.shadcn.com/docs/installation/vite)
