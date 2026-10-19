# RebuildLens visual redesign

Owner request: redesign RebuildLens and create a new logo. Scope: the React inspector, matching project site, SVG identity/favicon and README banner. Keep the existing Rust analyzer, contracts, evidence semantics, local trust boundaries, creator credit, and draft/private status.

## Direction and choices

A precise investigation workspace: pale slate surfaces, ink typography, electric blue for navigation and findings, restrained amber for executed tasks and green for observed reuse. The mark uses two bold interlocking facets with a diagonal negative-space channel, suggesting two build states being compared. Deliver it as a small original SVG so it stays crisp in navigation, the README and browser tabs. No raster generation, remote font/icon requests, or dependencies are needed.

Continue with React/TypeScript and Vite: this is a presentation and interaction change, and the existing stack already handles the local Rust-backed inspector. Feature-oriented Landing.tsx separates the product page from shared controls. Replace the inherited mixed-product stylesheet with focused RebuildLens tokens and component rules. No backend, contract or dependency changes.

## Acceptance

- Distinctive and consistent app, site, logo, favicon, and repository banner.
- A clear hierarchy: build pair → counts → task → finding → supporting evidence.
- Keep search/filters, dependency navigation, keyboard tabs, import, export, theme choice and full creator attribution working.
- Match light and dark palettes, visible focus, readable text (12px floor), reduced-motion behavior, valid heading outlines, no page overflow at mobile/tablet widths.
- Use real fixture evidence in the hero, distinguish actual recorded evidence from live sessions, and preserve uncertainty.
- Review actual browser captures and run existing meaningful browser journeys, axe audits, formatting, lint, TypeScript and production builds. Full Rust/live-session/security checks run in current-head CI.
- Update the existing draft PR with evidence; do not merge, publish Pages or change visibility.

## Risks and verification

Long hashes, task identities, names and the embedded inspector must fit narrow layouts. Native task list scrolling must not hide keyboard focus. The static site's setup CTA must communicate source-preview requirements rather than invent an installable release. The imported token/API behavior is outside this change.

Verification results and any limitations are recorded in the PR after browser review. Follow-up product features remain in the existing roadmap.

## Validation and handoff

Formatting, TypeScript, scoped frontend lint, and both production builds passed locally. Seven isolated browser journeys cover the recorded workflow/export/dependencies, site explorer, accessibility baseline, system/blocked-storage themes, heading outline/text floor, creator credit/reduced motion, and a 12-case screen-size/theme/app-site matrix. The matrix runs axe audits at 360px, 768px and 1280px in both themes and verifies no page overflow, loaded logos and unclipped evidence tabs.

Browser captures in `assets/inspector-preview.webp` and `assets/site-preview.webp` are losslessly encoded from the running application. Local Chromium needs isolated test invocations in this container; CI uses the repository's unchanged standard Playwright browser. The full Rust-backed session/import journey, integration/adapter tests and security baseline run in current-head CI; they were not claimed as local passes. No CI gates were weakened, and no dependencies or trust boundaries changed.

Owner refinement: replace the initial loop-and-lens mark with the split-frame identity. The shared creator heart now uses saturated red in both themes. Update SVG banner, favicon, README captures and color/fill regression checks together.
