// Pulse's session mark and waiting title on page stand-ins (`/v1/testing/page`): the mark draws its
// four statuses with their accessible names, and the hidden tab's title carries — and restores — the
// blocked count, including on unmount.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { PulseSessionMark } from "../rail.tsx";
import { useWaitingTitle } from "../web.tsx";

let page: PageStandIns | null = null;

afterEach(async () => {
	await page?.close(context);
	page = null;
});

it("draws each status mark with its accessible name (idle none)", async () => {
	page = await pageStandIns({}, context);
	page.render(
		<>
			<PulseSessionMark status="idle" />
			<PulseSessionMark status="unread" />
			<PulseSessionMark status="working" />
			<PulseSessionMark reason="The run stopped." status="failed" />
		</>,
	);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-session-mark]").length, 4));
	const marks = [...document.querySelectorAll("[data-session-mark]")];
	assert.deepEqual(
		marks.map((mark) => mark.getAttribute("data-session-mark")),
		["idle", "unread", "working", "failed"],
	);
	for (const mark of marks.slice(1)) {
		assert.ok(
			(mark.getAttribute("aria-label") ?? "").length > 0,
			`${mark.getAttribute("data-session-mark")} is named`,
		);
	}
	assert.deepEqual(page.errors, []);
});

function TitleHarness({ count }: { readonly count: number }) {
	useWaitingTitle(count);
	return null;
}

it("carries the blocked count in the hidden title and restores it on clear and unmount", async () => {
	page = await pageStandIns({}, context);
	Object.defineProperty(document, "hidden", { configurable: true, value: true });
	document.title = "Chat";
	page.render(<TitleHarness count={2} />);
	await waitFor(() => assert.equal(document.title, "(2) Chat"));

	page.render(<TitleHarness count={0} />);
	await waitFor(() => assert.equal(document.title, "Chat"));

	page.render(<TitleHarness count={3} />);
	await waitFor(() => assert.equal(document.title, "(3) Chat"));

	page.render(null);
	await waitFor(() => assert.equal(document.title, "Chat"));
	assert.deepEqual(page.errors, []);
});
