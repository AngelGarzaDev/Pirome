import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	buildSpeakRequest,
	buildTranscribeRequest,
	cleanSettings,
	DEFAULT_SETTINGS,
	endpointFor,
	pickRecordingMime,
	resolveSecretRef,
} from "../speech-client.ts";

describe("settings validation", () => {
	it("fills model and voice defaults and trims values", () => {
		const clean = cleanSettings({
			sttUrl: "  https://stt.example.com  ",
			sttModel: "",
			ttsUrl: "https://tts.example.com",
			ttsModel: "  ",
			ttsVoice: "",
			apiKeyRef: "  ",
		});
		assert.equal(clean.sttUrl, "https://stt.example.com");
		assert.equal(clean.sttModel, "whisper-1");
		assert.equal(clean.ttsModel, "tts-1");
		assert.equal(clean.ttsVoice, "alloy");
		assert.equal(clean.apiKeyRef, "");
	});

	it("rejects non-http service URLs", () => {
		assert.throws(() => cleanSettings({ ...DEFAULT_SETTINGS, sttUrl: "ftp://x.example" }), /http/);
	});

	it("rejects a literal API key and command references", () => {
		assert.throws(() => cleanSettings({ ...DEFAULT_SETTINGS, apiKeyRef: "hunter2" }), /environment reference/);
		assert.throws(() => cleanSettings({ ...DEFAULT_SETTINGS, apiKeyRef: "!echo hi" }), /environment reference/);
	});

	it("accepts an environment reference", () => {
		const clean = cleanSettings({
			...DEFAULT_SETTINGS,
			apiKeyRef: "$MY_KEY",
		});
		assert.equal(clean.apiKeyRef, "$MY_KEY");
	});
});

describe("secret references", () => {
	it("resolves $NAME from the server env only", () => {
		assert.equal(resolveSecretRef("$MY_KEY", { MY_KEY: "from-env" }), "from-env");
		assert.equal(resolveSecretRef("$NOPE", {}), undefined);
		assert.equal(resolveSecretRef("", { MY_KEY: "x" }), undefined);
	});
});

describe("endpoint joining", () => {
	it("joins base URL and path", () => {
		assert.equal(
			endpointFor("https://api.example.com/v1", "/audio/speech"),
			"https://api.example.com/v1/audio/speech",
		);
		assert.equal(
			endpointFor("https://api.example.com/v1/", "/audio/speech"),
			"https://api.example.com/v1/audio/speech",
		);
	});

	it("does not double-append a path already present", () => {
		assert.equal(
			endpointFor("https://api.example.com/v1/audio/speech", "/audio/speech"),
			"https://api.example.com/v1/audio/speech",
		);
	});
});

describe("request builders", () => {
	const settings = {
		...DEFAULT_SETTINGS,
		ttsUrl: "https://tts.example.com",
		ttsModel: "tts-1",
		ttsVoice: "alloy",
		sttUrl: "https://stt.example.com",
		sttModel: "whisper-1",
	};

	it("builds a speak request with auth only when a key is given", () => {
		const withKey = buildSpeakRequest(settings, "Hello.", "secret123");
		assert.equal(withKey.headers.Authorization, "Bearer secret123");
		assert.deepEqual(JSON.parse(withKey.body), {
			model: "tts-1",
			input: "Hello.",
			voice: "alloy",
			response_format: "mp3",
		});
		const without = buildSpeakRequest(settings, "Hello.");
		assert.ok(!("Authorization" in without.headers));
	});

	it("builds a transcribe form with file and model", () => {
		const built = buildTranscribeRequest(settings, new Uint8Array([1, 2, 3]), "audio/webm");
		assert.ok(built.url.endsWith("/audio/transcriptions"));
		assert.equal(built.form.get("model"), "whisper-1");
		const file = built.form.get("file") as File;
		assert.equal(file.name, "clip.webm");
		assert.equal(file.type, "audio/webm");
		assert.equal(file.size, 3);
		const mp4 = buildTranscribeRequest(settings, new Uint8Array([9]), "audio/mp4");
		assert.equal((mp4.form.get("file") as File).name, "clip.mp4");
	});
});

describe("recording mime choice", () => {
	it("picks the first supported candidate in order", () => {
		assert.equal(
			pickRecordingMime((m) => m === "audio/webm"),
			"audio/webm",
		);
		assert.equal(
			pickRecordingMime(() => false),
			"",
		);
		assert.equal(
			pickRecordingMime((m) => m.startsWith("audio/ogg")),
			"audio/ogg;codecs=opus",
		);
	});
});

describe("secret reference rejection", () => {
	it("rejects refs that are not plain dollar-name references", () => {
		assert.equal(resolveSecretRef("rawkey", { rawkey: "SECRET" }), undefined);
		assert.equal(resolveSecretRef("$" + "{MY}", { "{MY}": "SECRET" }), undefined);
		assert.equal(resolveSecretRef("$A-B", { "A-B": "SECRET", A: "SECRET" }), undefined);
	});
});

describe("transcribe request authorization", () => {
	it("sends the bearer key on transcription requests too", () => {
		const local = {
			sttUrl: "https://example.com/v1",
			sttModel: "whisper-1",
			ttsUrl: "https://example.com/v1",
			ttsModel: "tts-1",
			ttsVoice: "alloy",
			apiKeyRef: "",
		};
		const built = buildTranscribeRequest(local, new Uint8Array([1, 2, 3]), "audio/webm", "secret123");
		assert.equal(built.headers.Authorization, "Bearer secret123");
	});
});
