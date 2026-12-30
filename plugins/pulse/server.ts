// Pulse on the server: it declares the person's preferences (the preferences plugin stores and serves their
// values); everything else is the page's (web.tsx, rail.tsx) — no kind, no store of its own.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { LegacyPulsePreferences, PulsePreferences } from "./own.ts";

export default defineFacet((_host, self) => {
	// The legacy declarations ride along so their stored rows read again for the one-time migration
	// (web.tsx); they draw no settings row and nothing writes them.
	self.contribute(Preferences, [...PulsePreferences, ...LegacyPulsePreferences]);
});
