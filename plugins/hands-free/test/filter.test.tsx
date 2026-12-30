// The hands-free filter on transcript-shaped DOM in a real page (`componentPage`, for its document):
// on keeps only what was said (user and answer rows), off brings every row back; other conversations
// on the page are untouched.
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { applyHandsFree, applyHandsFreeTo, isConversationRow, isRequestRow, isWorkingRow } from "../filter.ts";

function fixture() {
	document.body.innerHTML =
		'<section data-transcript="c1">' +
		'<div data-row-key="u1"><div data-transcript-user="own">You</div></div>' +
		'<div data-row-key="a1"><div data-transcript-answer="final">Answer</div></div>' +
		'<div data-row-key="w1"><div data-transcript-activity=""><div data-transcript-thought="">thinking</div></div></div>' +
		'<div data-row-key="p1"><div data-transcript-activity=""><div data-transcript-call="bash" data-status="failed">x</div></div></div>' +
		'<div data-row-key="m1"><div data-transcript-marker="compacted">summary</div></div>' +
		'<div data-row-key="q1"><div data-transcript-entry="pi.things.request">Which option?</div></div>' +
		// A going run's live line, as the transcript draws it: its activity line with the working comet.
		'<div data-row-key="live1"><div data-transcript-activity=""><span data-transcript-working="">comet</span>Working…</div></div>' +
		"</section>" +
		'<section data-transcript="c2"><div data-row-key="u2"><div data-transcript-user="own">Other</div></div></section>';
	const section = document.querySelector('section[data-transcript="c1"]') as Element;
	const shown = () =>
		Array.from(section.querySelectorAll("[data-row-key]")).map((w) => (w as HTMLElement).style.display !== "none");
	return { section, shown };
}

describe("hands-free filter", () => {
	beforeEach(async () => {
		await componentPage();
	});

	it("classifies only user and answer rows as conversation", () => {
		const { section } = fixture();
		const rows = Array.from(section.querySelectorAll("[data-row-key]"));
		assert.deepEqual(
			rows.map((row) => isConversationRow(row)),
			[true, true, false, false, false, false, false],
		);
	});

	it("keeps a dictated turn, drawn through the plugin's entry kind, as conversation", () => {
		// A dictated turn is the person's own message drawn as a hands-free entry (no user marker):
		// spoken turns stay visible while hands-free is on, like typed ones.
		document.body.innerHTML =
			'<section data-transcript="c1">' +
			'<div data-row-key="d1"><div data-transcript-entry="pirome.hands-free.dictated-turn"><span>spoken words</span></div></div>' +
			'<div data-row-key="m1"><div data-transcript-marker="compacted">summary</div></div>' +
			"</section>";
		const section = document.querySelector('section[data-transcript="c1"]') as Element;
		const rows = Array.from(section.querySelectorAll("[data-row-key]"));
		assert.deepEqual(
			rows.map((row) => isConversationRow(row)),
			[true, false],
		);
		applyHandsFree(section, true);
		assert.deepEqual(
			rows.map((row) => (row as HTMLElement).style.display !== "none"),
			[true, false],
		);
	});

	it("classifies a request card row as needing the person, not as conversation", () => {
		const { section } = fixture();
		const rows = Array.from(section.querySelectorAll("[data-row-key]"));
		assert.deepEqual(
			rows.map((row) => isRequestRow(row)),
			[false, false, false, false, false, true, false],
		);
	});

	it("classifies only a going run's line as working (a settled activity row is not)", () => {
		const { section } = fixture();
		const rows = Array.from(section.querySelectorAll("[data-row-key]"));
		assert.deepEqual(
			rows.map((row) => isWorkingRow(row)),
			[false, false, false, false, false, false, true],
		);
	});

	it("on keeps conversation, request and live working rows; off brings every row back", () => {
		const { section, shown } = fixture();
		applyHandsFree(section, true);
		assert.deepEqual(shown(), [true, true, false, false, false, true, true]);
		applyHandsFree(section, false);
		assert.deepEqual(shown(), [true, true, true, true, true, true, true]);
	});

	it("filters only the named conversation", () => {
		fixture();
		applyHandsFreeTo(document, "c1", true);
		const other = document.querySelector('[data-row-key="u2"]') as HTMLElement;
		assert.equal(other.style.display, "");
	});
});
