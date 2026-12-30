// The job's view on page stand-ins (`/v1/testing/page`): the page draws the job at its address through the real
// page host, its prompt and standing live; Run now fires it; Disable pauses it; with Read alone no buttons show.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { JobKind, type JobState, JobView } from "../contract.ts";
import schedulesWeb from "../web.tsx";

const pi = ids.workspace("pi");
const job = ids.thing("j1", JobKind);

/** The page: what its address shows, drawn by the page host. */
function Page() {
	return <PageView current page={usePageView()} />;
}

const state: JobState = {
	prompt: "Check the build",
	schedule: { kind: "every", everyMs: 300_000, anchorAt: 0 as EpochMs },
	session: ids.workspace("s1") as JobState["session"],
	enabled: true,
	missed: "catch_up_one",
	runCount: 2,
	status: "scheduled",
	lastError: "",
};

let page: PageStandIns;
let value: ReturnType<typeof standInValue<JobState>>;
beforeEach(async () => {
	value = standInValue<JobState>({ ...state });
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: job, kind: JobKind.name, name: "Build check", ticks: ["read", "edit", "run"] }],
			},
			serve: [
				standIn(JobKind, ({ self }) => ({
					job: () => value.watch(self),
					configure: async () => value.value,
					setEnabled: async ({ enabled }: { enabled: boolean }) => {
						value.set({ ...value.value, enabled });
						return value.value;
					},
					runNow: async () => {
						value.set({ ...value.value, runCount: value.value.runCount + 1 });
						return value.value;
					},
					history: async () => [],
				})),
			],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "pirome.schedules", facet: schedulesWeb }],
			address: `/w/${pi}/t/${job}?view=${JobView}`,
		},
		context,
	);
	page.render(<Page />);
});
afterEach(() => page.close(context));

it("shows the job, runs it now, and pauses it", async () => {
	await page.screen.findByText("Check the build");
	await page.screen.findByText("2 runs · scheduled");
	await page.user.click(await page.screen.findByRole("button", { name: "Run now" }));
	await page.screen.findByText("3 runs · scheduled");
	await page.user.click(await page.screen.findByRole("button", { name: "Disable" }));
	await page.screen.findByRole("button", { name: "Enable" });
	assert.deepEqual(page.errors, []);
});

it("shows no buttons with Read alone", async () => {
	page.behavior.setTicks(job, ["read"]);
	await waitFor(() => assert.ok(page.screen.queryByRole("button", { name: "Run now" }) === null));
	assert.deepEqual(page.errors, []);
});

it("reads a sub-minute interval in seconds, not 0m or 1m", async () => {
	value.set({ ...value.value, schedule: { kind: "every", everyMs: 30_000, anchorAt: ids.epochMs(0) } });
	await page.screen.findByText("every 30s");
	assert.deepEqual(page.errors, []);
});

it("announces no next run while paused, even with one stored", async () => {
	value.set({ ...value.value, enabled: false, nextRunAt: ids.epochMs(Date.now() + 60_000) });
	await page.screen.findByText("No next run");
	assert.deepEqual(page.errors, []);
});
