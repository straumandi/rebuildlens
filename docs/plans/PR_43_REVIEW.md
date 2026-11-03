# PR #43 review fixes

An unrecognized --only selection ran no compatibility cases and returned success. Reject empty selections before work starts, and bound comparison processes.

Acceptance: targeted negative tests and the full baseline pass. UI behavior needs browser journeys; visual runner changes need real Docker cleanup and pinned visual comparison. Protocol doubles are not engine measurement evidence.

Verification: frozen pnpm install and full `pnpm check` passed, including the new unknown-selection regression and 21 adapter/API integration tests against real Turbo 2.10.13. The four-combination optional compatibility campaign was not repeated because supported semantics and fixtures are unchanged. Existing historical matrix evidence remains identified by its recorded date. Remote required checks remain pending.
