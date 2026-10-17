# CacheWhy

**Find out why your build rebuilt everything.**

CacheWhy is a proposed open-source diagnostic tool that compares two builds, identifies the inputs that changed, and explains how those changes affected cache reuse. Start with the question a developer already has: “Why did this task run again?”

Target ecosystems include **Next.js, React, Node, and Gradle projects through tool-specific adapters**. The owner selected build/CI cache diagnostics first and runtime cache debugging later. Framework detection alone does not establish which cache can be explained.

> **Status: planning.** This repository contains the product definition and implementation roadmap. There is no installable application yet. Commands and output below describe the intended interface; they are not available commands.

**Publication plan:** incubate in a private repository. The owner will decide when useful functionality is ready for a public open-source release.

See the [full implementation plan](docs/IMPLEMENTATION_PLAN.md) for technology tradeoffs, capture contracts, local backend interfaces, UI/UX, milestones, and acceptance criteria.

## The problem

A build can succeed while wasting minutes recompiling or retesting work that developers expected to reuse. Existing logs expose fingerprints and cache keys, but following those differences through task dependencies takes time. A changed generator output, absolute checkout path, toolchain version, or broad input declaration can invalidate more work than expected.

CacheWhy should turn that investigation into an explanation supported by inspectable evidence. A cache miss can be correct: the tool must explain it without encouraging developers to remove inputs required for a correct build.

## Intended experience

```sh
# Proposed interface — not implemented
cachewhy record --name before -- pnpm turbo run build --summarize
cachewhy record --name after -- pnpm turbo run build --summarize
cachewhy compare before after --open
# Separate proposed adapters; each has its own evidence limits
cachewhy record --adapter next-build --name next-build -- pnpm build
cachewhy record --adapter gradle --name gradle-build -- ./gradlew assemble --build-cache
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

Start by validating JavaScript/TypeScript build/CI evidence: a Turbo task-cache prototype plus a standalone Next.js feasibility track. React and Node projects participate through their actual build/task tools. Nx and Gradle remain separately gated adapters. Do not require an existing Next.js project to install Turbo to use the product.

The first release covers supported build/CI cache layers. Turbo task reuse, Next.js internal build caches, CI cache restoration, Gradle task reuse, package downloads, and runtime data/page caches are distinct. Results name the observed layer, tool/version, and capture completeness; unavailable inner-layer causes remain unknown.

Standalone Next.js diagnostic depth depends on supported evidence. A `.next/cache` directory does not prove reuse. Later runtime instrumentation will address stale data, cache identity, and invalidation/revalidation through a separate timeline and capability model.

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
  JS["JS task / Next.js build / CI adapters"] --> Capture["Versioned capture bundle"]
  Gradle["Optional Gradle + Kotlin adapter"] --> Capture
  Capture --> Analyze["Rust comparison and explanation engine"]
  Analyze --> Terminal["CLI findings"]
  Analyze --> Report["Local browser / static HTML report"]
  Inspect["Optional content snapshots"] --> Capture
```

Selected core and frontend direction: Rust, with React + TypeScript. Kotlin is specific to the Gradle adapter; JavaScript users do not need a JVM. Add Node helpers only where actual JavaScript tooling APIs or later runtime instrumentation require them. The owner selected these directions after reviewing alternatives.

Starting stack:

- **JS build/CI adapters:** ingest actual versioned tool evidence in Rust where possible, with optional Node/TypeScript helpers. Keep task-runner and inner framework caches distinct.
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

- Build Next.js, React, and Node task-cache fixtures plus standalone Next.js without Turbo.
- Prototype actual Turbo summary comparison and map native Next.js build/CI evidence separately; document existing-tool overlap.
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

- Differentially check findings against fixture ground truth and actual supported-tool diagnostics; validate Gradle independently for its adapter.
- Test relocations, absent cache entries, non-cacheable tasks, parallel task execution, redaction, and malformed bundles.
- Trial on consenting public projects and collect concrete examples of investigation time saved.

### 4. Release and expand

- Publish checksummed binaries and adapter compatibility documentation.
- Add independently validated Nx/Gradle adapters, CI artifact comparison, and reproducible reports after the first JS adapter is dependable.
- Later, prototype Next.js runtime instrumentation and a separate invalidation/revalidation timeline with its own correctness gate.

## Non-goals for the first release

- Hosting a remote build cache or replacing the build system.
- Automatically changing task inputs or deleting caches.
- Claiming that all executed tasks represent wasted work.
- Replacing the entire Develocity product.
- LLM-dependent explanations or source uploads.

## Existing tools and differentiation

Gradle already documents cache-miss debugging and explicitly identifies Develocity Build Scan Comparison as an automated option. CacheWhy's opportunity is a focused, local, open-source comparison and explanation workflow. This is an execution and usability opportunity, not a claim that cache diagnostics have never existed.

Turborepo also provides run summaries and lists existing community viewers. A summary viewer alone is insufficient differentiation. Validate that CacheWhy explains a concrete change more clearly and supports the developer's actual workflow before expanding adapters.

- [Turborepo summaries and existing viewers](https://turborepo.dev/docs/reference/run)
- [Next.js CI build cache](https://nextjs.org/docs/app/guides/ci-build-caching)
- [Next.js application caching](https://nextjs.org/docs/app/getting-started/caching)

- [Gradle: debugging build cache misses](https://docs.gradle.org/current/userguide/build_cache_debugging.html)
- [Gradle: build cache concepts](https://docs.gradle.org/current/userguide/build_cache_concepts.html)
- [Gradle: common caching problems](https://docs.gradle.org/current/userguide/common_caching_problems.html)

## Contribution and project health

Useful early contributions are minimal reproducible builds, documented capture limitations, and fixtures with known explanations. Never submit proprietary source, secrets, or unreviewed build captures. Adapter support must declare the exact tool versions tested.

The release should be judged by correct explanations, setup effort, and resolved investigations. GitHub stars are a possible outcome, not a validation metric by themselves.

## License

MIT. See [LICENSE](LICENSE).
