// The scheduler's check pass (`runScheduleCheck`): a failing check is reported and retried after
// `RETRY_MS` instead of ending the loop, and a healthy pass fires what is due, then waits for the earliest.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, NO_TIME } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { JobKind } from "../contract.ts";
import type { JobRow } from "../own.server.ts";
import { RETRY_MS, runScheduleCheck } from "../scheduler.ts";

/** A row `fireDue` can be handed (only its identity matters here). */
const row: JobRow = {
	job: ids.thing("j1", JobKind),
	session: ids.session("s1"),
	prompt: "Check the build",
	schedule: { kind: "every", everyMs: 3_600_000, anchorAt: ids.epochMs(0) },
	missed: "catch_up_one",
	maxRuns: 0,
	expiresAt: NO_TIME,
	enabled: true,
	nextRunAt: ids.epochMs(3_600_000),
	lastRunAt: NO_TIME,
	runCount: 0,
	status: "scheduled",
	lastError: "",
};

it("reports a failed check and retries it later instead of throwing", async () => {
	const waits: number[] = [];
	const timers = { dueAt: (at: number) => waits.push(at) };
	const store = {
		due: async () => {
			throw new Error("schedules: job j1 has no row");
		},
		earliest: async () => null,
	};
	const before = Date.now();
	await runScheduleCheck(store, timers, async () => {}, context);
	assert.equal(waits.length, 1);
	assert.ok(waits[0]! >= before + RETRY_MS - 1_000 && waits[0]! <= Date.now() + RETRY_MS + 1_000);
});

it("fires what is due, then waits for the earliest next run", async () => {
	const waits: number[] = [];
	const timers = { dueAt: (at: number) => waits.push(at) };
	let dueCalls = 0;
	const store = {
		due: async () => {
			dueCalls += 1;
			return dueCalls === 1 ? [row] : [];
		},
		earliest: async () => ({ job: row.job, nextRunAt: ids.epochMs(9_000_000) }),
	};
	const fired: JobRow[] = [];
	await runScheduleCheck(
		store,
		timers,
		async (dueRow) => {
			fired.push(dueRow);
		},
		context,
	);
	assert.deepEqual(fired, [row]);
	assert.deepEqual(waits, [9_000_000]);
});
