# CacheWhy

**Find out why your build rebuilt everything.**

CacheWhy is a proposed open-source diagnostic tool that compares two builds, identifies the inputs that changed, and explains how those changes affected cache reuse. Start with the question a developer already has: “Why did this task run again?”

> **Status: planning.** This repository contains the product definition and implementation roadmap. There is no installable application yet. Commands and output below describe the intended interface; they are not available commands.

**Publication plan:** incubate in a private repository. The owner will decide when useful functionality is ready for a public open-source release.

See the [full implementation plan](docs/IMPLEMENTATION_PLAN.md) for technology tradeoffs, capture contracts, local backend interfaces, UI/UX, milestones, and acceptance criteria.

## The problem

A build can succeed while wasting minutes recompiling or retesting work that developers expected to reuse. Existing logs expose fingerprints and cache keys, but following those differences through task dependencies takes time. A changed generator output, absolute checkout path, toolchain version, or broad input declaration can invalidate more work than expected.

CacheWhy should turn that investigation into an explanation supported by inspectable evidence. A cache miss can be correct: the tool must explain it without encouraging developers to remove inputs required for a correct build.

## Intended experience

```sh
# Proposed interface — not implemented
cachewhy record --name before -- ./gradlew assemble --build-cache
cachewhy record --name after -- ./gradlew assemble --build-cache
cachewhy compare before after --open
```

Illustrative finding:

> The runtime classpath changed between the two builds. A generated properties file contains a different timestamp. The downstream test task therefore received a different classpath input. Open the content difference and the dependency path to inspect the evidence.

The initial terminal report should answer four questions:

1. Which expected cache hits became executions?
2. Which recorded inputs or task implementations changed?
3. Which upstream output changes are connected to those inputs?
4. What should the developer inspect next?

The browser report adds a task comparison, input differences, dependency paths, durations, and evidence references. It runs locally and needs no account or hosted service.

## Initial audience and scope

Start with Gradle JVM and Android projects that already use task-output caching. Support one explicitly tested Gradle version range before adding other build systems.

The first release covers task-output cache diagnostics. Gradle's configuration cache, dependency-download cache, and incremental up-to-date checks are distinct concepts and must be labeled separately. Results include the build command, tool versions, OS, checkout identity, and capture completeness.

## Product requirements

| Capability | Required behavior |
| --- | --- |
| Capture | Record build/task identity, execution outcome, available input fingerprints, implementations, outputs, timing, and dependency edges |
| Compare | Align comparable tasks and expose changed, missing, and unavailable evidence |
| Explain | Rank changed inputs and show the observed dependency path; distinguish direct evidence from inferred propagation |
| Filter | Focus on executed cacheable tasks, task groups, changed inputs, or missing evidence |
| Export | Produce versioned JSON and a portable static HTML report |
| Privacy | Keep captures local; omit environment values and file contents unless explicitly requested |
| CI | Compare supplied artifacts and emit a concise summary without requiring a hosted service |

## Proposed architecture

```mermaid
flowchart TD
  Build["Gradle build + capture adapter"] --> Capture["Versioned capture bundle"]
  Capture --> Analyze["Rust comparison and explanation engine"]
  Analyze --> Terminal["CLI findings"]
  Analyze --> Report["Local browser / static HTML report"]
  Inspect["Optional content snapshots"] --> Capture
```

Selected core and frontend direction: Rust + Kotlin, with React + TypeScript. The owner chose this after reviewing backend alternatives. Individual libraries and adapter integration details remain subject to implementation validation.

Starting stack:

- **Kotlin Gradle adapter:** operates close to task execution and Gradle metadata. First spike must establish what evidence is available through supported APIs and debug output. Internal APIs, if unavoidable, must be isolated and version-gated.
- **Rust CLI and analyzer:** `clap`, `serde`, bounded parsing, deterministic comparisons, portable binaries, and an engine reusable by CI and the UI.
- **React + TypeScript + Vite:** task and evidence inspection. Bundle a static build with the application; no external frontend host is required.
- **Local capture directories and JSON:** immutable capture bundles first. Add SQLite only if real history/query needs justify it.

A single capture bundle should include a schema version, build identity, tasks, input evidence, dependency edges, capture warnings, and optional content snapshots. Never silently treat an uncaptured input as unchanged.

## Explanation rules

Begin with deterministic rules: changed implementation, changed declared input, relocated absolute path, changed toolchain, non-repeatable generated output, and task not eligible for caching. Each finding must identify its evidence and limitations.

Fingerprint changes alone cannot reveal a file's changed text or prove that an input is unnecessary. Content explanations require a separately captured snapshot. A dependency edge alone does not establish that every downstream task missed its cache. Prefer “connected to” or “likely propagation” until the recorded outputs and downstream inputs support a stronger statement.

Durations can show observed execution cost. Claimed time savings require a comparable measured cached run and must account for parallel execution; summing task durations is not wall-clock time saved.

## Implementation roadmap

### 0. Validate capture feasibility

- Build fixtures for a stable build, legitimate source change, generated timestamp, changed toolchain, and relocated checkout.
- Map supported Gradle APIs and log evidence to the proposed schema.
- Document evidence that cannot be captured reliably and the supported version range.
- **Exit criterion:** two fixture captures explain at least one real cache miss through recorded input evidence.

### 1. Deliver the terminal comparison

- Implement capture ingestion, schema validation, task matching, and deterministic differences.
- Add actionable errors for incompatible captures, missing tasks, and incomplete evidence.
- **Exit criterion:** a developer can compare two ordinary builds and inspect the first relevant changed input without reading raw fingerprint logs.

### 2. Deliver the complete local application

- Build run selection, task filters, changed-input detail, dependency paths, and export.
- Add light/dark themes, keyboard navigation, and readable empty/error/loading states.
- **Exit criterion:** all terminal evidence is inspectable in the UI and an exported report works offline.

### 3. Prove correctness and usefulness

- Differentially check findings against fixture ground truth and manually inspected Gradle diagnostics.
- Test relocations, absent cache entries, non-cacheable tasks, parallel task execution, redaction, and malformed bundles.
- Trial on consenting public projects and collect concrete examples of investigation time saved.

### 4. Release and expand

- Publish checksummed binaries and adapter compatibility documentation.
- Add CI artifact comparison, reproducible bug reports, and additional build adapters only after Gradle is dependable.

## Non-goals for the first release

- Hosting a remote build cache or replacing the build system.
- Automatically changing task inputs or deleting caches.
- Claiming that all executed tasks represent wasted work.
- Replacing the entire Develocity product.
- LLM-dependent explanations or source uploads.

## Existing tools and differentiation

Gradle already documents cache-miss debugging and explicitly identifies Develocity Build Scan Comparison as an automated option. CacheWhy's opportunity is a focused, local, open-source comparison and explanation workflow. This is an execution and usability opportunity, not a claim that cache diagnostics have never existed.

- [Gradle: debugging build cache misses](https://docs.gradle.org/current/userguide/build_cache_debugging.html)
- [Gradle: build cache concepts](https://docs.gradle.org/current/userguide/build_cache_concepts.html)
- [Gradle: common caching problems](https://docs.gradle.org/current/userguide/common_caching_problems.html)

## Contribution and project health

Useful early contributions are minimal reproducible builds, documented capture limitations, and fixtures with known explanations. Never submit proprietary source, secrets, or unreviewed build captures. Adapter support must declare the exact tool versions tested.

The release should be judged by correct explanations, setup effort, and resolved investigations. GitHub stars are a possible outcome, not a validation metric by themselves.

## License

MIT. See [LICENSE](LICENSE).
