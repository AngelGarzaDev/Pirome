// When a job fires (server code only): resolving a schedule as made or set, the next time after a moment, and
// what a due run does next. Pure logic over epoch milliseconds; the scheduler (scheduler.ts) delivers and stores.
import { type EpochMs, invalid } from "@earendil-works/pi-roam/v1";
import { Cron } from "croner";
import type { JobStatus, Missed, ScheduleInput, ScheduleSpec } from "./contract.ts";
import { messages } from "./messages.ts";

/** The timezone this Pi's server runs in, for a cron that names none. */
export function localTimeZone(): string {
	return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

/** A schedule as made or set, resolved for storing, refused when it can never fire as written. */
export function resolveSchedule(input: ScheduleInput, now: number): ScheduleSpec {
	switch (input.kind) {
		case "once":
			if (input.at <= now) {
				throw invalid("args", "schedules: a one-shot time must be in the future", {
					message: messages.message("badOnce"),
				});
			}
			return { kind: "once", at: input.at };
		case "every":
			return { kind: "every", everyMs: input.everyMs, anchorAt: now as EpochMs };
		case "cron": {
			const tz = input.tz ?? localTimeZone();
			try {
				Intl.DateTimeFormat(undefined, { timeZone: tz });
			} catch {
				throw invalid("args", `schedules: no such timezone ${tz}`, {
					message: messages.message("badTimezone", tz),
				});
			}
			try {
				new Cron(input.expr, { timezone: tz });
			} catch {
				throw invalid("args", `schedules: not a cron expression: ${input.expr}`, {
					message: messages.message("badCron", input.expr),
				});
			}
			const resolved = { kind: "cron", expr: input.expr, tz } as const;
			if (nextAfter(resolved, now) === null) {
				throw invalid("args", `schedules: this cron expression never fires: ${input.expr}`, {
					message: messages.message("neverFires", input.expr),
				});
			}
			return resolved;
		}
	}
}

/** The first time `spec` fires strictly after `from` (epoch milliseconds); `null`: it never fires again. */
export function nextAfter(spec: ScheduleSpec, from: number): EpochMs | null {
	switch (spec.kind) {
		case "once":
			return spec.at > from ? spec.at : null;
		case "every": {
			if (from < spec.anchorAt) return spec.anchorAt;
			const steps = Math.floor((from - spec.anchorAt) / spec.everyMs) + 1;
			// Cast: whole steps of `everyMs` from an `EpochMs` anchor is epoch milliseconds.
			return (spec.anchorAt + steps * spec.everyMs) as EpochMs;
		}
		case "cron": {
			const next = new Cron(spec.expr, { timezone: spec.tz }).nextRun(new Date(from));
			if (next === null) return null;
			const at = next.getTime();
			// Cast: a `Date`'s epoch milliseconds are `EpochMs`.
			return at > from ? (at as EpochMs) : nextAfter(spec, at);
		}
	}
}

/** What a due firing leaves behind: whether it delivers, the next time, and the job's standing. */
export type Advance = {
	readonly fire: boolean;
	readonly nextRunAt: EpochMs | null;
	readonly status: JobStatus;
	readonly enabled: boolean;
};

/**
 * A run due at `scheduledAt`, looked at at `now`: a missed run is caught up once or skipped whole, per `missed`;
 * a delivery that fires is followed by the next time strictly after now. A one-shot is done either way.
 */
export function advanceAfterDue(spec: ScheduleSpec, scheduledAt: number, now: number, missed: Missed): Advance {
	const missedBy = scheduledAt < now;
	if (spec.kind === "once") {
		return { fire: !(missedBy && missed === "skip"), nextRunAt: null, status: "done", enabled: false };
	}
	const nextRunAt = nextAfter(spec, now);
	const standing = (fire: boolean): Advance => ({
		fire,
		nextRunAt,
		status: nextRunAt === null ? "done" : "scheduled",
		enabled: nextRunAt !== null,
	});
	if (missedBy && missed === "skip") return standing(false);
	return standing(true);
}
