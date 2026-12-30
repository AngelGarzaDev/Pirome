// Pulse's per-person preferences (`pirome.pulse.*`): declared here, stored by the preferences plugin, set by each
// person in Your settings. Data only, shared by this plugin's own facets (`own.ts`: not another plugin's API).
// A preference no page has stored reads its default.
import { bool, type Preference } from "@earendil-works/pi-roam/v1";
import { pulsePlugin } from "./plugin.ts";

/** Blocked sessions pulse, toast and (if allowed) notify: a session with a request waiting on you — a question, an approval, a sign-in. */
export const BlockedPref = pulsePlugin.preference<boolean>("blocked", { version: 1, schema: bool(), default: true });

/** Finished sessions (a run ended with an unseen answer) toast and (if allowed) notify too. Off until asked: most finishes need no interruption. */
export const FinishedPref = pulsePlugin.preference<boolean>("finished", { version: 1, schema: bool(), default: false });

/** Alerts show as in-page toasts by the Inbox. Off: the pulsing icon (and browser notifications, if allowed) still say where to look. */
export const ToastsPref = pulsePlugin.preference<boolean>("toasts", { version: 1, schema: bool(), default: true });

/** Alerts also arrive as browser notifications while the tab is hidden or unfocused. Turning it on asks the browser's permission, in that press. */
export const BrowserPref = pulsePlugin.preference<boolean>("browser", { version: 1, schema: bool(), default: false });

/**
 * The same four preferences under their pre-rename names (`angel.pulse.*`), declared again only so their
 * stored rows stay readable for the one-time migration (web.tsx): same versions, schemas and defaults as
 * the replacements, and no settings row ever draws them. Plain declaration data under the old names (no
 * second maker: the plugin's name is read from its one `plugin(…)` call). Remove once every person has
 * migrated (the `MigratedPref` flag below).
 */
const legacyPreference = (short: string, defaultValue: boolean): Preference<boolean> => ({
	name: `angel.pulse.${short}`,
	version: 1,
	schema: bool(),
	default: defaultValue,
});
export const LegacyBlockedPref = legacyPreference("blocked", true);
export const LegacyFinishedPref = legacyPreference("finished", false);
export const LegacyToastsPref = legacyPreference("toasts", true);
export const LegacyBrowserPref = legacyPreference("browser", false);

/** Every legacy preference, for the server to contribute (so their rows read again). */
export const LegacyPulsePreferences = [LegacyBlockedPref, LegacyFinishedPref, LegacyToastsPref, LegacyBrowserPref];

/** Each current preference beside the legacy one it replaces, for the migration. */
export const PulseLegacyPairs: readonly (readonly [Preference<boolean>, Preference<boolean>])[] = [
	[BlockedPref, LegacyBlockedPref],
	[FinishedPref, LegacyFinishedPref],
	[ToastsPref, LegacyToastsPref],
	[BrowserPref, LegacyBrowserPref],
];

/**
 * Whether the legacy value should be copied over the current preference: only where the current one still
 * stands at its default (never chosen since the rename — the one state an effective read cannot tell from
 * an explicit choice of the default) and the legacy one was actually chosen (off its default). A current
 * choice off the default is the person's newer word and always stands.
 */
export function legacyCopy(current: boolean, legacy: boolean, defaultValue: boolean): boolean {
	return current === defaultValue && legacy !== defaultValue;
}

/**
 * Set once the legacy migration has run for a person (web.tsx): internal only, no settings row. Its stored
 * row exists so the migration runs exactly once, however many tabs or loads follow.
 */
export const MigratedPref = pulsePlugin.preference<boolean>("migrated", { version: 1, schema: bool(), default: false });

/** Every preference this plugin declares, for the server to contribute. */
export const PulsePreferences = [BlockedPref, FinishedPref, ToastsPref, BrowserPref, MigratedPref];

/**
 * Whether browser notifications actually fire here: the per-person preference (stored once, read in every
 * browser) *and* this browser's own Notification permission, granted in this browser. Permission is
 * per-browser, so a preference turned on elsewhere stays inert until this browser grants it — the row
 * shows that state instead of a misleading "on" (see web.tsx's BrowserRow).
 */
export function browserNotificationsActive(preferenceOn: boolean, permission: string): boolean {
	return preferenceOn && permission === "granted";
}
