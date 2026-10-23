# Accessibility baseline

Stacked on `chore/engineering-baseline`. First of two steps toward the shared Lens "Instrument" direction; this step changes no visual identity.

## Acceptance criteria

- No visible text below 12px. Sizes are rem tokens (`--text-caption` 12px, `--text-meta` 13px, `--text-sm` 14px, `--text-base` 15px, `--text-md` 16px) so they follow the browser font-size setting. Status badges use 13px.
- Interactive targets reach 24×24 CSS px (WCAG 2.2, 2.5.8): nav and text links, disclosure summaries, search input, filters and tabs.
- One heading outline per page: the embedded inspector starts at h3 below the site's h2; the standalone app keeps h1.
- Theme: without a stored choice, follow `prefers-color-scheme`; apply before the first render; blocked storage never throws; theme switches apply without transitions so text and surfaces never mix palettes.
- Evidence tabs: roving tabindex, Arrow keys, Home and End.
- Counts are pluralized ("1 evidence difference").

## Verification

Browser journeys cover the text floor, keyboard tabs, plural, system theme with blocked storage, and the site heading outline, plus the existing axe audits in both themes and the mobile layout.

## Risks

Larger text increases density pressure in the task list and outcome rows; reviewed at 1536px and 390px. Visitors with a dark system preference now see the dark theme first.

## Next

Shared "Instrument" shell, Atkinson Hyperlegible self-hosted with Fontsource, and extraction of the duplicated UI into a shared package (separate PRs).
