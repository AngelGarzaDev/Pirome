# Audit plan: github (`pirome.github`)

Baseline: Pi Roam 1.11.0 (pinned). `npm run verify` green on `origin/main`.
The secrets architecture (vault-only tokens, pairing fail-closed, token
never reaching agents/workers/bash) is sound and stays. Fixes below are
behavior-preserving on success paths; breaking items are under "Flagged".

## Findings and fixes

1. **Push gate: the settled-approval check runs before the
   changed-proposal check** (HIGH). `worker.ts` returns pass on a settled
   approval before comparing the proposal key, inverting `rc-approvals`:
   arguments rewritten to a different unexpired proposal after approval
   would execute under the old yes. Fix: fetch the summary + compute the key
   first, block if changed, then the settled check. Normal approve path
   unchanged.
2. **Vault/row atomicity in `adopt`/`forget`** (MED). The previous secret is
   removed before the row commit; `forget` swallows a vault-remove failure
   and leaves a dead credential row; orphaned secrets are never reconciled.
   Fix (providers order): capture the displaced token in the transaction,
   remove it after commit, remove the candidate on refusal; `forget` uses
   `keepOnly({thing})` + row delete; a serve-open `keepOnly` sweep per row.
   Success paths identical.
3. **Pairing not re-checked at `push` time** (MED). Unpairing between
   propose and push doesn't stop an approved push. Fix: look up the summary
   and `paired(summary.repo)` in the factory `push` before delegating
   (fail-closed edge only).
4. **`proposalSummary` returns `id: ""`** (MED), violating its own schema
   (`str({min:1})`) and weakening the gate key. Fix: stamp the id when the
   proposal is kept. Callers already get the id from `proposePush`.
5. **Silent truncation of the approval's file list** (MED). Files slice at
   300 with no overflow marker (commits have one), against the README's
   "exact commits and files" claim. Fix: append a "…and N more" `FileLine`
   mirroring commits (existing shape, no schema change). Also document the
   `listIssues` 30-cap in the method's doc comment.
6. **Refusals bypass the `invalid` + message-key format** (MED). Plain
   `Refusal` errors reach kind-method callers with no code/key; `server.ts`
   `invalid`s carry no `message`. Fix: keep plain `Refusal` inside the
   sign-in flow only (the mcp pattern it came from); kind surfaces throw
   `invalid("args", "github: <same text>", { message })` — en+de keys, text
   identical apart from the mandated `github: ` prefix. Wire the currently
   dead `badBranch` key.
7. **Person-read texts outside the catalog; dead keys** (LOW). `Approve
   push`/`Deny` are hard-coded; `waiting:` duplicates the unused
   `pushWaiting` key. Fix: `approvePush`/`deny` keys (en+de, same English),
   `waiting: messages.message("pushWaiting")`, delete dead `testing`.
8. **Node `Buffer` in page-imported `own.ts`** (LOW). `web.tsx` imports
   `GITHUB_FLOW` from `own.ts`, whose `tokenGitConfig`/`redact` use `Buffer`.
   Fix: move those two to `own.server.ts` (or `github-api.ts`); `own.ts`
   keeps pure rules + `GITHUB_FLOW`. Tests move with the functions.
9. **Brand casts instead of the typed schema** (LOW). Worker tools cast
   `str` arguments to `CredentialId` eight times; hooks cast `thing as
   CredentialId`. Fix: `parameters: obj({ credential: CredentialId, … })`;
   typed `thing` in hooks; `callerOf(by)`-style person narrowing.
10. **Read tools missing `replay: "safe"`** (LOW). Add to `read-repo` and
    `list-issues` only (writes keep the default; `propose-push` has a server
    side effect).
11. **Proposal tmp dirs leak across reload/restart** (LOW). The sweep only
    sees the current generation's map. Fix: age-based stale-prefix sweep at
    store serve-open (dirs older than the proposal window are expired under
    any generation).
12. **Worker bundle read: size checked after reading; `..foo` false
    positive** (LOW). Fix: stat-and-refuse before reading; segment-aware
    containment. (Reading through a remote execution env instead is a
    bigger change — flagged.)
13. **GitHub `fetch` ignores the call's abort signal** (LOW). Fix: thread
    `ctx.abortSignal` through `withToken` into `githubJson`/`verifyToken`
    as an optional signal.
14. **One `useAction` for three independent controls** (LOW). Fix: one per
    control (save repos / test token / sign-in again).
15. **Hands-free big-button literals duplicated** (LOW). Import the mode
    key/event from hands-free's `contract.ts` (lands with the hands-free
    PR's export; strings unchanged).
16. **Comment hygiene** (LOW): provenance/history out of code headers
    (README/CHANGELOG keep it); the "zeroed after" comment corrected (the
    vault zeroes its bytes; the decoded string is per-call only).
17. **README**: agent tools are the kebab-case verbs (`read-repo`,
    `list-issues`, `propose-push`, …), not camelCase method names; document
    the hands-free approval-form sizing.

## Tests

- Worker gate: approve passes; deny/decline block; changed proposal after
  approval blocks (finding 1); oversized summary blocks; closed receipt
  blocks. (`testHarness` or direct hook invocation per the rc patterns.)
- Server: orphan-secret reconciliation after reload; `forget` leaves the
  secret unreadable; propose → unpair → push refuses; `proposalSummary`
  carries the id; refusal code+key assertions; tick-alone refusals
  (Viewer/Participant/agent/outsider) per `testing.md` rule 4.
- `push.test`: >300 files marker, FF/non-FF scoping already pinned stays.
- `github-api.test`: fake-fetch redaction + login extraction + signal.
- `messages.test`: catalog renders in en+de (local check; `checkCatalog`
  is built-in-only in 1.11.0).
- Page test: approval form buttons come from the catalog; three controls
  don't busy each other.
- Test ids via `ids.*` instead of bare-literal casts.

## Flagged, not changing now

- Dead duplicate `login` column in the `Credentials` table: removing it is
  a stored-schema change (table v2 + migration + old-store test). Flagged
  for the next schema version; credentials are only *read* from the
  `Login` thingValue, so the column is write-only dead weight meanwhile.
- `PushProposal.id` bare field name (names.md: never a bare `id`): renaming
  breaks the contract answer shape. Keep.
- `configure`/`signIn`/`use` ticks do not give `read`: matches the providers
  model (`CONFIG_TICKS`); changing `gives` is a kind version bump. Flagged.
- `angel.github` → `pirome.github` rename (already in `[Unreleased]`)
  orphans old-name data by design. Settled.
- `adopt` stores the token even when post-save verification fails
  (providers verify inside `prepare`): moving verification changes failure
  behavior. Owner decision; flagged with the plaintext-lifetime note.
- Server-side `push` method has no approval check (approval lives in the
  worker gate, the rc-approvals threat boundary). Flagged; revisit only if
  the threat model changes.
- Worker bundle reading assumes a worker-local filesystem (remote/Windows
  locations refuse obscurely). Reading through the execution env is the
  proper fix — flagged as its own change.
- `policy.restrict` is make-only (`{}`), not `runs`-based: the destination
  is the constant `github.com`, so admin allow/deny by URL would be
  constant. Owner question, not changed.
- Peer pin: widened to `^1.11.0` repo-wide with the pulse PR (dev pin
  unchanged); noted here for the record.

## Done when

`npm run verify` passes with the new tests; the gate checks the proposal key
before the settled pass in both code and test.
