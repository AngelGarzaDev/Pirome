// The job kind on the server: its store, its scheduler kept live from the start, and what a job is for one
// caller (the things layer admits; nothing here checks a caller). A job fires in the session it lives in: the
// workspace it was made in is its target, read at making — never a field of the job. Every change wakes the
// scheduler to recompute its due time.
import {
	type Ctx,
	contribute,
	defineFacet,
	epochNow,
	invalid,
	NO_TIME,
	type PiRoamPrincipal,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { JobKind, type JobState } from "./contract.ts";
import { messages } from "./messages.ts";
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
		...(row.expiresAt > NO_TIME ? { expiresAt: row.expiresAt } : {}),
		...(row.nextRunAt > NO_TIME ? { nextRunAt: row.nextRunAt } : {}),
		...(row.lastRunAt > NO_TIME ? { lastRunAt: row.lastRunAt } : {}),
		runCount: row.runCount,
		status: row.status,
		lastError: row.lastError,
	};
}

/** A job with no row (made before its store row, or removed meanwhile): nothing scheduled, says so. */
function noRow(session: SessionId): JobState {
	return {
		prompt: "",
		schedule: { kind: "every", everyMs: 3_600_000, anchorAt: NO_TIME },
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
						throw invalid("args", "schedules: the end time must be in the future", {
							message: messages.message("badEndTime"),
						});
					}
					const current = await store.one({ job: thing }, ctx);
					if (current === null) {
						throw invalid("args", "schedules: this job has no stored row", {
							message: messages.message("noRow"),
						});
					}
					const spec = fields.schedule === undefined ? undefined : resolveSchedule(fields.schedule, now);
					// Only the fields given travel to the store, with `now`: it derives the next run and standing
					// from the row as stored in its transaction (a parallel write applies to the committed row).
					const row = await store.configure(
						{
							job: thing,
							fields: {
								now,
								...(fields.prompt === undefined ? {} : { prompt: fields.prompt }),
								...(spec === undefined ? {} : { schedule: spec }),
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
					const row = await store.configure({ job: thing, fields: { now: epochNow(), enabled } }, ctx);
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
			const expiresAt = input.expiresAt ?? NO_TIME;
			if (expiresAt > NO_TIME && expiresAt <= now) {
				throw invalid("args", "schedules: the end time must be in the future", {
					message: messages.message("badEndTime"),
				});
			}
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
					nextRunAt: nextAfter(spec, now) ?? NO_TIME,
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
