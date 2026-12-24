# Accessibility review record

Automated checks (axe, WCAG 2.0/2.1/2.2 A and AA tags) run on the app and site in both themes, at several widths, on dialogs, the capture folder and saved reports as part of `pnpm check:ui`. Automated checks cannot certify accessibility; this record describes the manual pass that accompanies them.

## Manual pass — 26 October 2026, macOS 15, Chromium (Playwright 1.64.1)

| Area                | What was checked                                                                                                                                                                 | Result                                                                                     |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Keyboard only       | Skip link, ⌘/Ctrl+K task search, task list, filters, evidence tabs (arrow keys, Home/End), dependency links, capture selects and Compare, Open report, Import and Export dialogs | Complete without a pointer. Automated in `keyboard only: …` and the capture-folder journey |
| Focus restoration   | Export and Import dialogs return focus to their trigger on Escape; following a dependency keeps focus in the evidence panel                                                      | Pass                                                                                       |
| Announcements       | Pending and completed comparisons, saved-report opening and capture-folder loading use polite `status` regions; refused comparisons and session errors use `alert`               | Verified in the accessibility tree                                                         |
| Zoom and reflow     | 320 CSS px (400 % zoom at 1280 px) on app and site, header actions wrap                                                                                                          | Automated                                                                                  |
| Reduced motion      | No endless decorative animation with `prefers-reduced-motion: reduce`                                                                                                            | Automated                                                                                  |
| Long identifiers    | 150-character package/task IDs and long input paths wrap without horizontal page scroll                                                                                          | Visual baseline `long-identifiers-dark`                                                    |
| Contrast and themes | Both themes pass axe colour-contrast on every audited view                                                                                                                       | Automated                                                                                  |

## Update — 24 December 2026, inspector redesign

The task list is now one tab stop with arrow keys, Home and End, and there are no evidence tabs. On narrow screens the list and the answer take turns; focus moves to the answer and back to the chosen task. The browser tests cover both, and axe passes on every audited view in both themes. The rows on evidence tabs above describe the earlier layout.

**Not done:** a pass with VoiceOver, NVDA or JAWS; screen-reader output was inferred from roles and names, not heard. Forced-colours mode was not checked. These remain release follow-ups.
