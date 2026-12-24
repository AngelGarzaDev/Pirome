// Show filter modes (Durable public/views/show-filter.js, WA-7): pure helpers, the mode remembered
// per chat in browser storage, applied to the transcript rows without re-rendering anything.

export const SHOW_MODES = ["everything", "conversation", "problems"] as const;
export type ShowMode = (typeof SHOW_MODES)[number];

// What a transcript row is, for filtering: the conversation itself (user and answer rows), a problem
// (a failed call, a failed load, a failure notice), or other work (thinking, calls, markers, entries).
export type RowClass = "conversation" | "problem" | "work";

export function normalizeShowMode(value: string | null | undefined): ShowMode {
	return (SHOW_MODES as readonly string[]).includes(value ?? "") ? (value as ShowMode) : "everything";
}

export function showFilterKey(conversation: string): string {
	return "angel.show-filter:" + conversation;
}

// The slice of browser storage the mode helpers need (the real Storage fits; tests pass a fake).
export type ModeStorage = {
	readonly getItem: (key: string) => string | null;
	readonly setItem: (key: string, value: string) => void;
};

export function readShowMode(storage: ModeStorage | null | undefined, conversation: string): ShowMode {
	try {
		return normalizeShowMode(storage?.getItem(showFilterKey(conversation)));
	} catch {
		return "everything";
	}
}

export function writeShowMode(storage: ModeStorage | null | undefined, conversation: string, mode: ShowMode): void {
	try {
		storage?.setItem(showFilterKey(conversation), normalizeShowMode(mode));
	} catch {
		// Storage blocked: the filter still applies for this session.
	}
}

// Whether a row of this class shows in this mode. Everything shows all; Conversation keeps only the
// conversation; Problems keeps only problems (Durable keeps errored work there too, hence the class).
export function visibleInMode(rowClass: RowClass, mode: ShowMode): boolean {
	const m = normalizeShowMode(mode);
	if (m === "everything") return true;
	if (m === "conversation") return rowClass === "conversation";
	return rowClass === "problem";
}

// A row wrapper (its data-row-key element in the transcript list) classified by the markers its row
// carries: user and answer rows are the conversation; failed calls, failed loads, failure notices and
// failed images are problems; everything else (activity, thoughts, markers, plugin entries) is work.
export function classifyRow(wrapper: Element): RowClass {
	if (
		wrapper.querySelector("[data-transcript-user],[data-transcript-answer],[data-transcript-answer-foot]") !== null
	) {
		return "conversation";
	}
	if (
		wrapper.querySelector(
			'[data-transcript-edge="failed"],[data-transcript-gap="failed"],[data-status="failed"],[data-notice="negative"],[data-transcript-image-failed]',
		) !== null
	) {
		return "problem";
	}
	return "work";
}
