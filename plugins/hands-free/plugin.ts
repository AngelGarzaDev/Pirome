// The plugin handle. Facets (server.ts, web.tsx) register against this
// name; the folder name and plugin.json "name" must match it.
import { plugin } from "@earendil-works/pi-roam/v1";

export const handsFreePlugin = plugin("pirome.hands-free");
