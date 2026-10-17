# CacheWhy implementation plan

Status: design and planning; no application code has been implemented. Interfaces and repository paths below are proposed.

## 1. Product contract

CacheWhy compares two recorded builds and explains why work executed instead of being reused. Every explanation must identify the changed evidence, the affected task, and the limits of what was captured.

The first complete application consists of a Gradle capture adapter, a Rust CLI/comparison engine, a local browser interface, portable reports, and CI-friendly output. It needs no hosted service or account.

**First successful journey:** record two ordinary builds, select a task that unexpectedly executed, see a changed input with its supporting evidence, follow a relevant upstream connection, and export the explanation.

The first supported context is Gradle task-output caching for a documented version range. Configuration-cache reuse, incremental up-to-date checks, and dependency downloads must have separate labels. An executed task can be correct and inexpensive; the product should help investigation without declaring every execution wasteful.

## 2. Owner decisions and remaining recommendations

| Decision | Status | Consequence |
| --- | --- | --- |
| Repository visibility | Owner selected private incubation | Only the owner decides when useful functionality is ready to publish |
| Core and adapter languages | Owner selected Rust + Kotlin after reviewing alternatives | Rust powers analysis/local serving; Kotlin integrates with Gradle |
| Frontend stack | Owner selected React + TypeScript | Use Vite, Tailwind, and shadcn/ui for the local browser interface |
| First build system | Proposed: Gradle | A narrow adapter can be tested deeply before adding build systems |
| Application shape | Proposed: CLI + local browser UI | Reuse normal build commands and support offline inspection |
| Visual direction | Proposed: focused investigation view | Changed inputs and evidence precede a large dependency graph |

The owner selected these languages and frontend direction after comparing Rust/Kotlin, Kotlin/JVM, and TypeScript/Kotlin backends. Detailed library versions, capture integration, and release targets remain recommendations to validate during implementation.

## 3. Technology decisions and tradeoffs

### Rust core

Use Rust for capture ingestion, normalization, task matching, comparison rules, report generation, CLI commands, and local API lifecycle. Recommended candidates are `clap`, Tokio, Axum, `serde`, `serde_json`, `schemars`, and `tracing`. Verify compatible versions during bootstrap and commit Cargo.lock.

Rust fits a reusable analysis engine and bounded processing of potentially large bundles. Portable prebuilt binaries help CLI and CI adoption. The benefit is a maintainable shared core; hashing and language choice alone do not guarantee faster investigations.

A Kotlin/JVM-only implementation could reduce the number of languages and integrate naturally with Gradle. Its tradeoff is requiring a JVM for report analysis and serving. Rust adds release packaging and a cross-language contract, so prove the capture-to-analysis boundary before committing to a broad UI.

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
  CLI["Rust CLI / build launcher"] --> Build["Gradle invocation + Kotlin adapter"]
  Build --> Bundle["Manifest + bounded capture evidence"]
  Bundle --> Engine["Rust comparison engine"]
  UI["React local browser UI"] --> API["Axum session API"]
  API --> Engine
  Engine --> Rules["Deterministic explanation rules"]
  Rules --> Reports["CLI / JSON / portable HTML"]
  API --> CLI
