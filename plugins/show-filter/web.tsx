// The Show switch under the composer: Everything / Conversation / Problems, remembered per chat
// (Durable WA-7 in show-filter.js). The filter itself lives in apply-filter.ts; this part owns the
// choice, its storage, keeping the rows filtered as new ones arrive, and restoring them on the way out.
// Drawn in the composer's `below` slot, not a session-frame header item: the standalone session view
// (no app frame) renders no SessionParts header parts, while every session's composer is drawn.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useState } from "react";
import { applyShowModeTo } from "./apply-filter.ts";
import styles from "./show-filter.module.css";
import { normalizeShowMode, readShowMode, SHOW_MODES, type ShowMode, writeShowMode } from "./show-modes.ts";

export default defineFacet((_host, self) => {
	composerPart(self, { slot: "below", part: "angel.show-filter.mode-below", component: ShowFilterBelowComposer });
});

/** The switch as a composer part: only inside a session's composer (its `where` names the conversation). */
function ShowFilterBelowComposer({ where }: ComposerButtonProps) {
	return where.conversation === undefined ? null : <ShowFilter conversation={String(where.conversation)} />;
}

const EVENT = "angel-show-filter";

type FilterEvent = { readonly conversation: string; readonly mode: ShowMode };

/** The per-chat Show switch: three choices, the remembered one pressed. */
export function ShowFilter({ conversation }: { readonly conversation: string }) {
	const key = String(conversation);
	const [mode, setMode] = useState<ShowMode>(() => readShowMode(safeStorage(), key));
	useEffect(() => {
		setMode(readShowMode(safeStorage(), key));
	}, [key]);
	useEffect(() => {
		applyShowModeTo(document, key, mode);
		let queued = false;
		const reapply = () => {
			if (queued) return;
			queued = true;
			requestAnimationFrame(() => {
				queued = false;
				applyShowModeTo(document, key, mode);
			});
		};
		const observer = new MutationObserver(reapply);
		if (document.body !== null) {
			observer.observe(document.body, {
				childList: true,
				subtree: true,
				attributes: true,
				attributeFilter: ["data-status"],
			});
		}
		const onEvent = (event: Event) => {
			const detail = (event as CustomEvent<FilterEvent>).detail;
			if (detail?.conversation === key) setMode(normalizeShowMode(detail.mode));
		};
		window.addEventListener(EVENT, onEvent);
		return () => {
			window.removeEventListener(EVENT, onEvent);
			observer.disconnect();
			applyShowModeTo(document, key, "everything");
		};
	}, [key, mode]);
	const pick = (next: ShowMode) => {
		setMode(next);
		writeShowMode(safeStorage(), key, next);
		window.dispatchEvent(new CustomEvent<FilterEvent>(EVENT, { detail: { conversation: key, mode: next } }));
	};
	return (
		<span className={styles.root} data-show-filter="">
			<span className={styles.label}>Show</span>
			{SHOW_MODES.map((m) => (
				<button key={m} type="button" className={styles.button} aria-pressed={mode === m} onClick={() => pick(m)}>
					{label(m)}
				</button>
			))}
		</span>
	);
}

function label(mode: ShowMode): string {
	return mode === "everything" ? "Everything" : mode === "conversation" ? "Conversation" : "Problems";
}

function safeStorage(): Storage | null {
	try {
		return window.localStorage;
	} catch {
		return null;
	}
}
