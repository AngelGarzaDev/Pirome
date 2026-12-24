// The Show switch in the session header: Everything / Conversation / Problems, remembered per chat
// (Durable WA-7 in show-filter.js). The filter itself lives in apply-filter.ts; this part owns the
// choice, its storage, keeping the rows filtered as new ones arrive, and restoring them on the way out.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { type SessionPartProps, SessionParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useState } from "react";
import { applyShowModeTo } from "./apply-filter.ts";
import styles from "./show-filter.module.css";
import { normalizeShowMode, readShowMode, SHOW_MODES, type ShowMode, writeShowMode } from "./show-modes.ts";

export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [{ slot: "header", part: "angel.show-filter.mode", component: ShowFilter }]);
});

const EVENT = "angel-show-filter";

type FilterEvent = { readonly conversation: string; readonly mode: ShowMode };

/** The per-chat Show switch: three choices, the remembered one pressed. */
export function ShowFilter({ conversation }: SessionPartProps) {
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
