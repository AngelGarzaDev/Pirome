// The job kind's tools with an agent on a faux model (`testHarness`, as a third party tests it): a script
// makes a job in the session, reads, reconfigures and pauses it, makes one with an ISO end time, and fires
// one now — the delivery lands in the harness session, so the attempt records success. The tested root is a
// copy of this plugin folder (dockhand-approvals' e2e pattern) with a `package.json` naming `croner`, the
// one dependency schedule.ts needs, copied in beside it.
import assert from "node:assert/strict";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";

const PLUGIN = fileURLToPath(new URL("../", import.meta.url));
const CRONER = fileURLToPath(new URL("../../../node_modules/croner", import.meta.url));

let t: TestServer;
let h: TestHarness;
let testedRoot = "";
beforeEach(async () => {
	testedRoot = await mkdtemp(join(tmpdir(), "pirome-schedules-test-"));
	await cp(PLUGIN, testedRoot, { recursive: true, filter: (src) => !src.includes("node_modules") });
	await writeFile(
		join(testedRoot, "package.json"),
		JSON.stringify(
			{
				name: "pirome-schedules-test",
				private: true,
				type: "module",
				dependencies: { croner: "^10.0.1" },
				peerDependencies: { "@earendil-works/pi-roam": "^1.11.0" },
			},
			null,
			"\t",
		),
	);
	await cp(CRONER, join(testedRoot, "node_modules", "croner"), { recursive: true });
	t = await testServer({ plugins: [testedRoot, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [testedRoot] }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		await rm(testedRoot, { recursive: true, force: true });
	}
});

/** The JSON a codemode script returned, as the tally harness test reads it. */
function returned(): Record<string, unknown> {
	const text = h.results()[0]!.text;
	return JSON.parse(text.slice(text.indexOf("{"))) as Record<string, unknown>;
}

it("makes, reads, reconfigures and pauses a job from a script; an ISO end time stores as epoch ms", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						'const made = await tools.pirome__schedules__job__make({ name: "Build check", prompt: "Check the build", schedule: { kind: "every", everyMs: 3600000 } }); ' +
						"const read = await tools.pirome__schedules__job__read({ job: made.job }); " +
						'const changed = await tools.pirome__schedules__job__configure({ job: made.job, prompt: "Check the build twice" }); ' +
						"const paused = await tools.pirome__schedules__job__set_enabled({ job: made.job, enabled: false }); " +
						"const resumed = await tools.pirome__schedules__job__set_enabled({ job: made.job, enabled: true }); " +
						'const bounded = await tools.pirome__schedules__job__make({ name: "Bounded", prompt: "Ping", schedule: { kind: "once", at: "2030-01-01T09:00:00.000Z" }, expiresAt: "2031-01-01T00:00:00.000Z" }); ' +
						"const boundedRead = await tools.pirome__schedules__job__read({ job: bounded.job }); " +
						"return { job: made.job, enabled: read.enabled, status: read.status, changed: changed.prompt, paused: paused.enabled, resumed: resumed.enabled, expiresAt: boundedRead.expiresAt };",
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Set up a build check.", context)).status, "done");
	const out = returned();
	assert.equal(out.enabled, true);
	assert.equal(out.status, "scheduled");
	assert.equal(out.changed, "Check the build twice");
	assert.equal(out.paused, false);
	assert.equal(out.resumed, true);
	assert.equal(out.expiresAt, Date.parse("2031-01-01T00:00:00.000Z"));
});

it("fires a job now through the tools and records the delivery", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						'const made = await tools.pirome__schedules__job__make({ name: "Build check", prompt: "Check the build", schedule: { kind: "every", everyMs: 3600000 } }); ' +
						"const after = await tools.pirome__schedules__job__run_now({ job: made.job }); " +
						"const history = await tools.pirome__schedules__job__history({ job: made.job }); " +
						"return { runCount: after.runCount, status: after.status, ok: history.map((run) => run.ok) };",
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Fired.")]),
	]);
	assert.equal((await h.ask("Fire the build check now.", context)).status, "done");
	const out = returned();
	assert.equal(out.runCount, 1);
	assert.deepEqual(out.ok, [true]);
});
