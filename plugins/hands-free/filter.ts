// Hands-free's transcript filter: while the mode is on, a conversation shows only what was said — your
// messages and the answers — because work rows are noise you cannot skim while away from the screen (and
// the read-aloud already speaks only answers). Everything else (thinking, calls, markers) is hidden;
// off restores every row. Ported from the former Show filter plugin, reduced from three modes to this
// one posture: hands-free is binary. Rows are the wrappers carrying `data-row-key` inside the
// conversation's `section[data-transcript]`; no re-render, the caller reapplies as rows arrive.

/** Whether a row wrapper is conversation (a user or answer row, by the markers the transcript draws). */
export function isConversationRow(wrapper: Element): boolean {
	return (
		wrapper.querySelector("[data-transcript-user],[data-transcript-answer],[data-transcript-answer-foot]") !== null
	);
}

/** The transcript sections on the page showing `conversation` (a page can hold several panes). */
export function transcriptSections(doc: Document, conversation: string): Element[] {
	return Array.from(doc.querySelectorAll("section[data-transcript]")).filter(
		(el) => el.getAttribute("data-transcript") === conversation,
	);
}

/** Shows only conversation rows in one transcript section when `on`, every row when off. */
export function applyHandsFree(section: Element, on: boolean): void {
	for (const wrapper of Array.from(section.querySelectorAll("[data-row-key]"))) {
		(wrapper as HTMLElement).style.display = on && !isConversationRow(wrapper) ? "none" : "";
	}
}

/** Applies the mode to every transcript on the page showing `conversation`. */
export function applyHandsFreeTo(doc: Document, conversation: string, on: boolean): void {
	for (const section of transcriptSections(doc, conversation)) applyHandsFree(section, on);
}
