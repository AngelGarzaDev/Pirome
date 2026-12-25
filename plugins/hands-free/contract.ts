import { bool, method, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { handsFreePlugin } from "./plugin.ts";

// The settings shape. The API key itself never lives here: v1 held only an environment reference
// (for example "$MY_SPEECH_KEY"); v2 stores the key in Pi's vault and mirrors only whether one is stored.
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
});

// One configuration thing holds the service settings. Its state mirrors the
// settings so the settings page reads them as fields, and the manage tick
// (people only) carries the setters: each field by itself, and the API key into the vault.
const SpeechKindV1 = handsFreePlugin.thing("speech", {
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

/**
 * Version 2: the API key lives in the vault, not an environment reference. `apiKeyRef` state goes (the
 * stored document keeps the field, unread, for its version; the server still honors it as a fallback),
 * `apiKeyStored` mirrors whether a key is vaulted, and Manage gains the two key methods.
 */
export const SpeechKind = SpeechKindV1.evolve((e) =>
	e
		.removeState("apiKeyRef")
		.addState("apiKeyStored", bool())
		.args("setSettings", SpeechSettingsPatch)
		.addMethod("setApiKey", obj({ key: str({ min: 1, max: 1_000 }) }), obj({}))
		.addMethod("clearApiKey", obj({}), obj({}))
		.changeTick("manage", {
			gives: [
				"sttUrl",
				"sttModel",
				"ttsUrl",
				"ttsModel",
				"ttsVoice",
				"apiKeyStored",
				"setSettings",
				"setApiKey",
				"clearApiKey",
			],
		}),
);
