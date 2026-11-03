# PR #46 review fixes

Use Docker container IDs recorded for this invocation for cleanup, never a name that may belong to another invocation. Bound cleanup, validate deadlines and stop the attached client on timeout. Keep visual baselines unchanged.

Acceptance: targeted negative tests and the full baseline pass. UI behavior needs browser journeys; visual runner changes need real Docker cleanup and pinned visual comparison. Protocol doubles are not engine measurement evidence.

Verification: frozen pnpm install and full `pnpm check` passed; all six final cleanup regressions and final lint passed. The pinned Docker visual comparison passed all 15 views without changing baselines (381 seconds including setup). The shared runner’s real deadline test also returned failure after 3 seconds and removed its container in ModuleLens. Final cleanup additionally confirms already-removed IDs through inventory and fails closed on daemon errors. Remote required checks remain pending.
