// The schedules store on the server, serving `SchedulesStore` (own.server.ts): one row per job and one per run.
// It checks no caller: the kind's methods and the scheduler decide.
import {
	and,
	bool,
	type EpochMs,
	eq,
	type FacetHost,
	gt,
	int,
	json,
	lte,
	type PiRoamPrincipal,
	query,
	SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
import { JobId, type JobRun, type JobStatus, type Missed, ScheduleSpec } from "./contract.ts";
import { type JobRow, SchedulesStore } from "./own.server.ts";
import { schedulesPlugin } from "./plugin.ts";

/** One row per job, keyed by its thing. Zero times/counts mean none (see own.server.ts). */
const Jobs = schedulesPlugin.table("jobs", {
	version: 1,
	columns: {
		job: JobId,
		session: SessionId,
		prompt: str(),
		schedule: json(ScheduleSpec, { version: 1 }),
		missed: str<Missed>(),
		maxRuns: int(),
		expiresAt: int(),
		enabled: bool(),
		nextRunAt: int(),
		lastRunAt: int(),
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
	columns: { run: str(), job: JobId, at: int(), due: int(), ok: bool(), error: str() },
	key: ["run"],
	indexes: { by_job: ["job", "at"] },
});

/** Serves `SchedulesStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SchedulesStore, (_params, self) => {
		const jobs = self.table(Jobs);
		const runs = self.table(Runs);
		const asRow = (row: JobRow): JobRow => row;
		return {
			rows: self.queries(
				jobs,
				{
					map: (row) => asRow(row),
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
					return row === undefined ? null : asRow(row);
				}, ctx),
			earliest: (_args, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.page(
						jobs,
						query(Jobs)
							.where((row) => and(eq(row.enabled, true), gt(row.nextRunAt, 0)))
							.orderBy((row) => row.nextRunAt, "asc"),
						1,
					);
					const row = found.items[0];
					return row === undefined ? null : { job: row.job, nextRunAt: row.nextRunAt };
				}, ctx),
			due: ({ now }, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.page(
						jobs,
						query(Jobs)
							.where((row) => and(eq(row.enabled, true), gt(row.nextRunAt, 0), lte(row.nextRunAt, now)))
							.orderBy((row) => row.nextRunAt, "asc"),
						50,
					);
					return found.items.map(asRow);
				}, ctx),
			create: (args, ctx) =>
				self.tx(async (tx) => {
					const row = { ...args, lastRunAt: 0, runCount: 0, lastError: "" };
					tx.put(jobs, row);
					return asRow(row);
				}, ctx),
			configure: ({ job, fields }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(jobs, { job });
					if (row === undefined) throw new Error(`schedules: job ${job} has no row`);
					const changes = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
					const next = { ...row, ...changes };
					tx.update(jobs, { job }, changes);
					return asRow(next);
				}, ctx),
			fired: ({ job, at, due, ok, error, nextRunAt, status, enabled, runCount }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(jobs, { job });
					if (row === undefined) throw new Error(`schedules: job ${job} has no row`);
					tx.put(runs, { run: `${job}:${due}:${runCount}`, job, at, due, ok, error });
					const changes = { lastRunAt: at, runCount, lastError: error, nextRunAt, status, enabled };
					const next = { ...row, ...changes };
					tx.update(jobs, { job }, changes);
					return asRow(next);
				}, ctx),
			runs: ({ job, limit }, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.page(
						runs,
						query(Runs)
							.where((row) => eq(row.job, job))
							.orderBy((row) => row.at, "desc"),
						limit,
					);
					return found.items.map(
						({ at, due, ok, error }): JobRun => ({ at: at as EpochMs, due: due as EpochMs, ok, error }),
					);
				}, ctx),
			clear: ({ job }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(jobs, { job });
					for (const run of (
						await tx.page(
							runs,
							query(Runs).where((row) => eq(row.job, job)),
							100,
						)
					).items) {
						tx.delete(runs, { run: run.run });
					}
					return null;
				}, ctx),
		};
	});
}
