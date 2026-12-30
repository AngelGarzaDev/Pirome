# Audit plan: hands-free (`pirome.hands-free`)

Baseline: Pi Roam 1.11.0 (pinned). `npm run verify` green on `origin/main`.
All fixes below keep English text and behavior identical on the success
path; anything needing a contract/schema/semantics change is under
"Flagged".

## Findings and fixes

1. **Page speech fetches are never aborted** (MED). One hung transcription
   blocks the segment queue and suppresses all later dictation audio
   (`readAloudCount` only falls in `finally`; `cancelledRef` doesn't reach
   the network). Fix: one `AbortController` per component, aborted in
   teardown/`stop()`, `signal` passed to both fetches.
2. **Filter effect leaks** (MED): the queued `requestAnimationFrame` is not
   cancelled (a stale frame re-hides rows after cleanup); the
   `MutationObserver` runs even while the filter is off, scanning all rows
   on every mutation; one pane's cleanup un-filters another pane on the same
   conversation. Fix: cancel the frame; when off, apply once and don't
   observe; refcount mounted instances per conversation and restore rows
   only at zero.
3. **Person-read text is hard-coded English almost everywhere** (MED).
   `messages.ts` carries only `kindTitle`/`tickManage`. Fix: move page
   strings into the catalog with byte-identical English, hold keys/args in
   state where needed, render via `t(...)`. `speechErrorText` becomes a
   status→key mapping with the upstream excerpt as an argument. (No German
   catalog added — flagged.)
4. **`setSettings` refusals are plain `Error`s** (MED). Fix: wrap at the
   store boundary in `invalid("args", "hands-free: …", { message:
   messages.message("settingsInvalid") })`; `cleanSettings` stays pure. The
   form pre-validates with the same function, so form UX is unchanged.
5. **Routes use hand-rolled `ctx`/`request` shapes and ignore abort** (MED).
   Fix: type handlers `(request: HttpRequest, ctx: Ctx<PiRoamPrincipal>)`;
   combine `ctx.abortSignal` with the 60 s timeout; bound upstream reads
   (content-length pre-check, then capped read) with the same 502 texts.
6. **Hand-rolled controls; toggles under the 24 px touch minimum** (MED).
   Fix: settings part on `RowList`/`InputRow`/Elanor `Button`/`ErrorLine`
   (labels preserved); composer pills get token padding with `min-height`
   ≥ 24 px. (If a pill cannot take the Elanor button shape in the composer
   footer, the token/min-height route is the fallback — decided in code.)
7. **Cross-plugin coupling by duplicated literals** (MED). The mode storage
   key/event strings are duplicated in `plugins/github/web.tsx`. Fix: export
   the constants from hands-free's `contract.ts`; GitHub imports them
   (values unchanged — they are persisted `localStorage` data); pin equality
   with a test. README: the large approve/deny buttons are the GitHub
   plugin's push-approval form reacting to hands-free mode.
8. **Latest-callback refs written during render; hook in try/catch** (LOW).
   Fix: assign refs in a layout effect; call `Composer.useActions()`
   unconditionally in the inner component (tests wrap in `Composer.Root`).
9. **`speech-client.ts` mixes five concepts and ships server-only helpers to
   the page; settings type hand-duplicated three times** (LOW). Fix: split
   into shared (`own.ts`-style settings/text), server-only (`own.server.ts`:
   secret refs + request builders) and `vad.ts` (detector + mic ladder);
   derive `SpeechSettingsValue` from the contract schema; shared
   `settingsOf(speech)` for transcribe/speak. Pure refactor.
10. **Stale error alert never cleared on success; settings inputs ignore
    `readOnly`** (LOW). Fix: clear the error on successful insert; disable
    inputs under `readOnly`.
11. **Manifest has no `icon`** (LOW). Add `"icon": "forum"` (the kind already
    draws `ForumIcon`).
12. **README gaps** (LOW): the request-card filter exception; manual Stop's
    segment is insert-only, never auto-sent; the setup error surfaces after
    an attempt; second-pane "already listening"; persistence wording.
13. **History comments and casts without why** (LOW): present-tense rationale,
    why-comments on casts and `checkpointWhen`.

Also lands here (texts are byte-identical, Biome's three `useTemplate`
infos in `speech-client.ts` are fixed by the split): the three template-
literal infos disappear.

## Tests

- Catalog parity/render test (`test/messages.test.ts`; `checkCatalog` is not
  exported by 1.11.0).
- `kindServer` case: owner `setSettings` persists across `reload()`;
  non-Admin and agent callers refused (`manage` tick).
- Page: fetch aborted on unmount/stop (fake fetch captures `signal`);
  filter observer disconnected at unmount (later mutations do not re-hide;
  the frame cancel itself is not interceptable in the stand-in window
  realm); two panes on one conversation — closing one keeps rows hidden;
  fail-then-succeed segment clears the alert; settings part renders
  validation errors and saves through the setter.
- Constants pinning test (storage key/event equal the literals GitHub uses).
- Existing suites stay green (labels/query strings unchanged).

## Flagged, not changing now

- Browser state in `localStorage`/`sessionStorage` + `CustomEvent` instead
  of page slots (`page.md` prescribes slots). Migration changes per-person/
  per-tab semantics and forgets remembered modes — owner decision. The
  storage key strings are persisted data and do not change.
- Speech routes don't hold the Speech thing "as the person" (needs a
  viewer-level tick + contract version bump; changes who may dictate) and
  disclose the configured service host in errors to any signed-in person
  (CHANGELOG-documented design). Flagged together.
- Whole-value `setSettings` setter: the single settings form owns the whole
  value (the §2 exception in spirit). Per-field `configure` is a contract
  change — flagged.
- Module-level coordination state and the unbounded `READ_ALOUD` set: no
  page-root host exists for a provider; eviction changes never-twice
  semantics. Mitigations that are behavior-preserving (aborts, filter
  cleanup) are in; the rest is flagged. No `hotSwapProbe` lane exists in
  this repo's scripts — browser-tier probe flagged as a repo gap.
- Filter depends on transcript-internal DOM markers not in
  `transcript/contract.web.ts`: needs an upstream hook; flagged (a stand-in
  integration case is in Tests only insofar as current tests allow).
- Sign-in token fallback to the origin `localStorage` copy: pinned by a test
  and was the fix for route 401s; removing risks regression. Flagged.
- German catalog absent; split-pane and fresh-tab asymmetries are owner
  questions, listed in the audit, not changed here.

## Done when

`npm run verify` passes; `speech-client.ts` no longer exists as one file;
no Biome infos remain in this plugin.
