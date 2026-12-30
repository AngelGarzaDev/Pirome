import { method, obj, str } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { handsFreePlugin } from "./plugin.ts";

// The settings shape. The key is stored only as an environment reference
// (for example "$MY_SPEECH_KEY"); the secret itself never lives here.
export const SpeechSettings = obj({
	sttUrl: str(),
	sttModel: str(),
	ttsUrl: str(),
	ttsModel: str(),
	ttsVoice: str(),
	apiKeyRef: str(),
});

/**
 * A hands-free turn note in a transcript: the plugin's own input telling the agent this turn was
 * dictated in hands-free mode (its text is `HANDS_FREE_TURN_NOTE` in own.server.ts). `at` is when
 * the server placed it. Data is typed by the kind and never checked at run time, so a changed shape
 * is a new entry kind.
 */
export const TurnNote = handsFreePlugin.entry<{ at: number }>("turn-note");

/**
 * The browser-storage key remembering hands-free is on, in this browser: persisted data another plugin
 * (GitHub's large approval buttons) reads to react, so the strings are the contract — they never change.
 */
export const HANDS_FREE_MODE_KEY = "pirome.hands-free:on";

/** The page event broadcast when the mode flips (see `HANDS_FREE_MODE_KEY`). */
export const HANDS_FREE_MODE_EVENT = "pirome-hands-free-mode";

// One configuration thing holds the service settings. Its state mirrors the
// settings so the settings page reads them as fields, and the manage tick
// (people only) carries the setter.
export const SpeechKind = handsFreePlugin.thing("speech", {
	version: 1,
	seed: { name: "Speech", input: {} },
	input: obj({}),
	state: {
		sttUrl: str(),
		sttModel: str(),
		ttsUrl: str(),
		ttsModel: str(),
		ttsVoice: str(),
		apiKeyRef: str(),
	},
	methods: {
		setSettings: method(SpeechSettings),
	},
	ticks: {
		manage: {
			label: messages.message("tickManage"),
			for: "people",
			gives: ["sttUrl", "sttModel", "ttsUrl", "ttsModel", "ttsVoice", "apiKeyRef", "setSettings"],
		},
	},
});
