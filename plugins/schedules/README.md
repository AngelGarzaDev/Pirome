# Schedules

Scheduled prompts for a session: one-shot, interval and cron jobs that deliver a prompt to the session's agent
at the due time, even when nobody has the session open.

A **job** (`pirome.schedules.job`) is a thing living in the session it fires in: make one there (its Editor may —
ask the session's agent, which makes it with this kind's tools), and its prompt is delivered to that
session's main agent at each due time as an input by this plugin (`<sender kind="plugin" plugin="pirome.schedules">`),
queued behind work under way. Read sees the job and its run history, Edit shapes and pauses it, Run fires it now.

```text
"check the build every 15 minutes, and tell me only if it fails"  →  a job, every 900000ms
"remind me at 9am tomorrow to review the PR"                      →  a job, once at that time
"give me a daily summary at midnight"                             →  a job, cron "0 0 * * *"
```

Ask the session's agent in plain words; it manages jobs with its `pirome__schedules__job` tools (`make`, `read`,
`configure`, `set-enabled`, `run-now`, `history`). A job's prompt runs unattended under the session's own roles:
write it self-contained, and review a job before enabling it, as you would any trusted automation. There is no
make/configure form for people yet: the agent's tools are the way in.

## How it fires

One scheduler object on the server (kept live from the plugin's start) holds a `CheckSchedule` timer over the
store's earliest due job. At a due time it delivers through the sessions plugin's `SessionControl` — the
session's worker starts if down. Every delivery's request id is by job and due time, so a retry places it once.
The job's definition and run state are one row per job in the plugin's store, keyed by the job thing; its runs
are rows beside it, newest first in `history`.

When the due time passed while the schedule was not running, a job's `missed` policy decides: `catch_up_one`
(the default) fires once now and resumes at the next future time; `skip` advances without firing. `maxRuns`
and `expiresAt` bound a job; at either bound it retires without delivering — a manual Run now past a bound
still delivers once, then retires. A delivery the session refuses stands the job down with the error recorded,
rather than retrying it forever. A failed schedule check is reported and retried, never left silently dead.

## Taken, and refused

Inspired by the Pi coding agent's prompt schedulers (`pi.dev/packages`: `pi-schedule-prompt`, `@jl1990/pi-scheduler`,
`pi-schedule`, `agents-cron`) — their ergonomics studied, their architectures not carried over:

- **Taken:** scheduling as an agent tool in natural conversation; one-shot, interval and cron forms; run
  counts, next/last run and history; missed-window policies, run caps and expiries; a per-job model was
  considered and left to subagents (see below).
- **Refused — JSON job files keyed by working directory, session binding, project trust gates:** a job here
  is a thing; its home place is its target, its roles are its permissions, and there is one server-side
  scheduler, so nothing double-fires and nothing needs a session to be open.
- **Refused — in-process timers that only fire while a terminal is open:** the server is always on, and a due
  job starts its session's worker.
- **Refused — shell jobs with wake policies, privilege tiers, notify channels, dashboards:** a shell check
  that should wake the agent only on failure is a prompt that says so, run by the session's agents with their
  tools and roles; quiet polls that never spend a turn belong in a kind of their own, designed against this
  plugin's store rather than bolted on. Isolated runs are subagents: ask the session's main agent to schedule
  a prompt whose execution it delegates, or fire into the main conversation and let it delegate.

## Develop

From the repository root:

```sh
npm install
npm run format
npm run check
npm test
npm run test:page
```

`croner` is the one dependency beyond Pi Roam itself: cron expressions (5-field, or 6 with seconds) and IANA
timezones, computed against the job's stored timezone. It is declared in this plugin's own `package.json`, so a
standalone install resolves it from the plugin's `node_modules` as Pi Roam installs it there; the root install's
postinstall installs it into this folder (`--legacy-peer-deps --omit=dev`, so Pi Roam itself is not duplicated
into it). Loading the plugin from a checkout without that folder install fails its server build, so run
`npm install --ignore-scripts --legacy-peer-deps --omit=dev --prefix plugins/schedules` after any checkout or
sync that lacks it (installing with `--ignore-scripts` at the root skips the postinstall).
