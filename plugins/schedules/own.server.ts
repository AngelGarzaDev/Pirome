// The schedules store's and scheduler's contracts, for this plugin's server code only. The store is one row per
// job (its definition and where its runs stand) and one per run, keyed by the job thing's id (its name, links
// and roles are the things layer's). `NO_TIME` in a time column means none. The scheduler is the one
// live routine that fires due jobs; the kind's methods wake it after every change.

import {
	arr,
	bool,
	EpochMs,
	int,
	method,
	nul,
	obj,
	opt,
	queries,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { JobId, JobRun, JobStatus, Missed, ScheduleSpec } from "./contract.ts";
import { schedulesPlugin } from "./plugin.ts";

/** A job's row whole, as stored (`NO_TIME` times mean none: the kind's state leaves them out; see server.ts). */
export const JobRow = obj({
	job: JobId,
	session: SessionId,
	prompt: str(),
	schedule: ScheduleSpec,
	missed: Missed,
	maxRuns: int(),
	expiresAt: EpochMs,
	enabled: bool(),
	nextRunAt: EpochMs,
	lastRunAt: EpochMs,
	runCount: int(),
	status: JobStatus,
	lastError: str(),
});

/** A job row (see `JobRow`). */
export type JobRow = Static<typeof JobRow>;

/**
 * The fields a write replaces on a job's row. `now` is the call's moment: the store recomputes the next run
 * and standing from the row as stored inside the same transaction, so a parallel configure and setEnabled
 * cannot commit a next run derived from a stale read.
 */
const JobFields = obj({
	now: EpochMs,
	prompt: opt(str()),
	schedule: opt(ScheduleSpec),
	missed: opt(Missed),
	maxRuns: opt(int()),
	expiresAt: opt(EpochMs),
	enabled: opt(bool()),
});

/** The store's members: one job read live, the scheduler's scans, and every write in one commit each. */
export const SchedulesStore = schedulesPlugin.local("store", {
	version: 2,
	params: {},
	members: {
		/** Every job row, live: `one` a job's row, none while it has none. */
		rows: queries(JobRow, { one: obj({ job: JobId }) }),
		/** A job's row now; `null`: it has none. */
		one: method(obj({ job: JobId }), union([JobRow, nul()])),
		/** The earliest enabled job with a next run; `null`: none. */
		earliest: method(obj({}), union([obj({ job: JobId, nextRunAt: EpochMs }), nul()])),
		/** Enabled jobs due at `now`, earliest first (at most 50). */
		due: method(obj({ now: EpochMs }), arr(JobRow)),
		/** Writes a new job's row whole. */
		create: method(
			obj({
				job: JobId,
				session: SessionId,
				prompt: str(),
				schedule: ScheduleSpec,
				missed: Missed,
				maxRuns: int(),
				expiresAt: EpochMs,
				enabled: bool(),
				nextRunAt: EpochMs,
				status: JobStatus,
			}),
			JobRow,
		),
		/** Replaces the fields given on a job's row; answers it whole. */
		configure: method(obj({ job: JobId, fields: JobFields }), JobRow),
		/**
		 * Records a delivery attempt: the run's row, and the job's last run, count, error and standing after it.
		 * `runCount` is the count after this attempt.
		 */
		fired: method(
			obj({
				job: JobId,
				at: EpochMs,
				due: EpochMs,
				ok: bool(),
				error: str(),
				nextRunAt: EpochMs,
				status: JobStatus,
				enabled: bool(),
				runCount: int(),
			}),
			JobRow,
		),
		/** A job's newest runs first, at most `limit`. */
		runs: method(obj({ job: JobId, limit: int() }), arr(JobRun)),
		/** Removes a job's row and its runs. Safe to repeat. */
		clear: method(obj({ job: JobId })),
	},
});

/** The scheduler: woken after a change, and asked to fire one job now (the kind's `runNow`). */
export const Scheduler = schedulesPlugin.local("scheduler", {
	version: 1,
	params: {},
	members: {
		/** Wakes the schedule to recompute its due time. */
		wake: method(obj({})),
		/** Fires `job` now, as a due run would; answers its row after. */
		fireNow: method(obj({ job: JobId }), JobRow),
	},
});
