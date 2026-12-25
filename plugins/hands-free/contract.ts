import { method, obj, opt, str } from "@earendil-works/pi-roam/v1";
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

/** The fields `setSettings` may replace: each row of the settings face writes only its own. */
export const SpeechSettingsPatch = obj({
	sttUrl: opt(str()),
	sttModel: opt(str()),
	ttsUrl: opt(str()),
	ttsModel: opt(str()),
	ttsVoice: opt(str()),
	apiKeyRef: opt(str()),
});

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
		setSettings: method(SpeechSettingsPatch),
	},
	ticks: {
		manage: {
			label: messages.message("tickManage"),
			for: "people",
			gives: ["sttUrl", "sttModel", "ttsUrl", "ttsModel", "ttsVoice", "apiKeyRef", "setSettings"],
		},
	},
});
