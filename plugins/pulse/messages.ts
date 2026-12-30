// The plugin's texts people read: its preference rows in Your settings, its toasts' and marks' words.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { pulsePlugin } from "./plugin.ts";

export const messages = pulsePlugin.messages({
	en: {
		group: "Pulse",
		prefBlockedTitle: "Sessions blocked on you",
		prefBlockedLine:
			"A session with a question, approval or sign-in waiting on you pulses in the rail, with a toast at the window bottom.",
		prefFinishedTitle: "Sessions that finished",
		prefFinishedLine: "Also alert when a session's run ends with an answer you have not seen.",
		prefToastsTitle: "Alert toasts",
		prefToastsLine: "Show a toast when a session starts waiting on you. Ignored toasts shrink away after a while.",
		prefBrowserTitle: "Browser notifications",
		prefBrowserLine:
			"Also notify through the browser while this tab is hidden or unfocused. Turning this on asks the browser's permission.",
		blockedTitle: (place: string) => `${place} is waiting on you`,
		finishedTitle: (place: string) => `${place} finished`,
		waitingTitle: (count: number, title: string) => `(${formatNumber(count)}) ${title}`,
		open: "Open",
		close: "Close",
	},
});
