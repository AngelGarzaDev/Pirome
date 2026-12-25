// Pulse on the server: it declares the person's preferences (the preferences plugin stores and serves their
// values); everything else is the page's (web.tsx, rail.tsx) — no kind, no store of its own.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { PulsePreferences } from "./contract.ts";

export default defineFacet((_host, self) => {
	self.contribute(Preferences, PulsePreferences);
});
