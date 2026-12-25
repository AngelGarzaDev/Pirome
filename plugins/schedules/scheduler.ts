// The scheduler: one live routine on the server that fires due jobs, kept alive from the plugin's start
// (server.ts). It reads the store's earliest due job, waits for it (woken by every change), and delivers the
// prompt through the sessions plugin's `SessionControl` as this plugin — the session's worker starts if down,
// so a job fires whether or not anyone has the session open. Each delivery carries a request id by job and due
// time, so a retry places it once. A delivery the session refuses disables the job with the error recorded,
// rather than retrying it forever.
import {
	type Context,
	epochNow,
	type FacetHost,
	type Host,
	invalid,
	type PiRoamPrincipal,
	type Reference,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { CheckSchedule } from "@earendil-works/pi-roam/v1/server/providers";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import type { JobStatus } from "./contract.ts";
import type { JobRow } from "./own.server.ts";
import { Scheduler, SchedulesStore } from "./own.server.ts";
import { schedulesPlugin } from "./plugin.ts";
import { advanceAfterDue, nextAfter } from "./schedule.ts";

/** Serves `Scheduler` on `host`. */
export function serveScheduler(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Scheduler, (_params, self) => {
		const store = self.get(SchedulesStore, {});
		const serverHost = self.registry(ServerRuntime).value.host;
		const timers = new CheckSchedule();
		timers.dueAt(0); // the first look is at once: whatever came due while off is handled by the missed policy
		self.onLive(async (ctx) => {
			await timers.run(async (ctx) => {
				for (;;) {
					const due = await store.due({ now: epochNow() }, ctx);
					if (due.length === 0) break;
					await fire(serverHost, store, due[0]!, ctx, "due");
				}
				const next = await store.earliest({}, ctx);
				timers.dueAt(next === null ? Number.POSITIVE_INFINITY : next.nextRunAt);
			}, ctx);
		});
		return {
			wake: async (_args, _ctx) => {
				timers.dueAt(0);
				return null;
			},
			fireNow: async ({ job }, ctx) => {
				const row = await store.one({ job }, ctx);
				if (row === null) throw invalid("args", `schedules: job ${job} has no row`);
				return fire(serverHost, store, row, ctx, "now");
			},
		};
	});
}

/** A delivery the briefest words for: the job's first line, trimmed, as the sender block's name. */
function senderName(prompt: string): string {
	const line = prompt.split("\n")[0]?.trim() ?? "";
	return (line.length > 60 ? `${line.slice(0, 57)}…` : line) || "schedule";
}

/**
 * One delivery of `row`'s prompt: at its due time ("due", its missed policy and bounds deciding whether it
 * fires at all and what follows) or at once ("now", asked for — it always fires). Records the attempt and the
 * job's standing after it; answers the row after.
 */
type Fired = Pick<Reference<typeof SchedulesStore>, "fired">;

async function fire(
	host: Pick<Host<PiRoamPrincipal>, "root">,
	store: Fired,
	row: JobRow,
	ctx: Context,
	mode: "due" | "now",
): Promise<JobRow> {
	const now = epochNow();
	const storeCtx = ctx;
	// Bounds first: an expired or run-out job retires without a delivery (a manual run still fires, see below).
	if (mode === "due") {
		if (row.expiresAt > 0 && now > row.expiresAt) {
			return retire(store, row, ctx, now, "expired");
		}
		if (row.maxRuns > 0 && row.runCount >= row.maxRuns) {
			return retire(store, row, ctx, now, "maxed");
		}
	}
	const due = mode === "due" ? row.nextRunAt : now;
	const advance = (() => {
		if (mode === "due") return advanceAfterDue(row.schedule, row.nextRunAt, now, row.missed);
		const nextRunAt = nextAfter(row.schedule, now);
		return {
			fire: true,
			nextRunAt,
			status: (nextRunAt === null ? "done" : "scheduled") as JobStatus,
			enabled: nextRunAt !== null,
		};
	})();
	if (!advance.fire) {
		return store.fired(
			{
				job: row.job,
				at: now,
				due,
				ok: false,
				error: "skipped: its due time passed while the schedule was not running",
				nextRunAt: advance.nextRunAt ?? 0,
				status: advance.status,
				enabled: advance.enabled,
				runCount: row.runCount,
			},
			storeCtx,
		);
	}
	let ok = true;
	let error = "";
	try {
		await host.root(
			(root) =>
				root.get(SessionControl, { session: row.session }).then((control) =>
					control.send(
						{
							text: row.prompt,
							author: { kind: "plugin", plugin: schedulesPlugin.name, name: senderName(row.prompt) },
							requestId: `pirome.schedules:${row.job}:${due}:${row.runCount + 1}`,
							whenBusy: "followUp",
						},
						root,
					),
				),
			ctx,
		);
	} catch (cause) {
		ok = false;
		error = shortError(cause);
	}
	const runCount = row.runCount + 1;
	if (!ok) {
		return store.fired(
			{ job: row.job, at: now, due, ok, error, nextRunAt: 0, status: "error", enabled: false, runCount },
			storeCtx,
		);
	}
	// A manual run past a bound retires the job after delivery; a due run's bounds were checked above.
	let { status, enabled } = advance;
	if (row.expiresAt > 0 && now > row.expiresAt) {
		status = "expired";
		enabled = false;
	} else if (row.maxRuns > 0 && runCount >= row.maxRuns) {
		status = "maxed";
		enabled = false;
	}
	return store.fired(
		{
			job: row.job,
			at: now,
			due,
			ok,
			error,
			nextRunAt: enabled ? (advance.nextRunAt ?? 0) : 0,
			status,
			enabled,
			runCount,
		},
		storeCtx,
	);
}

/** Retires a job at a bound: no delivery, the standing recorded as its last run. */
async function retire(store: Fired, row: JobRow, ctx: Context, now: number, status: JobStatus): Promise<JobRow> {
	return store.fired(
		{
			job: row.job,
			at: now,
			due: row.nextRunAt,
			ok: false,
			error: status === "expired" ? "its end passed" : "its run limit was reached",
			nextRunAt: 0,
			status,
			enabled: false,
			runCount: row.runCount,
		},
		ctx,
	);
}

/** A delivery failure's brief words: its message's first line, bounded for the transcript. */
function shortError(cause: unknown): string {
	const text = cause instanceof Error ? cause.message : String(cause);
	const line = text.split("\n")[0]?.trim() ?? "";
	return (line.length > 300 ? `${line.slice(0, 297)}…` : line) || "delivery failed";
}
