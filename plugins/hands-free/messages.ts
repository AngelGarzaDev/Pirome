import { handsFreePlugin } from "./plugin.ts";

// Tick labels and titles. Every locale must carry the same keys.
export const messages = handsFreePlugin.messages({
	en: {
		kindTitle: "Speech",
		tickManage: "Manage",
		sttUrl: "Speech-to-text URL",
		sttModel: "Speech-to-text model",
		ttsUrl: "Text-to-speech URL",
		ttsModel: "Text-to-speech model",
		ttsVoice: "Text-to-speech voice",
		apiKeyRef: "API key environment reference",
		apiKeyRefHint:
			"Services must speak the OpenAI-compatible speech APIs. For the key, enter only an environment reference like $MY_SPEECH_KEY — set that variable on the machine running Pi Roam; the key itself is never stored here. A key sent to an http:// service URL travels in plain text on your network — use https:// service URLs.",
		notSet: "Not set",
	},
	de: {
		kindTitle: "Sprache",
		tickManage: "Verwalten",
		sttUrl: "Sprache-zu-Text-URL",
		sttModel: "Sprache-zu-Text-Modell",
		ttsUrl: "Text-zu-Sprache-URL",
		ttsModel: "Text-zu-Sprache-Modell",
		ttsVoice: "Text-zu-Sprache-Stimme",
		apiKeyRef: "Umgebungsreferenz für den API-Schlüssel",
		apiKeyRefHint:
			"Die Dienste müssen die OpenAI-kompatiblen Speech-APIs sprechen. Geben Sie für den Schlüssel nur eine Umgebungsreferenz wie $MY_SPEECH_KEY ein — setzen Sie diese Variable auf der Maschine, auf der Pi Roam läuft; der Schlüssel selbst wird hier nie gespeichert. Ein Schlüssel an eine http://-URL wird im Klartext in Ihrem Netzwerk übertragen — verwenden Sie https://-URLs.",
		notSet: "Nicht festgelegt",
	},
});
