# Audit plan: dockhand-approvals (`pirome.dockhand-approvals`)

Baseline: Pi Roam 1.11.0 (pinned). `npm run verify` green on `origin/main`.
No high-severity findings: this is a close adaptation of `rc-approvals`.
All fixes are behavior-preserving (mostly tests and docs).

## Findings and fixes

1. **Core gate safety branches untested** (MED, test-only). Changed-arguments
   after an ask, hidden/too-long summary refusal at the gate, expired/closed
   settlement, deny-while-parked: none are exercised as a hook. Fix was to be
   a `kindServer` hook test (the rc-tally pattern), but `testPlugin` refuses
   this worker facet's `v1/worker/harness` import for an external root in
   1.11.0 (not among the host exports offered; rc-tally runs inside the host
   package). Instead the reachable branches are pinned end-to-end in
   `test/e2e.test.ts` beside the existing too-long/declined/restart cases:
   a hidden (too-deep) call refused without asking, and a parked call
   refused when the rules change to deny while it waits. The expired
   settlement (the request lasts a day; no harness clock control) and the
   changed-arguments refusal (needs a pre-gate rewriting-hook fixture)
   remain hook-only; flagged with the upstream gap, not worked around.
2. **Reload-while-held unverified** (LOW, test-only). `README.md` claims
   plugin-reload races re-raise idempotently; no test pins it. Fix: a
   `kindServer` reload-while-held case (added). The e2e apply-while-parked
   case was dropped: `testServer` exposes no facet apply, and the worker
   facet does not build under `testPlugin` for an external root (finding 1);
   the restart case pins the same settlement path.
3. **No page test for the Settings part; no catalog test** (LOW). Fix:
   `test/rules-settings.test.tsx` (draft survives a refused save, Save
   disabled with a problem line, reader sees plain text) and
   `test/messages.test.ts` (every key renders; local check — `checkCatalog`
   is not exported by 1.11.0's `/v1/testing`).
4. **Server refusal carries no person-facing message** (LOW). `checked()`
   throws `invalid` with no `{ message }`; the Settings page then shows raw
   English. Human-visible delta is minimal (the UI already disables Save
   with that exact catalog text). Fix: add `{ message:
   messages.message("problems", …) }` reusing the existing key; pin code+key
   in the test with `refused(...)`.
5. **Caps live in the wrong layer** (LOW). `contract.ts` imports
   `SUMMARY_MAX` from the 188-line `summary.ts`; schema limits are duplicated
   as literals in `worker.ts`. Fix: define/export the caps in `contract.ts`
   (same numbers); `summary.ts` imports and re-exports it so its test is
   untouched; `worker.ts` imports the caps.
6. **Documentation drift** (LOW, docs-only):
   - README still describes a single read-only `mcp-dockhand` server; the
     repo now ships the two-instance stack in `deploy/dockhand/`. Rewrite to
     point there.
   - CHANGELOG `[Unreleased]` guidance ("add the two `ask` lines") is
     superseded by the gate-scope inversion; amend/remove that bullet.
   - The `env=` alias for `environment=` is accepted by `rules.ts` but
     undocumented. Document it in the README (do not remove it — existing
     rules texts may use it).
7. **Small gate/summary cleanups** (LOW): drop the never-read
   `Asked.environment` memo field; assess arguments only when the verdict is
   `ask` (changed-arguments check still runs first against the memo, so
   observable precedence is identical); slice a huge string leaf before
   `JSON.stringify` so the cap claim holds per-leaf (outcomes unchanged —
   JSON length ≥ raw length).

## Tests

New `test/worker.test.ts`, `test/rules-settings.test.tsx`,
`test/messages.test.ts`, reload cases in `test/server.test.ts`/`e2e.test.ts`;
existing suites unchanged in expectations except the two refusal assertions
now pinning code+key.

## Flagged, not changing now

- Environment-narrowed rules naming a known *read* gate it in all
  environments (`isGated` ignores environment): an `allow … environment=3`
  + `otherwise deny` setup denies that read elsewhere instead of passing it
  ungated. Semantics decision — owner.
- Fail-open when no rules thing is held is the `rc-approvals` design
  (a gate exists only while held). Confirm the deployment invariant that
  every session reaching a Dockhand MCP thing holds the Homelab rules thing.
- Dashed plugin name reads `dockhand_approvals` in tool names (checker
  warning). Renaming orphans stored names; the plugin registers no kind
  tools, so impact is currently nil. Not changing.
- Whole-text `setRules` fits the §2 one-text exception (like instructions'
  `set({text})`) and matches the model plugin. Not changing.
- The `env=` alias must not be removed (existing texts may rely on it).
- English-only catalog: German would change German-locale text — flagged.
- Manifest still `0.1.0` with a growing `[Unreleased]`; version bump is a
  release decision (confirm `0.1.0` hasn't shipped externally first).

## Done when

`npm run verify` passes with the new tests; README matches the shipped
two-instance deploy.
