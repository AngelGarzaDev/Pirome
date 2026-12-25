// The job kind on the server: its store, its scheduler kept live from the start, and what a job is for one
// caller (the things layer admits; nothing here checks a caller). A job fires in the session it lives in: the
// workspace it was made in is its target, read at making — never a field of the job. Every change wakes the
// scheduler to recompute its due time.
import {
	type Ctx,
	contribute,
	defineFacet,
	type EpochMs,
	epochNow,
	invalid,
	type PiRoamPrincipal,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { JobKind, type JobState } from "./contract.ts";
import { type JobRow, Scheduler, SchedulesStore } from "./own.server.ts";
import { schedulesPlugin } from "./plugin.ts";
import { nextAfter, resolveSchedule } from "./schedule.ts";
import { serveScheduler } from "./scheduler.ts";
import { serveStore } from "./store.ts";

/** Wakes the scheduler after a change, in `ctx`. */
async function wake(ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	try {
		await (await ctx.get(Scheduler, {})).wake({}, ctx);
	} catch {
		// The scheduler starts with the plugin; a wake lost here is taken at its next look.
	}
}

/** A row as its state reads: the stored zeroes left out. */
function toState(row: JobRow): JobState {
	return {
		prompt: row.prompt,
		schedule: row.schedule,
		session: row.session,
		enabled: row.enabled,
		missed: row.missed,
		...(row.maxRuns > 0 ? { maxRuns: row.maxRuns } : {}),
		...(row.expiresAt > 0 ? { expiresAt: row.expiresAt as JobState["expiresAt"] } : {}),
		...(row.nextRunAt > 0 ? { nextRunAt: row.nextRunAt as EpochMs } : {}),
		...(row.lastRunAt > 0 ? { lastRunAt: row.lastRunAt as EpochMs } : {}),
		runCount: row.runCount,
		status: row.status,
		lastError: row.lastError,
	};
}

/** A job with no row (made before its store row, or removed meanwhile): nothing scheduled, says so. */
function noRow(session: SessionId): JobState {
	return {
		prompt: "",
		schedule: { kind: "every", everyMs: 3_600_000, anchorAt: 0 as EpochMs },
		session,
		enabled: false,
		missed: "catch_up_one",
		runCount: 0,
		status: "error",
		lastError: "schedules: this job has no stored row",
	};
}

export default defineFacet((host) => {
	serveStore(host);
	serveScheduler(host);
	// The scheduler's routine runs from the start, not once something asks for it: holding it keeps it live.
	contribute(host, schedulesPlugin.id("scheduler-run"), (self) => {
		self.get(Scheduler, {});
	});
	thingServer(host, JobKind, {
		implement: ({ thing, workspace, self }) => {
			const store = self.get(SchedulesStore, {});
			const scheduler = self.get(Scheduler, {});
			const read = () => self.liveQuery(store.rows.one, { job: thing }, { first: 1 });
			let rowQuery: ReturnType<typeof read> | undefined;
			const theRow = () => {
				rowQuery ??= read();
				return rowQuery;
			};
			const session = workspace as SessionId;
			return {
				job: () =>
					self.derive([theRow()], ([{ rows }]) => (rows[0] === undefined ? noRow(session) : toState(rows[0]))),
				configure: async (fields, ctx) => {
					const now = epochNow();
					if (fields.expiresAt !== undefined && fields.expiresAt <= now) {
						throw invalid("args", "schedules: the end time must be in the future");
					}
					const current = await store.one({ job: thing }, ctx);
					if (current === null) throw invalid("args", "schedules: this job has no stored row");
					const spec = fields.schedule === undefined ? undefined : resolveSchedule(fields.schedule, now);
					const next = spec === undefined ? undefined : (nextAfter(spec, now) ?? 0);
					const row = await store.configure(
						{
							job: thing,
							fields: {
								...(fields.prompt === undefined ? {} : { prompt: fields.prompt }),
								...(spec === undefined
									? {}
									: {
											schedule: spec,
											nextRunAt: next,
											...(current.enabled ? { status: "scheduled" as const } : {}),
										}),
								...(fields.missed === undefined ? {} : { missed: fields.missed }),
								...(fields.maxRuns === undefined ? {} : { maxRuns: fields.maxRuns }),
								...(fields.expiresAt === undefined ? {} : { expiresAt: fields.expiresAt }),
							},
						},
						ctx,
					);
					await wake(ctx);
					return toState(row);
				},
				setEnabled: async ({ enabled }, ctx) => {
					const now = epochNow();
					const current = await store.one({ job: thing }, ctx);
					if (current === null) throw invalid("args", "schedules: this job has no stored row");
					const nextRunAt = enabled ? nextFor(current, now) : 0;
					const row = await store.configure(
						{
							job: thing,
							fields: enabled
								? {
										enabled: true,
										status: nextRunAt > 0 ? ("scheduled" as const) : ("done" as const),
										nextRunAt,
									}
								: { enabled: false },
						},
						ctx,
					);
					await wake(ctx);
					return toState(row);
				},
				runNow: async (_args, ctx) => {
					const row = await scheduler.fireNow({ job: thing }, ctx);
					await wake(ctx);
					return toState(row);
				},
				history: ({ limit }, ctx) => store.runs({ job: thing, limit: limit ?? 10 }, ctx),
			};
		},
		/** A new job's row, written before the commit that makes it (its target is this workspace); a throw makes nothing. */
		making: async ({ thing, workspace, input }, ctx) => {
			const now = epochNow();
			const spec = resolveSchedule(input.schedule, now);
			const expiresAt = input.expiresAt ?? 0;
			if (expiresAt > 0 && expiresAt <= now) throw invalid("args", "schedules: the end time must be in the future");
			await (await ctx.get(SchedulesStore, {})).create(
				{
					job: thing,
					session: workspace as SessionId,
					prompt: input.prompt,
					schedule: spec,
					missed: input.missed ?? "catch_up_one",
					maxRuns: input.maxRuns ?? 0,
					expiresAt,
					enabled: true,
					nextRunAt: nextAfter(spec, now) ?? 0,
					status: "scheduled",
				},
				ctx,
			);
			await wake(ctx);
		},
		/** Its row and runs go with it. Safe to repeat. */
		deleted: async (thing, ctx) => {
			await (await ctx.get(SchedulesStore, {})).clear({ job: thing }, ctx);
			await wake(ctx);
		},
	});
});

/** The next run an enabling recomputes from `row`'s schedule at `now` (0: none — a spent one-shot stays spent). */
function nextFor(row: JobRow | null, now: number): number {
	if (row === null) return 0;
	if (row.schedule.kind === "once") return row.schedule.at > now ? row.schedule.at : 0;
	return nextAfter(row.schedule, now) ?? 0;
}
