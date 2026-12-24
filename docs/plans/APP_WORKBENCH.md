# Inspector redesign

The owner asked for a better inspector UI and UX on 23 December 2026 and chose one of three mockups: a list next to the answer, with the whole result in one sentence on top.

## Problem

The inspector opened with counters and a table of tasks. The reader had to pick a task, read a rule name and open tabs to learn why it ran. The same information sat in several panels, and on a phone the task list and the finding competed for the first screen.

## Acceptance criteria

- The first line answers the question for the whole comparison, for example how many tasks ran and which changed file they are linked to.
- The list groups tasks by what happened in the second build and gives each reason in a few words.
- The selected task shows, in this order: what happened, why, what was different, linked tasks, the next step, and where the evidence comes from with its limits. Nothing essential is behind a tab.
- Every existing function stays: capture picker, import, export, saved reports, search, filters, dependency links, copy.
- On a narrow screen the list and the answer take turns, and focus follows.
- The list is one tab stop with arrow keys, Home and End. Axe finds nothing in both themes. Nothing scrolls sideways at 320 px.
- 2,000 tasks stay usable.

## Approach

`packages/ui/workbench.tsx` and `workbench.css` hold the layout, search, filters, keyboard handling and the narrow-screen behavior. They know nothing about builds and are identical in the three Lens repositories. `packages/ui/wording.ts` turns the structured rule and evidence of a report into sentences; it is pure and tested on its own. The report format, the engine and the CLI texts do not change.

## Risks

- Short sentences can claim too much. The wording follows the project invariants: a changed fingerprint is not changed text, a dependency link is not proof of changed output, a miss with the same key has no visible cause, and missing evidence is never "unchanged". `tests/e2e/wording.spec.ts` checks these cases.
- The shared files can drift between the repositories. `docs/DESIGN.md` says to change them in all three.
- The project site embeds the inspector, so it changes the next time the site is published.

## Verification

`pnpm check`, `pnpm check:ui`, `pnpm test:visual` with every changed baseline reviewed, and a saved report with 2,000 tasks and 1,200 changed files in one task.
