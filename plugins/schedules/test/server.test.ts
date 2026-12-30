// The job kind on the server: making writes its row (its target is the workspace it is made in), Read sees it,
// Edit reconfigures and pauses, Run fires it now (here: no session to deliver to, so the attempt records its
// failure and stands the job down), and a Viewer can do none of the writes.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type EpochMs, until } from "@earendil-works/pi-roam/v1";
import { ids, type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { JobKind } from "../contract.ts";
import { SchedulesStore } from "../own.server.ts";
import { schedulesPlugin } from "../plugin.ts";
import schedulesServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof JobKind>;
beforeEach(async () => {
	k = await kindServer({ name: schedulesPlugin.name, root: ROOT, server: schedulesServer }, JobKind, context);
});
afterEach(() => k.close());

/** A job made in Pi: due once, an hour of epoch time ahead of any test run's now (2030, safely future). */
const INPUT = {
	prompt: "Check the build and say whether it passes",
	schedule: { kind: "once", at: Date.parse("2030-01-01T09:00:00Z") as EpochMs },
};

it("reads a made job for a Viewer, with its workspace as its target", async () => {
	const ann = await k.person("Ann");
	const job = await k.thingIn(k.pi, "Build check", INPUT);
	await k.role(k.pi, job, { kind: "person", person: ann.person }, "viewer");
	await k.holding(ann, k.pi, job, async (ref, ctx) => {
		const state = await until(ref.job!, (now) => now.prompt !== "", within("the job", ctx));
		assert.equal(state.prompt, INPUT.prompt);
		assert.equal(state.session, k.pi);
		assert.equal(state.enabled, true);
		assert.equal(state.status, "scheduled");
		assert.equal(ref.configure, undefined);
		assert.equal(ref.runNow, undefined);
	});
});

it("reconfigures and pauses for an Editor", async () => {
	const ann = await k.person("Ann");
	const job = await k.thingIn(k.pi, "Build check", INPUT);
	await k.role(k.pi, job, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, k.pi, job, async (ref, ctx) => {
		const changed = await ref.configure!({ prompt: "Check the build twice" }, ctx);
		assert.equal(changed.prompt, "Check the build twice");
		const paused = await ref.setEnabled!({ enabled: false }, ctx);
		assert.equal(paused.enabled, false);
		const history = await ref.history!({}, ctx);
		assert.equal(history.length, 0);
	});
});

it("refuses a past end time with its person-facing key", async () => {
	const ann = await k.person("Ann");
	const job = await k.thingIn(k.pi, "Build check", INPUT);
	await k.role(k.pi, job, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, k.pi, job, async (ref, ctx) => {
		await refused(
			ref.configure!({ expiresAt: ids.epochMs(Date.parse("2020-01-01T00:00:00Z")) }, ctx),
			"invalid",
			"badEndTime",
		);
	});
});

it("keeps the next run matching the new schedule when configure and setEnabled run together", async () => {
	const ann = await k.person("Ann");
	const job = await k.thingIn(k.pi, "Build check", INPUT);
	await k.role(k.pi, job, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, k.pi, job, async (ref, ctx) => {
		// Paused first, then the parallel pair a script's `Promise.all` makes: both derive in the store's
		// transaction, so the committed next run matches the new schedule however they order.
		await ref.setEnabled!({ enabled: false }, ctx);
		const before = Date.now();
		await Promise.all([
			ref.configure!({ schedule: { kind: "every", everyMs: 3_600_000 } }, ctx),
			ref.setEnabled!({ enabled: true }, ctx),
		]);
		// Each call answers its own commit (either may land first); what must hold is the settled row: enabled,
		// on the new schedule, with its next run one interval out — never the old once time under the new schedule.
		const settled = await until(
			ref.job!,
			(now) => now.enabled && now.schedule.kind === "every",
			within("the settled job", ctx),
		);
		assert.ok(settled.nextRunAt !== undefined, "a next run is set");
		assert.ok(
			settled.nextRunAt >= before + 3_600_000 - 1_000 && settled.nextRunAt <= Date.now() + 3_600_000 + 1_000,
			`next run ${settled.nextRunAt} is one interval from the change`,
		);
	});
});

it("clears every run row, past one page of them", async () => {
	const job = await k.thingIn(k.pi, "Build check", INPUT);
	await k.host.root(async (ctx) => {
		const store = await ctx.get(SchedulesStore, {});
		for (let i = 1; i <= 105; i += 1) {
			await store.fired(
				{
					job,
					at: ids.epochMs(i),
					due: ids.epochMs(i),
					ok: true,
					error: "",
					nextRunAt: ids.epochMs(3_600_000),
					status: "scheduled",
					enabled: true,
					runCount: i,
				},
				ctx,
			);
		}
		assert.equal((await store.runs({ job, limit: 50 }, ctx)).length, 50);
		await store.clear({ job }, ctx);
		assert.equal((await store.runs({ job, limit: 50 }, ctx)).length, 0);
		assert.equal(await store.one({ job }, ctx), null);
	}, context);
});

it("keeps its jobs across a reload while held", async () => {
	const ann = await k.person("Ann");
	const job = await k.thingIn(k.pi, "Build check", INPUT);
	await k.role(k.pi, job, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, k.pi, job, async (ref, ctx) => {
		await ref.configure!({ prompt: "Before the reload" }, ctx);
	});
	await k.reload();
	await k.holding(ann, k.pi, job, async (ref, ctx) => {
		const state = await until(ref.job!, (now) => now.prompt !== "", within("the job after reload", ctx));
		assert.equal(state.prompt, "Before the reload");
		const changed = await ref.configure!({ prompt: "After the reload" }, ctx);
		assert.equal(changed.prompt, "After the reload");
	});
});

it("records a run-now attempt for a Participant (with nowhere to deliver in this host)", async () => {
	const ann = await k.person("Ann");
	const job = await k.thingIn(k.pi, "Build check", INPUT);
	await k.role(k.pi, job, { kind: "person", person: ann.person }, "participant");
	await k.holding(ann, k.pi, job, async (ref, ctx) => {
		const after = await ref.runNow!({}, ctx);
		assert.equal(after.runCount, 1);
		assert.equal(after.status, "error"); // delivery refused here (no sessions plugin): the job stands down
		const history = await ref.history!({}, ctx);
		assert.equal(history.length, 1);
		assert.equal(history[0]!.ok, false); // no sessions plugin on this host: delivery is refused
	});
});
