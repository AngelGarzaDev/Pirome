// The job's view in a real page (`componentPage`): the page draws the job at its address through the real
// page host on a real server, its prompt and standing live; Run now sends its call (held and refused here:
// a delivery to Team, not a session, is the scheduler's own test, in its server tests); Disable pauses it
// and Enable resumes it; with Read alone no buttons show.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { type JobInput, JobKind, JobView } from "../contract.ts";

/** A page showing one made job (`input` its make input, as a person or tool would give it). */
async function shownJob(over: Partial<JobInput> = {}): Promise<ComponentPage> {
	const page = await componentPage();
	const job = await page.make(JobKind, {
		name: "Build check",
		input: { prompt: "Check the build", schedule: { kind: "every", everyMs: 300_000 }, ...over },
	});
	page.show(job, JobView);
	return page;
}

it("shows the job, sends Run now and pauses and resumes it", async () => {
	const page = await shownJob();
	await page.screen.findByText("Check the build");
	await page.screen.findByText("0 runs · scheduled");
	const held = page.calls.hold(JobKind, "runNow");
	await page.user.click(await page.screen.findByRole("button", { name: "Run now" }));
	const made = await held.made;
	assert.equal(made.method, "runNow", "Run now sent runNow");
	held.refuse(new Error("delivery refused"));
	await page.screen.findByText("delivery refused");
	await page.screen.findByText("0 runs · scheduled");
	await page.user.click(await page.screen.findByRole("button", { name: "Disable" }));
	await page.screen.findByText("No next run");
	await page.user.click(await page.screen.findByRole("button", { name: "Enable" }));
	await page.screen.findByText(/Next run/);
	assert.ok(
		page.calls.log.filter((call) => call.method === "setEnabled").length === 2,
		"Disable and Enable each sent setEnabled",
	);
	assert.deepEqual(page.errors, []);
});

it("shows no buttons with Read alone", async () => {
	const page = await shownJob();
	await page.screen.findByText("Check the build");
	await page.setRole("viewer");
	await waitFor(() => assert.ok(page.screen.queryByRole("button", { name: "Run now" }) === null));
	await waitFor(() => assert.ok(page.screen.queryByRole("button", { name: "Disable" }) === null));
	await page.screen.findByText("Check the build");
	assert.deepEqual(page.errors, []);
});

it("reads a sub-minute interval in seconds, not 0m or 1m", async () => {
	const page = await shownJob({ schedule: { kind: "every", everyMs: 30_000 } });
	await page.screen.findByText("every 30s");
	assert.deepEqual(page.errors, []);
});

it("announces no next run while paused", async () => {
	const page = await shownJob();
	await page.screen.findByText(/Next run/);
	await page.user.click(await page.screen.findByRole("button", { name: "Disable" }));
	await page.screen.findByText("No next run");
	assert.deepEqual(page.errors, []);
});
