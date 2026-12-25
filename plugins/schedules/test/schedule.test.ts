// The schedule logic: resolving as made or set, the next time after a moment, and a due run's advance.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { advanceAfterDue, nextAfter, resolveSchedule } from "../schedule.ts";

/** Epoch milliseconds, as the schedules store them. */
const ms = (n: number): EpochMs => n as EpochMs;

const NOW = Date.parse("2026-01-05T10:00:00Z"); // a Monday

it("resolves an interval anchored at its making, a cron in its zone, and refuses a past one-shot", () => {
	assert.deepEqual(resolveSchedule({ kind: "every", everyMs: 3_600_000 }, NOW), {
		kind: "every",
		everyMs: 3_600_000,
		anchorAt: ms(NOW),
	});
	assert.deepEqual(resolveSchedule({ kind: "cron", expr: "0 9 * * 1" }, NOW).kind, "cron");
	assert.throws(() => resolveSchedule({ kind: "once", at: ms(NOW - 1) }, NOW), /future/);
	assert.throws(() => resolveSchedule({ kind: "cron", expr: "not cron at all" }, NOW), /cron/);
	assert.throws(() => resolveSchedule({ kind: "cron", expr: "0 9 * * *", tz: "Nowhere/Special" }, NOW), /timezone/);
});

it("takes the next time strictly after a moment, per kind", () => {
	assert.equal(nextAfter({ kind: "once", at: ms(NOW + 5) }, NOW), NOW + 5);
	assert.equal(nextAfter({ kind: "once", at: ms(NOW) }, NOW), null);
	const every = { kind: "every", everyMs: 3_600_000, anchorAt: ms(NOW) } as const;
	assert.equal(nextAfter(every, NOW), NOW + 3_600_000);
	assert.equal(nextAfter(every, NOW + 3_600_000), NOW + 7_200_000);
	assert.equal(nextAfter(every, NOW - 1), NOW);
	// 09:00 in Tokyo on a Monday, from Monday 10:00 UTC, is Tuesday's 09:00 JST (00:00 UTC).
	assert.equal(
		nextAfter({ kind: "cron", expr: "0 9 * * 1", tz: "Asia/Tokyo" }, NOW),
		Date.parse("2026-01-12T00:00:00Z"),
	);
});

it("advances a due run: caught up once or skipped whole, then the next time after now", () => {
	const every = { kind: "every", everyMs: 3_600_000, anchorAt: ms(NOW) } as const;
	// Due at 11:00, looked at at 14:30: catch up fires once, next is 15:00; skip fires never, next is 15:00.
	assert.deepEqual(advanceAfterDue(every, NOW + 3_600_000, NOW + 4 * 3_600_000 + 1_800_000, "catch_up_one"), {
		fire: true,
		nextRunAt: NOW + 5 * 3_600_000,
		status: "scheduled",
		enabled: true,
	});
	assert.deepEqual(advanceAfterDue(every, NOW + 3_600_000, NOW + 4 * 3_600_000 + 1_800_000, "skip"), {
		fire: false,
		nextRunAt: NOW + 5 * 3_600_000,
		status: "scheduled",
		enabled: true,
	});
	// On time, either policy fires.
	assert.equal(advanceAfterDue(every, NOW + 3_600_000, NOW + 3_600_000, "skip").fire, true);
	// A one-shot missed and skipped is done without firing; caught up, it fires once.
	const once = { kind: "once", at: ms(NOW + 3_600_000) } as const;
	assert.deepEqual(advanceAfterDue(once, NOW + 3_600_000, NOW + 7_200_000, "skip"), {
		fire: false,
		nextRunAt: null,
		status: "done",
		enabled: false,
	});
	assert.equal(advanceAfterDue(once, NOW + 3_600_000, NOW + 7_200_000, "catch_up_one").fire, true);
});
