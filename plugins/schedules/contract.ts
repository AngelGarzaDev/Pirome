// The schedule job kind (`pirome.schedules.job`): a named prompt that fires into the session it lives in at the
// times its schedule says. A job is a thing so people see it in the session's Settings, roles govern it, and the
// agents manage it with this kind's tools. Its definition and run state live in the plugin's store (server.ts),
// keyed by the thing's id — the scheduler reads across every job, so a store it is. Data only: every facet imports it.
import {
	arr,
	bool,
	EpochMs,
	editor,
	type IdOf,
	int,
	lit,
	method,
	obj,
	oneOf,
	opt,
	participant,
	SessionId,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { schedulesPlugin } from "./plugin.ts";

/** A job's one view (`pirome.schedules.job`). */
export const JobView = schedulesPlugin.view("job");

/** What a job does when its due time passed while nobody ran the schedule (the Pi was down, this plugin off). */
export const Missed = oneOf("catch_up_one", "skip");

/** A missed policy (see `Missed`). */
export type Missed = Static<typeof Missed>;

/** One run's outcome in a job's history. */
export const JobRun = obj({
	at: EpochMs,
	due: EpochMs,
	ok: bool(),
	error: str(),
});

/** One run (see `JobRun`). */
export type JobRun = Static<typeof JobRun>;

/** A job's standing: the next run set, fired its once, run out (its cap or its end), or its last delivery refused. */
export const JobStatus = oneOf("scheduled", "done", "maxed", "expired", "error");

/** A job status (see `JobStatus`). */
export type JobStatus = Static<typeof JobStatus>;

/**
 * When a job fires, as stored (resolved: a cron's timezone is named, an interval's phase anchored).
 * `once`: at `at`; `every`: every `everyMs` from `anchorAt`; `cron`: a cron expression in `tz` (5 fields, or 6
 * with seconds first — the cron library's own reading).
 */
export const ScheduleSpec = union([
	obj({ kind: lit("once"), at: EpochMs }),
	obj({ kind: lit("every"), everyMs: int({ min: 1_000, max: 31_536_000_000 }), anchorAt: EpochMs }),
	obj({ kind: lit("cron"), expr: str({ min: 1, max: 200 }), tz: str({ min: 1, max: 100 }) }),
]);

/** A stored schedule (see `ScheduleSpec`). */
export type ScheduleSpec = Static<typeof ScheduleSpec>;

/** A schedule as made or set: a cron's timezone may be left out (the Pi's own then). */
export const ScheduleInput = union([
	obj({ kind: lit("once"), at: EpochMs }),
	obj({ kind: lit("every"), everyMs: int({ min: 1_000, max: 31_536_000_000 }) }),
	obj({ kind: lit("cron"), expr: str({ min: 1, max: 200 }), tz: opt(str({ min: 1, max: 100 })) }),
]);

/** What a job is made with or reconfigured to (see `ScheduleInput`). */
export type ScheduleInput = Static<typeof ScheduleInput>;

/** A job's whole state, as read: its definition, the session it fires in, and where its runs stand. */
export const JobState = obj({
	prompt: str(),
	schedule: ScheduleSpec,
	session: SessionId,
	enabled: bool(),
	missed: Missed,
	maxRuns: opt(int({ min: 1 })),
	expiresAt: opt(EpochMs),
	nextRunAt: opt(EpochMs),
	lastRunAt: opt(EpochMs),
	runCount: int({ min: 0 }),
	status: JobStatus,
	lastError: str(),
});

/** A job's state (see `JobState`). */
export type JobState = Static<typeof JobState>;

/** What a job is made with: prompt and schedule, and the bounds on its runs. */
export const JobInput = obj({
	prompt: str({ min: 1, max: 100_000 }),
	schedule: ScheduleInput,
	missed: opt(Missed),
	maxRuns: opt(int({ min: 1, max: 100_000 })),
	expiresAt: opt(EpochMs),
});

/** A job's make input (see `JobInput`). */
export type JobInput = Static<typeof JobInput>;

/** What `configure` may change: the fields given replace theirs, the others kept. */
export const JobConfigure = obj({
	prompt: opt(str({ min: 1, max: 100_000 })),
	schedule: opt(ScheduleInput),
	missed: opt(Missed),
	maxRuns: opt(int({ min: 1, max: 100_000 })),
	expiresAt: opt(EpochMs),
});

/** A job kind: people and agents make jobs in a session; Read sees a job and its history, Edit shapes it, Run fires it now. */
export const JobKind = schedulesPlugin.thing("job", {
	version: 1,
	make: { atLeast: editor },
	input: JobInput,
	state: { job: JobState },
	methods: {
		/** Replaces the fields given; the next run is recomputed from now. Answers the job. */
		configure: method(JobConfigure, JobState),
		/** Enables or pauses the job; enabling recomputes the next run from now. Answers the job. */
		setEnabled: method(obj({ enabled: bool() }), JobState),
		/** Delivers the prompt now, as a due run would; counts as a run. Answers the job. */
		runNow: method(obj({}), JobState),
		/** The newest runs first, at most `limit` (default 10). */
		history: method(obj({ limit: opt(int({ min: 1, max: 50 })) }), arr(JobRun)),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["job", "history"], atLeast: viewer },
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "configure", "setEnabled"],
			atLeast: editor,
		},
		run: { label: messages.message("tickRun"), gives: ["read", "runNow"], atLeast: participant },
	},
});

/** A job thing's id. */
export type JobId = IdOf<typeof JobKind>;
export const JobId = str<JobId>();
