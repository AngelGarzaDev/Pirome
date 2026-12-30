# Audit plan: schedules (`pirome.schedules`)

Baseline: Pi Roam 1.11.0 (pinned). `npm run verify` green on `origin/main`.
All fixes below are behavior-preserving on the success path; anything whose
fix would change behavior, stored schema or names is under "Flagged".

## Findings and fixes

1. **One transient throw permanently kills the scheduler loop, silently**
   (HIGH). The `onLive` check body in `scheduler.ts` has no try/catch; a throw
   (e.g. a job deleted while its seconds-long delivery is in flight →
   `store.ts` plain `Error`s) ends the `CheckSchedule` loop forever, with no
   report. Fix: wrap the pass; on error (unless aborted) `reportError(
   "schedules: the schedule check failed", …)` and reschedule at
   `now + RETRY_MS` (60 s). The two plain `Error`s become `invalid("args",
   "schedules: …", { message })`.
2. **`clear()` deletes at most 100 run rows** (MED). One `tx.page(…, 100)`;
   the rest are orphaned forever. Fix: one `tx.deleteWhere` by the job (the
   built-ins' bulk-delete primitive; a page-read loop cannot see its own
   deletes inside the transaction).
3. **`nextRunAt`/`status` derived from a pre-transaction read** (MED).
   Parallel `configure` + `setEnabled` can commit a `nextRunAt` computed
   from the old schedule (`plugins.md` §2 "changes what it names"). Fix:
   derive inside the store transaction from the stored row.
4. **Times are plain `int()` with casts at every read; raw `0` sentinels**
   (LOW). Fix: `EpochMs` columns/params and `NO_TIME` where a time is meant,
   `epochOf(...)` in the worker; drop the casts. Brand-only — nothing stored
   changes (`data.md`).
5. **`ServerRuntime` registry value cached at factory time** (LOW).
   `plugins.md` §7: read `.value` at its use. Fix: keep the registry handle,
   read `.value.host` per delivery.
6. **Refusals carry no catalog `message:`** (LOW). Add keys (`noRow`,
   `badEndTime`, `badOnce`, `badTimezone`, `badCron`, `neverFires`) with the
   same English text; pass `{ message }`.
7. **Sub-minute intervals render as `0m`/`1m`** (LOW). `durationText` gains a
   seconds branch.
8. **Paused job's view still announces a next run** (LOW). Page-only: a
   disabled job renders no next-run line.
9. **Manifest: no `requires`, no `icon`** (LOW). Add
   `"requires": ["pi.harness", "pi.sessions"]` (the `agent-to-agent`
   precedent for `thingTools` + `SessionControl` use; shapes switch prompts
   only) and `"icon": "calendar_month"`.
10. **Inline store queries don't name their index** (LOW). Comments naming
    the index per query (plan-test helpers are built-in-only in 1.11.0).
11. **Worker `expiresAt` is raw epoch-ms; bad time throws a plain `Error`**
    (LOW). Accept ISO strings as well as numbers (numbers keep working);
    throw `invalid` with fix-it words.
12. **Worker kind declaration has no `instructions`** (LOW). Move the shared
    schedule/time-translation guidance into `instructions`.
13. **README inaccuracies** (LOW): a manual Run now past a bound *does*
    deliver once then retire; Develop commands run from the repository root.
    And the "(people in the session's Settings…)" make claim — people ask the
    session's agent (no make form exists; flagged below).

## Tests

- Scheduler: a check that throws once is reported once and the loop retries;
  a later due job still fires.
- Store: `clear()` empties >100 run rows; `due`/`earliest` behavior.
- Server: parallel `configure` + `setEnabled` keeps `nextRunAt` matching the
  new schedule; refusal code+key assertions.
- Harness tier: `testHarness` case making/reading/configuring/pausing a job
  and delivering a run-now prompt to the session; ISO `expiresAt`.
- Reload: `kindServer` reload-while-held keeps state and reschedules.
- `messages.test.ts`: every key renders (local parity check — `checkCatalog`
  is not exported by 1.11.0's `/v1/testing`).
- Page: sub-minute duration line; paused job shows no next run.

## Flagged, not changing now

- English stored in state: `lastError`/`JobRun.error` are stored English
  strings rendered raw. Proper fix (store a coded refusal, render via
  catalog) changes stored shape and existing history text — needs a data
  version + migration. Flagged.
- Session-ness asserted by cast, target frozen at making (a job at Pi/a
  project makes fine and stands down at first delivery; a moved job keeps
  firing into its making session). Refusing/resolving differently changes
  make/delivery behavior — owner decision.
- Two stored-schema items needing migrations: the unused `by_session`
  index; bounds inside the stored `ScheduleSpec` schema. Excluded now.
- People-facing make/configure UI does not exist (feature, not a fix).
- Manual-run semantics (a one-shot run now still fires at its time; past-bound
  manual runs deliver once) and unbounded run history are design decisions —
  left as-is, README corrected only.
- English-only catalog: German flagged (would change German-locale text).
- `angel.schedules` → `pirome.schedules` rename already settled; not revisited.

## Done when

`npm run verify` passes with the new schedules tests; a transient scheduler
failure no longer stops future jobs.
