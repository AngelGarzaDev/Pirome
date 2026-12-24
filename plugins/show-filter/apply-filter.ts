// Applying a Show mode to a transcript: rows are the list wrappers carrying data-row-key inside the
// conversation section (section[data-transcript]); each is shown or hidden by its class. No re-render:
// the transcript keeps drawing new rows and the caller reapplies (Durable hid kinds by CSS the same way).

import { classifyRow, type ShowMode, visibleInMode } from "./show-modes.ts";

// The transcript sections on the page showing this conversation (a page can hold several panes).
export function transcriptSections(doc: Document, conversation: string): Element[] {
	return Array.from(doc.querySelectorAll("section[data-transcript]")).filter(
		(el) => el.getAttribute("data-transcript") === conversation,
	);
}

// Show or hide every row wrapper in one transcript section for this mode.
export function applyShowMode(section: Element, mode: ShowMode): void {
	for (const wrapper of Array.from(section.querySelectorAll("[data-row-key]"))) {
		(wrapper as HTMLElement).style.display = visibleInMode(classifyRow(wrapper), mode) ? "" : "none";
	}
}

// Apply the mode to every transcript on the page showing this conversation.
export function applyShowModeTo(doc: Document, conversation: string, mode: ShowMode): void {
	for (const section of transcriptSections(doc, conversation)) applyShowMode(section, mode);
}
