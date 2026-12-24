// Applying a mode to transcript-shaped DOM: Conversation keeps said rows, Problems keeps failed
// rows, Everything restores all; other conversations on the page are untouched.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyShowMode, applyShowModeTo } from "../apply-filter.ts";
import { classifyRow as classify } from "../show-modes.ts";

function fixture() {
	document.body.innerHTML =
		'<section data-transcript="c1">' +
		'<div data-row-key="u1"><div data-transcript-user="own">You</div></div>' +
		'<div data-row-key="a1"><div data-transcript-answer="final">Answer</div></div>' +
		'<div data-row-key="w1"><div data-transcript-activity=""><div data-transcript-thought="">thinking</div></div></div>' +
		'<div data-row-key="p1"><div data-transcript-activity=""><div data-transcript-call="bash" data-status="failed">x</div></div></div>' +
		'<div data-row-key="m1"><div data-transcript-marker="compacted">summary</div></div>' +
		"</section>" +
		'<section data-transcript="c2"><div data-row-key="u2"><div data-transcript-user="own">Other</div></div></section>';
	const section = document.querySelector('section[data-transcript="c1"]') as Element;
	const shown = () =>
		Array.from(section.querySelectorAll("[data-row-key]")).map((w) => (w as HTMLElement).style.display !== "none");
	return { section, shown };
}

describe("show filter rows", () => {
	it("classifies rows by their markers", () => {
		const { section } = fixture();
		const rows = Array.from(section.querySelectorAll("[data-row-key]"));
		assert.equal(classify(rows[0] as Element), "conversation");
		assert.equal(classify(rows[1] as Element), "conversation");
		assert.equal(classify(rows[2] as Element), "work");
		assert.equal(classify(rows[3] as Element), "problem");
		assert.equal(classify(rows[4] as Element), "work");
		assert.equal(classify(rows[3] as Element), "problem");
	});

	it("Conversation keeps only what was said", () => {
		const { section, shown } = fixture();
		applyShowMode(section, "conversation");
		assert.deepEqual(shown(), [true, true, false, false, false]);
	});

	it("Problems keeps only failed rows", () => {
		const { section, shown } = fixture();
		applyShowMode(section, "problems");
		assert.deepEqual(shown(), [false, false, false, true, false]);
	});

	it("Everything brings every row back", () => {
		const { section, shown } = fixture();
		applyShowMode(section, "problems");
		applyShowMode(section, "everything");
		assert.deepEqual(shown(), [true, true, true, true, true]);
	});

	it("filters only the named conversation", () => {
		fixture();
		applyShowModeTo(document, "c1", "conversation");
		const other = document.querySelector('[data-row-key="u2"]') as HTMLElement;
		assert.equal(other.style.display, "");
	});
});
