# RebuildLens design direction

A precise investigation workspace with ink typography, pale slate surfaces, and an electric-blue accent. Light mode feels like a clean engineering notebook; dark mode uses navy surfaces with the same hierarchy and brighter blue signals. Amber denotes recorded execution, green observed reuse; neither color labels a build as wasted work.

## Identity

The original mark in `assets/logo.svg` uses two interlocking diagonal facets: a split frame suggesting two build states and the space between them. The same asset powers application/site navigation and the Vite-built favicon. The README banner carries its geometry and palette. `assets/brand-preview.webp` shows light/dark and small-size renderings. Keep the mark static and recognizable at small sizes; no remote image or font requests are required.

## Application

The first line says the whole result in one sentence, next to the two builds it compares. Below it, a grouped task list stands beside the answer for the selected task. The answer reads from top to bottom: outcome before and after, what happened, why, what was different, linked tasks, the next step, and where the evidence comes from with its limits. No tabs, no counters without a sentence, no panel that repeats another one. Selection uses a marker and `aria-selected` in addition to color. Search supports Ctrl/Cmd+K, and arrow keys move through the list.

On narrow screens the list comes first; choosing a task shows its answer with a way back. Long identifiers and hashes break inside their containers. Sentences keep their limits: changed fingerprints do not expose source text, a dependency link is not proof of changed output bytes, and a cache miss can be correct.

The layout comes from `packages/ui/workbench.tsx` and `workbench.css`, which are identical in the three Lens repositories; change them in all three. The sentences come from `packages/ui/wording.ts`. Change a sentence there, not in a component, and extend `tests/e2e/wording.spec.ts`.

## Project site

The exhibit is a ledger of six recorded tasks: a changed file enters at the top and runs down through the tasks that depend on it. Every status and reason comes from the bundled fixture, never from invented numbers. The page (`apps/site/src/Landing.tsx`) opens with one exhibit, then the working inspector, installation from the release archive, the setup for coding agents and the limits of the tool. Navigation, command blocks, questions and footer come from `apps/site/src/kit.tsx` and `kit.css`, which are identical in the three Lens repositories; change them in all three. Tokens and the exhibit belong to this repository (`site.css`).

Write for someone who has never seen the tool: say what it does and what the reader gets, in plain words. No slogans above headings, no decorative cards or fake windows, no counts or claims without a source. The install command names the version in `package.json`, so publish the site only after that release is public. `apps/site/public/og.png` is a 1200×630 capture of the page for link previews; renew it when the opening changes.

## Interaction and accessibility

Use the rem tokens in `packages/ui/styles.css`; no text below 12px. Pair status text with color, preserve clear focus outlines, the keyboard patterns of the list and tabs, and Radix dialog focus handling, and maintain the shared 44px creator-credit target. The site and app share system-aware light/dark themes and reduced-motion support. Keep the full creator credit: “Made with ♥ by Andreas Armanious”, linked to his GitHub profile.

Check actual browser captures at mobile, tablet, and desktop widths in both themes. Run workflow tests and axe audits; visual polish does not waive accessibility or evidence correctness. Publication and release remain separate owner actions.
