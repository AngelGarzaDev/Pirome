// The schedules store on the server, serving `SchedulesStore` (own.server.ts): one row per job and one per run.
// It checks no caller: the kind's methods and the scheduler decide.
import {
	and,
	bool,
	EpochMs,
	eq,
	type FacetHost,
	gt,
	int,
	invalid,
	json,
	lte,
	NO_TIME,
	type PiRoamPrincipal,
	query,
	SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
import {
	JobId,
	type JobRun,
	type JobStatus,
	type Missed,
	ScheduleSpec,
	type ScheduleSpec as Spec,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { type JobRow, SchedulesStore } from "./own.server.ts";
import { schedulesPlugin } from "./plugin.ts";
import { nextAfter } from "./schedule.ts";

/** One row per job, keyed by its thing. `NO_TIME` times (and zero counts) mean none (see own.server.ts). */
const Jobs = schedulesPlugin.table("jobs", {
	version: 1,
	columns: {
		job: JobId,
		session: SessionId,
		prompt: str(),
		schedule: json(ScheduleSpec, { version: 1 }),
		missed: str<Missed>(),
		maxRuns: int(),
		expiresAt: EpochMs,
		enabled: bool(),
		nextRunAt: EpochMs,
		lastRunAt: EpochMs,
		runCount: int(),
		status: str<JobStatus>(),
		lastError: str(),
	},
	key: ["job"],
	indexes: { by_due: ["enabled", "nextRunAt"], by_session: ["session"] },
});

/** One row per delivery attempt, keyed by its run id (`<job>:<due>:<count>`). */
const Runs = schedulesPlugin.table("runs", {
	version: 1,
	columns: { run: str(), job: JobId, at: EpochMs, due: EpochMs, ok: bool(), error: str() },
	key: ["run"],
	indexes: { by_job: ["job", "at"] },
});

/** The next run enabling `spec` at `now` recomputes (`NO_TIME`: none — a spent one-shot stays spent). */
function nextRunFor(spec: Spec, now: EpochMs): EpochMs {
	if (spec.kind === "once") return spec.at > now ? spec.at : NO_TIME;
	const next = nextAfter(spec, now);
	// Cast: `nextAfter` computes epoch milliseconds as a plain number over its pure inputs.
	return next === null ? NO_TIME : (next as EpochMs);
}

/** The refusal for a write naming a job with no row. */
function noRow(job: JobId): never {
	throw invalid("args", `schedules: job ${job} has no row`, { message: messages.message("noRow") });
}

/** Serves `SchedulesStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SchedulesStore, (_params, self) => {
		const jobs = self.table(Jobs);
		const runs = self.table(Runs);
		return {
			rows: self.queries(
				jobs,
				{
					map: (row) => row,
					reads: [
						"session",
						"prompt",
						"schedule",
						"missed",
						"maxRuns",
						"expiresAt",
						"enabled",
						"nextRunAt",
						"lastRunAt",
						"runCount",
						"status",
						"lastError",
					],
				},
				{ one: ({ job }: { job: JobId }) => query(Jobs).where((row) => eq(row.job, job)) },
			),
			one: ({ job }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(jobs, { job });
					return row === undefined ? null : row;
				}, ctx),
			// Index by_due: enabled fixed, nextRunAt ascending — the earliest enabled job with a next run.
			earliest: (_args, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.page(
						jobs,
						query(Jobs)
							.where((row) => and(eq(row.enabled, true), gt(row.nextRunAt, NO_TIME)))
							.orderBy((row) => row.nextRunAt, "asc"),
						1,
					);
					const row = found.items[0];
					return row === undefined ? null : { job: row.job, nextRunAt: row.nextRunAt };
				}, ctx),
			// Index by_due: enabled fixed, nextRunAt ascending — enabled jobs due at `now`, earliest first.
			due: ({ now }, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.page(
						jobs,
						query(Jobs)
							.where((row) => and(eq(row.enabled, true), gt(row.nextRunAt, NO_TIME), lte(row.nextRunAt, now)))
							.orderBy((row) => row.nextRunAt, "asc"),
						50,
					);
					return found.items;
				}, ctx),
			create: (args, ctx) =>
				self.tx(async (tx) => {
					const row = { ...args, lastRunAt: NO_TIME, runCount: 0, lastError: "" };
					tx.put(jobs, row);
					return row;
				}, ctx),
			configure: ({ job, fields }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(jobs, { job });
					if (row === undefined) noRow(job);
					const { now, ...given } = fields;
					const changes: Record<string, unknown> = Object.fromEntries(
						Object.entries(given).filter(([, v]) => v !== undefined),
					);
					// The next run and standing derive here, from the row as stored in this transaction: a parallel
					// configure and setEnabled each apply to the row the other committed, never to a stale read.
					const schedule = (changes.schedule as Spec | undefined) ?? row.schedule;
					if (fields.schedule !== undefined) {
						changes.nextRunAt = nextRunFor(schedule, now);
						if (row.enabled) changes.status = "scheduled";
					}
					if (fields.enabled === true) {
						const nextRunAt = nextRunFor(schedule, now);
						changes.nextRunAt = nextRunAt;
						changes.status = nextRunAt > NO_TIME ? "scheduled" : "done";
					}
					tx.update(jobs, { job }, changes);
					return { ...row, ...changes } as JobRow;
				}, ctx),
			fired: ({ job, at, due, ok, error, nextRunAt, status, enabled, runCount }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(jobs, { job });
					if (row === undefined) noRow(job);
					tx.put(runs, { run: `${job}:${due}:${runCount}`, job, at, due, ok, error });
					const changes = { lastRunAt: at, runCount, lastError: error, nextRunAt, status, enabled };
					tx.update(jobs, { job }, changes);
					return { ...row, ...changes };
				}, ctx),
			// Index by_job: job fixed, at descending — a job's newest runs first.
			runs: ({ job, limit }, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.page(
						runs,
						query(Runs)
							.where((row) => eq(row.job, job))
							.orderBy((row) => row.at, "desc"),
						limit,
					);
					return found.items.map(({ at, due, ok, error }): JobRun => ({ at, due, ok, error }));
				}, ctx),
			clear: ({ job }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(jobs, { job });
					// Every run row, however many: one bulk delete by the job keys them (no hidden cap).
					tx.deleteWhere(runs, (row) => eq(row.job, job));
					return null;
				}, ctx),
		};
	});
}
