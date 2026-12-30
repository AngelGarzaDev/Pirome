// Hands-free's transcript filter: while the mode is on, a conversation shows only what was said — your
// messages and the answers — because work rows are noise you cannot skim while away from the screen (and
// the read-aloud already speaks only answers). Everything else (thinking, calls, markers) is hidden;
// off restores every row. Ported from the former Show filter plugin, reduced from three modes to this
// one posture: hands-free is binary. Rows are the wrappers carrying `data-row-key` inside the
// conversation's `section[data-transcript]`; no re-render, the caller reapplies as rows arrive.
//
// Two exceptions stay visible. A row holding a request card addressed to a person (a harness question, a push
// approval, an elevation or make ask): it is not work noise — the run is parked on that person's tap, so hiding
// it hides the very thing hands-free exists to surface. Roam stores every such card as the
// `pi.things.request` entry (sessions request delivery), and the transcript wraps an entry in
// `data-transcript-entry={kind}` (transcript entry row); a card row carries no user/answer marker.
//
// The live working line: a going run's line at the transcript's bottom, carrying its comet
// (`data-transcript-working`, drawn only while the run goes on) and its "Working…" before the first step, stays
// visible, so a glance shows the agent is working instead of a blank bottom while a long run runs. The same line
// settled (its summary, no comet) hides again, like every other finished work row.

/**
 * Whether a row wrapper is conversation (a user or answer row, by the markers the transcript draws).
 * A dictated turn is the person's own message drawn through this plugin's entry kind (no user
 * marker on a drawn input), so its entry kind counts as conversation too — your spoken turns stay
 * visible while hands-free is on, like typed ones.
 */
export function isConversationRow(wrapper: Element): boolean {
	return (
		wrapper.querySelector(
			'[data-transcript-user],[data-transcript-answer],[data-transcript-answer-foot],[data-transcript-entry="pirome.hands-free.dictated-turn"]',
		) !== null
	);
}

/** Whether a row wrapper holds a request card a person must see or answer (`pi.things.request` entries). */
export function isRequestRow(wrapper: Element): boolean {
	return wrapper.querySelector('[data-transcript-entry="pi.things.request"]') !== null;
}

/** Whether a row wrapper is a going run's live line (its working comet, `data-transcript-working`). */
export function isWorkingRow(wrapper: Element): boolean {
	return wrapper.querySelector("[data-transcript-working]") !== null;
}

/** The transcript sections on the page showing `conversation` (a page can hold several panes). */
export function transcriptSections(doc: Document, conversation: string): Element[] {
	return Array.from(doc.querySelectorAll("section[data-transcript]")).filter(
		(el) => el.getAttribute("data-transcript") === conversation,
	);
}

/** Shows only conversation, request and live working rows in one transcript section when `on`, every row when off. */
export function applyHandsFree(section: Element, on: boolean): void {
	for (const wrapper of Array.from(section.querySelectorAll("[data-row-key]"))) {
		(wrapper as HTMLElement).style.display =
			on && !isConversationRow(wrapper) && !isRequestRow(wrapper) && !isWorkingRow(wrapper) ? "none" : "";
	}
}

/** Applies the mode to every transcript on the page showing `conversation`. */
export function applyHandsFreeTo(doc: Document, conversation: string, on: boolean): void {
	for (const section of transcriptSections(doc, conversation)) applyHandsFree(section, on);
}