```

Separate recording from analysis. Comparing existing bundles must work without Gradle or a JVM. Opening a report must never execute captured commands or load project build logic.

| Proposed path | Responsibility |
| --- | --- |
| `crates/model` | Capture/report schemas and generated contract definitions |
| `crates/capture` | Invocation lifecycle, bundle writer, parser adapters |
| `crates/compare` | Task matching, input differences, evidence rules |
| `crates/server` | Local session API and bundled frontend serving |
| `crates/cli` | Record, compare, inspect, and export commands |
| `adapters/gradle` | Kotlin capture JAR and init-script integration |
| `packages/contracts` | Generated TypeScript schemas/types and validators |
| `apps/web` | Browser application and component tests |
| `fixtures/gradle` | Small builds with known execution/cache behavior |
| `packaging` | Binary/JAR distribution and clean-machine checks |

Use Cargo and a small pnpm workspace, plus the adapter's Gradle build. Keep their versions locked and their contracts tested; avoid additional monorepo infrastructure initially.

## 5. Capture and comparison model

A `CaptureManifest` records schema and adapter versions, supported capabilities, build ID, selected task command, Gradle/JDK versions, OS, checkout identity, relevant non-secret execution settings, timestamps, exit status, and completeness. Capture command arguments only through a redaction policy because they can contain credentials.

Each `TaskObservation` records a build-qualified task identity, task type, outcome, available cache eligibility/reason, cache-key evidence, implementation identity, named input fingerprints, output-property identities, timing, dependency evidence, and provenance references. Every field distinguishes present, unavailable, redacted, and not applicable.

Identify tasks by build identity plus task path. Included builds can contain the same task path as the main build. Renamed tasks and changed build topology need an explicit mapping or an unmatched result, rather than guessed correspondence.

A `Comparison` records both capture identities, compatibility checks, matched/unmatched tasks, changed evidence, rules evaluated, and warnings. A `Finding` includes a stable rule ID, plain-language title, affected tasks, evidence IDs, observed/inferred/unknown category, suggested investigation, and limitations.

### Comparison semantics

| Observation | Product interpretation |
| --- | --- |
| Same task, changed implementation fingerprint | Implementation changed under the recorded capture semantics |
| Named input fingerprint changed | That declared input differs; inspect available underlying evidence |
| Same cache key, task executed | Reuse did not occur; do not invent a cache-storage or eviction explanation |
| Task up-to-date | Incremental reuse; keep distinct from a build-cache hit |
| Task skipped, no source, or not cacheable | Preserve the actual outcome; do not count it as a failed cache hit |
| Missing task or fingerprint | Unmatched/incomplete evidence, never silently unchanged |
| Different capture/tool semantics | Warn, limit comparison, or reject incompatible fields |

Differences in toolchain or Gradle versions are relevant context, but are not automatically the cause of every changed cache key. A changed key does not establish that the remote cache was consulted or contained an entry.

## 6. Recording and explanation pipeline

1. Resolve the project, explicit build executable, output location, and supported adapter version. Show the exact invocation with sensitive values redacted.
2. Start capture around the developer's chosen build. Do not append `clean`, delete caches, alter task inputs, or force reruns unless explicitly requested.
3. Capture supported task events and bounded debug evidence. Keep adapter events in a dedicated output file/channel rather than mixing them with arbitrary build stdout.
4. Finalize atomically with an end marker and completeness metadata. Failed and cancelled builds remain identifiable partial captures.
5. Match comparable tasks and evidence. Analyze changed implementations/inputs before ranking upstream connections.
6. Generate explanations with links to the observations that support them. Export the same normalized result used by the CLI and UI.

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
cachewhy record --name before -- ./gradlew assemble --build-cache
cachewhy record --name after -- ./gradlew assemble --build-cache
cachewhy compare before after --open
cachewhy inspect before
cachewhy export comparison-id --format html --output report.html
```

Users who want to test clean-build cache reuse must request the appropriate clean/rebuild sequence themselves. Two ordinary consecutive builds may primarily show up-to-date checks; the UI should explain that distinction rather than manufacture a cache-miss investigation.

| Operation | Proposed local API | Behavior |
| --- | --- | --- |
| Session | `GET /api/session` | Project boundary, capture capabilities, supported versions |
| Run list | `GET /api/captures` | Local run metadata and completeness |
| Record | `POST /api/recordings` | Start an explicitly reviewed build invocation |
| Compare | `POST /api/comparisons` | Validate capture IDs and create a comparison task |
| Result | `GET /api/comparisons/:id` | Findings, task differences, and evidence references |
| Evidence | `GET /api/evidence/:id` | Bounded approved capture evidence |
| Progress | `GET /api/tasks/:id/events` | Session-authenticated event stream |
| Cancel | `DELETE /api/tasks/:id` | Stop the owned operation and preserve partial results |

Bind to loopback, require a random session credential, validate Host/Origin, and scope reads to known bundle/evidence IDs. Use fetch-based streaming with authorization headers or a reviewed cookie/CSRF design. Avoid credentials in logs and exported URLs.

The first browser release may limit recording to CLI-issued invocations and expose analysis-only API operations until build-command authorization is implemented. Imported reports cannot supply executable commands. Never accept an arbitrary shell string from report contents.

Recording states: preparing, building, finalizing, complete, failed, or cancelled. Comparison states: validating, matching, analyzing, complete, incomplete, failed, or cancelled. Preserve the last completed comparison while a new one runs.

Cancellation must target the invocation owned by CacheWhy. Gradle can use shared daemons; do not terminate every daemon or unrelated builds. Validate cancellation behavior per launch strategy and visibly report a build that could not be stopped promptly.

## 8. UI/UX design

### Information architecture and first run

Main views: capture history, comparison, task detail, export, and compatibility/settings. Start with “Choose two builds to compare,” plus a bundled example. Avoid an empty analytics dashboard or a mandatory hosted connection.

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

| Screen | Primary information | Primary action |
| --- | --- | --- |
| Capture picker | Command, tool versions, checkout, time, completeness | Select baseline and candidate |
| Comparison overview | Outcome counts, unmatched tasks, capture limitations | Investigate an executed task |
| Task detail | Before/after outcome and input/implementation changes | Open strongest evidence |
| Evidence detail | Fingerprints, optional content difference, provenance | Copy a concise explanation |
| Dependency context | Relevant observed path around the selected task | Move to an upstream task |
| Export | Included metadata, paths, snapshots, redaction preview | Save JSON or portable HTML |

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

