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
		browserNeedsPermission:
			"This browser has not granted notification permission, so notifications stay off here even though the preference is on.",
		blockedTitle: (place: string) => `${place} is waiting on you`,
		finishedTitle: (place: string) => `${place} finished`,
		blockedAnnouncement: (count: number) =>
			count === 1 ? "One session is blocked on you" : `${formatNumber(count)} sessions are blocked on you`,
		waitingTitle: (count: number, title: string) => `(${formatNumber(count)}) ${title}`,
		open: "Open",
		close: "Close",
	},
	de: {
		group: "Pulse",
		prefBlockedTitle: "Sitzungen, die auf dich warten",
		prefBlockedLine:
			"Eine Sitzung mit einer Frage, Freigabe oder Anmeldung, die auf dich wartet, pulsiert in der Leiste, mit einem Hinweis am unteren Rand des Fensters.",
		prefFinishedTitle: "Sitzungen, die fertig sind",
		prefFinishedLine: "Auch benachrichtigen, wenn ein Lauf einer Sitzung mit einer ungesehenen Antwort endet.",
		prefToastsTitle: "Hinweis-Toasts",
		prefToastsLine:
			"Einen Toast zeigen, wenn eine Sitzung auf dich zu warten beginnt. Ignorierte Toasts schrumpfen nach einer Weile weg.",
		prefBrowserTitle: "Browser-Benachrichtigungen",
		prefBrowserLine:
			"Zusätzlich über den Browser benachrichtigen, während dieser Tab verborgen oder unfokussiert ist. Das Einschalten fragt die Berechtigung des Browsers ab.",
		browserNeedsPermission:
			"Dieser Browser hat keine Benachrichtigungs-Berechtigung erteilt, sodass Benachrichtigungen hier aus bleiben, auch wenn die Einstellung an ist.",
		blockedTitle: (place: string) => `${place} wartet auf dich`,
		finishedTitle: (place: string) => `${place} ist fertig`,
		blockedAnnouncement: (count: number) =>
			count === 1
				? "Eine Sitzung ist blockiert und wartet auf dich"
				: `${formatNumber(count)} Sitzungen sind blockiert und warten auf dich`,
		waitingTitle: (count: number, title: string) => `(${formatNumber(count)}) ${title}`,
		open: "Öffnen",
		close: "Schließen",
	},
});
