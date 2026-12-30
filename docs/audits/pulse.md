# Audit plan: pulse (`pirome.pulse`)

Baseline: Pi Roam 1.11.0 (pinned). `npm run verify` green on `origin/main`
(check + 104 server tests + 21 page tests). All fixes below are
behavior-preserving; anything whose fix would change behavior, names or
stored data is listed under "Flagged, not changing now".

## Findings and fixes

1. **Rail watcher walks the whole tree, not the open levels** (HIGH).
   `plugins/pulse/rail.tsx` `LevelWatch` recurses into every present row via
   `useRowLevel`, folded or not, sessions included — contradicting the README
   ("only come from sessions in the rail's open levels") and `plugins.md` §8.
   Fix: mirror coding's `Below`/`OpenLevel` (`rail-sections.tsx`): a per-row
   wrapper reads `model.state.useOpening(row.workspace)`; inert places use
   `useLevel`; folded places or rows `model.folds(row)` is false for render
   nothing; otherwise a child pinned to the opening at mount picks
   `usePathLevel` vs `useRowLevel`. Sessions are never recursed into (their
   children are things, not sessions).
2. **Hidden cap: `actionablePage({ limit: 50 })`, `next` ignored** (MED).
   `plugins/pulse/web.tsx` reads one page; past 50 actionable requests the
   pulse, toasts and title count silently truncate (`plugins.md` §7 "No
   hidden caps"). Fix: page with `after` until `next` is undefined (live-flag
   guarded between pages), then one `applyBlocked`.
3. **Preference rows swallow save failures** (MED). `prefRow`/`BrowserRow`
   never render `action.error`; the permission promise has no rejection
   path. Fix: render `ErrorLine` under both row shapes; catch the permission
   promise with `reportError("pulse: …")`.
4. **Toast timer resets on every re-render; shrink timeout never cleared**
   (MED). Inline `onLeave` in the map makes `Toast`'s effect re-run per
   render; the shrink `setTimeout` is stored nowhere. Fix: stable
   `useCallback` leave + `id` prop; track shrink timers in a ref, clear on
   unmount, drop the id from `leaving` on dismiss.
5. **Retained alert state grows without bound** (MED). Events filtered out
   by prefs or the newest-3 slice never mount a toast, so never dismiss;
   `notified`/`leaving` only grow; `finishedEvents` keeps sessions absent
   from the level forever. Fix: prune after the notification pass (pure
   helper in `alerts.ts`), drop `notified` ids with their event, prune
   `leaving` on dismiss, and build `finishedEvents`' `next` from current
   rows only.
6. **Header-mark stamp treats any non-coding `<li>` mark as the header**
   (LOW). Stamp iff there is no `<li>` or the `<li>` is the focused
   session's own item/pinned item.
7. **Waiting title: no unmount cleanup; count bypasses the catalog**
   (LOW). Restore the captured title on cleanup; add a `waitingTitle`
   catalog function using `formatNumber` and track the last shown string.
8. **Background failures are silent** (LOW). A failed `actionablePage` reply
   and `Notification` constructor errors are swallowed. Fix: `reportError`
   with `pulse: ` texts.
9. **MutationObserver watches the whole body** (LOW). Filter mutation
   records to the rail/title-mark subtrees before scheduling a pass.
10. **Brand casts without why; tests hand-mint ids** (LOW). Retype
    `alerts.ts` internals to `WorkspaceId` (blocked rows may name a place)
    and drop the casts; add coding's why comment to the summary cast; tests
    use `ids.*` from `/v1/testing`.
11. **`contract.ts` → `own.ts`** (LOW). The four preferences are this
    plugin's own; no outside importer exists. Names come from the maker, so
    stored preference keys are unchanged.
12. **Dead/duplicate message keys** (LOW). Delete `markWaiting`; notifications
    reuse `blockedTitle`/`finishedTitle`; render `event.detail` directly
    instead of the identity `blockedDetail`.
13. **README wording** (LOW): the mark "rings"/"failed stays failure" no
    longer describes the uniform warning grid the CSS draws.
14. **Repo-wide, lands with this PR**: root `package.json` gains the
    checker-requested contract `exports` (contracts only, never `own*.ts`)
    and the peer widens to `^1.11.0` (dev stays pinned); root `README.md`
    table gains the missing `pulse` and `schedules` rows.

## Tests

- Existing suites stay green (English text unchanged).
- `alerts.test.ts`: prune behavior; `finishedEvents` drops absent sessions;
  ids via `ids.session(...)`.
- New page tests: `PulseSessionMark` statuses; a preference row shows its
  refusal; toast timer survives a re-render (fake timers); waiting title
  restored on unmount; a plain-`<li>` header mark is not stamped.
- New `messages.test.ts`: every catalog key renders (the built-in
  `checkCatalog` helper is not exported by 1.11.0's `/v1/testing`, so this
  replicates its check locally).

## Flagged — resolved in the follow-up

All of these were flagged in the first pass and implemented in
`agent/rome-pulse-flagged`, except the two marked settled/upstream:

- Browser notifications (and blocked-event retention) now honor the per-kind
  prefs: `alertShowable` requires the kind's preference, and the notification
  pass skips kinds that are off.
- Toast/notification place text mirrors the Inbox reading: the stored root
  name stripped (`placeAt`, coding's inbox-parts pattern), the root itself
  read as "Global".
- German catalog added (en+de render-tested).
- `PulseSessionMark`'s working branch draws the transcript's comet
  (`WorkingMark`), as the coding composition does.
- BrowserPref semantics: the switch shows the effective state (preference and
  this browser's permission together, `browserNotificationsActive`); a
  preference on without this browser's grant reads off with the reason named
  under the row.
- Blocked count is announced to screen readers (visually hidden `aria-live`
  region in the hold), independent of toasts.
- `useRoute` from `/v1/web/kit`: still upstream (no author-index equivalent
  in 1.11.0); unchanged.
- `angel.pulse` → `pirome.pulse` rename: settled in the first pass; the follow-up migration (below) now
  carries stored prefs across.

## Rename migration (follow-up)

The preferences store never deletes an unregistered key's row, so `angel.pulse.*` values survive the
rename unreadable. The legacy preferences are declared again (plain declaration data, no second maker —
the checker reads the plugin's name from its one `plugin(…)` call), and `LegacyMigration` in web.tsx
copies each into its replacement once per person where the replacement still stands at its default and
the legacy value was chosen (`legacyCopy`), then sets the internal `MigratedPref` flag. A choice made
under the new name (off its default) always stands. The legacy declarations can be removed once every
person has the flag.

## Done when

`npm run verify` passes with pulse's new tests included; `npm run check`
shows no warning for pulse's contract (renamed to `own.ts`) and no exports
warnings repo-wide.