| Milestone | Deliverable | Acceptance gate |
| --- | --- | --- |
| M0: Capture proof | Kotlin/API/debug-output spike and capability table | A known input change is captured without pretending generic hashes equal Gradle fingerprints; unsupported evidence is explicit |
| M1: Bootstrap | Cargo, Gradle adapter, pnpm, versioned contracts, fixture commands | Fresh checkout builds; Kotlin/Rust/TypeScript accept the same representative payloads |
| M2: CLI comparison | Record two builds, align tasks, show one evidenced change | Stable fixture, source-change fixture, and missing-evidence fixture produce correct distinct outcomes |
| M3: Explanation engine | Implementation/input rules and bounded dependency context | A generated-output example links to proof; ordinary up-to-date work is not a cache miss |
| M4: Local application | Capture picker, task comparison, evidence, themes, export | User completes the successful journey using real backend data with keyboard and mouse |
| M5: Reliability and CI | Partial bundles, cancellation, schema checks, JSON policies | Missing evidence cannot silently pass a policy; recording does not kill unrelated daemons |
| M6: Packaging | Prebuilt analyzer/UI plus compatible adapter JAR | Reports can be analyzed without a JVM; recording prerequisites are explicit on supported systems |
| M7: Release readiness | Real-project investigations and support matrix | Explanations are reproduced and capture overhead documented; publication remains the owner's choice |

M0 is the go/no-go gate. If the adapter cannot capture sufficiently granular evidence reliably, narrow the promised explanation set before building UI around unavailable data.

### First implementation batch

1. Add minimal Gradle fixtures: stable reuse, changed source, generated timestamp, and relocated checkout.
2. Capture supported outcomes/timing and discover the exact input evidence available for one supported Gradle version.
3. Define a small versioned manifest with completeness and provenance fields.
4. Parse two captures in Rust and show a real changed input in the terminal.
5. Add an incomplete-capture case and a normal up-to-date case to prevent false explanations.
6. Record instrumentation side effects and decide the supported capture strategy before starting the browser UI.

## 11. Validation strategy

Use Gradle TestKit or equivalent real-build fixtures to verify capture, plus Rust tests for task matching/rules and Playwright for browser-to-backend journeys. Expected results must come from known fixture behavior and actual Gradle outcomes, not snapshots of the analyzer alone.

Required cases: same build twice, local cache reuse after explicitly requested output removal, correct source invalidation, timestamp output, implementation change, toolchain change, relocation, no-source/skipped/non-cacheable tasks, included-build task collisions, changed task graph, absent cache entry, parallel execution, failed/cancelled build, truncated logs, unsupported parser format, redacted input, and missing snapshots.

Check that recording preserves task outputs and cache semantics. Test configuration-cache interaction explicitly rather than claim compatibility by assumption. Compare instrumented and uninstrumented fixture behavior and measure capture overhead separately from normal unit tests.

For document/report integrity, test malformed bundles, incompatible schemas, source-size bounds, escaping, and offline HTML use. For packaging, test clean machines with and without recording prerequisites.

## 12. Release criteria and later owner choices

A useful first release explains supported changes with evidence, handles unknowns honestly, and makes the local investigation easier than raw fingerprint logs. It needs dependable capture, understandable UI, exports, cancellation, compatibility documentation, and clean installation.

Revisit with the owner after the terminal slice: Gradle version breadth; init-script versus explicit plugin installation; optional snapshot defaults; which CI workflow matters first; whether run history needs SQLite; and which build system deserves the next adapter. Do not broaden to universal build diagnostics before the first adapter is dependable.

Keep the repository private during incubation. Milestones do not authorize changing its visibility.

## 13. Primary references

- [Gradle cache-miss debugging](https://docs.gradle.org/current/userguide/build_cache_debugging.html)
- [Gradle build cache concepts](https://docs.gradle.org/current/userguide/build_cache_concepts.html)
- [Gradle common caching problems](https://docs.gradle.org/current/userguide/common_caching_problems.html)
- [BuildEventsListenerRegistry](https://docs.gradle.org/current/javadoc/org/gradle/build/event/BuildEventsListenerRegistry.html)
- [TaskSuccessResult](https://docs.gradle.org/current/javadoc/org/gradle/tooling/events/task/TaskSuccessResult.html)
- [Gradle TestKit](https://docs.gradle.org/current/userguide/test_kit.html)
- [Axum](https://docs.rs/axum/latest/axum/)
- [React](https://react.dev/learn/creating-a-react-app)
- [shadcn/ui with Vite](https://ui.shadcn.com/docs/installation/vite)
