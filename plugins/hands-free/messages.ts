import { handsFreePlugin } from "./plugin.ts";

// Tick labels and titles. Every locale must carry the same keys.
export const messages = handsFreePlugin.messages({
	en: {
		kindTitle: "Speech",
		tickManage: "Manage",
	},
	de: {
		kindTitle: "Sprache",
		tickManage: "Verwalten",
	},
});
