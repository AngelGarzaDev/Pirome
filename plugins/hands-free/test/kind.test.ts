// The Speech kind's grants and persistence (`kindServer`): only a Manage holder (an Admin person) sees
// the settings fields or saves them; an Editor or Viewer gets neither; settings survive a reload.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { SpeechKind } from "../contract.ts";
import { handsFreePlugin } from "../plugin.ts";
import handsFreeServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof SpeechKind>;
beforeEach(async () => {
	k = await kindServer({ name: handsFreePlugin.name, root: ROOT, server: handsFreeServer }, SpeechKind, context);
});
afterEach(() => k.close());

const SETTINGS = {
	sttUrl: "https://stt.example.com/v1",
	sttModel: "whisper-1",
	ttsUrl: "https://tts.example.com/v1",
	ttsModel: "tts-1",
	ttsVoice: "alloy",
	apiKeyRef: "$MY_SPEECH_KEY",
};

it("lets a Manage holder save the settings and reads them back across a reload", async () => {
	const ann = await k.person("Ann");
	const speech = await k.thingIn(k.pi, "Speech");
	await k.role(k.pi, speech, { kind: "person", person: ann.person }, "admin");
	await k.holding(ann, k.pi, speech, async (ref, ctx) => {
		assert.ok(ref.setSettings !== undefined, "Manage gives setSettings");
		await ref.setSettings!(SETTINGS, ctx);
		const state = await until(ref.sttUrl!, (now) => now === SETTINGS.sttUrl, within("the saved URL", ctx));
		assert.equal(state, SETTINGS.sttUrl);
	});
	await k.reload();
	await k.holding(ann, k.pi, speech, async (ref, ctx) => {
		const state = await until(ref.sttUrl!, (now) => now !== "", within("the reloaded URL", ctx));
		assert.equal(state, SETTINGS.sttUrl);
	});
});

it("gives an Editor or a Viewer neither the fields nor the setter", async () => {
	const ann = await k.person("Ann");
	const speech = await k.thingIn(k.pi, "Speech");
	for (const role of ["editor", "viewer"] as const) {
		await k.role(k.pi, speech, { kind: "person", person: ann.person }, role);
		// No tick gives them the settings fields, so even holding the thing is refused (nothing given here).
		await refused(
			k.holding(ann, k.pi, speech, async () => {}),
			"forbidden",
			"notGiven",
		);
	}
});
