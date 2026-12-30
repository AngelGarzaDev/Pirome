// Pulse's per-person preferences (`pirome.pulse.*`): declared here, stored by the preferences plugin, set by each
// person in Your settings. Data only, shared by this plugin's own facets (`own.ts`: not another plugin's API).
// A preference no page has stored reads its default.
import { bool } from "@earendil-works/pi-roam/v1";
import { pulsePlugin } from "./plugin.ts";

/** Blocked sessions pulse, toast and (if allowed) notify: a session with a request waiting on you — a question, an approval, a sign-in. */
export const BlockedPref = pulsePlugin.preference<boolean>("blocked", { version: 1, schema: bool(), default: true });

/** Finished sessions (a run ended with an unseen answer) toast and (if allowed) notify too. Off until asked: most finishes need no interruption. */
export const FinishedPref = pulsePlugin.preference<boolean>("finished", { version: 1, schema: bool(), default: false });

/** Alerts show as in-page toasts by the Inbox. Off: the pulsing icon (and browser notifications, if allowed) still say where to look. */
export const ToastsPref = pulsePlugin.preference<boolean>("toasts", { version: 1, schema: bool(), default: true });

/** Alerts also arrive as browser notifications while the tab is hidden or unfocused. Turning it on asks the browser's permission, in that press. */
export const BrowserPref = pulsePlugin.preference<boolean>("browser", { version: 1, schema: bool(), default: false });

/** Every preference this plugin declares, for the server to contribute. */
export const PulsePreferences = [BlockedPref, FinishedPref, ToastsPref, BrowserPref];

/**
 * Whether browser notifications actually fire here: the per-person preference (stored once, read in every
 * browser) *and* this browser's own Notification permission, granted in this browser. Permission is
 * per-browser, so a preference turned on elsewhere stays inert until this browser grants it — the row
 * shows that state instead of a misleading "on" (see web.tsx's BrowserRow).
 */
export function browserNotificationsActive(preferenceOn: boolean, permission: string): boolean {
	return preferenceOn && permission === "granted";
}
