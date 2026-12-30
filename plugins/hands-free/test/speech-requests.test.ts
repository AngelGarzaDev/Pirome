import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { messages } from "../messages.ts";
import {
	buildSpeakRequest,
	buildTranscribeRequest,
	deliverTurnNote,
	endpointFor,
	HANDS_FREE_TURN_NOTE,
	resolveSecretRef,
} from "../own.server.ts";
import { cleanSettings, DEFAULT_SETTINGS, newNoteRequestId, speechErrorMessage, upstreamErrorText } from "../own.ts";
import { isOverconstrainedError, microphoneConstraintAttempts, pickRecordingMime, VadSegmenter } from "../vad.ts";

/** A speech failure as the page shows it: the catalog message rendered in English. */
function shown(what: "Transcription" | "Read-aloud", status: number, body: string): string {
	return messages.render(speechErrorMessage(what, status, body));
}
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

describe("upstream error text", () => {
	it("reads an OpenAI-style error message", () => {
		assert.equal(
			upstreamErrorText('{"error":{"message":"unsupported or unreadable audio","type":"proxy_error"}}'),
			"unsupported or unreadable audio",
		);
	});

	it("keeps a plain-text body, flattened to one line", () => {
		assert.equal(upstreamErrorText("  line one\nline\ttwo  "), "line one line two");
	});

	it("bounds a long message", () => {
		const text = upstreamErrorText("x".repeat(500));
		assert.equal(text.length, 198);
		assert.ok(text.endsWith("…"));
	});

	it("is empty for an empty body", () => {
		assert.equal(upstreamErrorText("  "), "");
	});
});

describe("speech error text for the page", () => {
	it("shows the server's reason on a speech failure", () => {
		assert.equal(
			shown(
				"Transcription",
				502,
				"Could not reach the speech-to-text service at 10.0.0.2:8093 — check Settings → Speech and that the service is running.",
			),
			"Could not reach the speech-to-text service at 10.0.0.2:8093 — check Settings → Speech and that the service is running.",
		);
	});

	it("names setup and sign-in instead of a proxy's bare words", () => {
		assert.equal(shown("Transcription", 409, "Conflict"), "Set up speech services first in Settings → Speech.");
		assert.equal(shown("Transcription", 403, "Forbidden"), "You must be signed in to dictate.");
		assert.equal(shown("Read-aloud", 403, "Forbidden"), "You must be signed in to hear replies read aloud.");
	});

	it("says the sign-in was refused on a 401", () => {
		assert.equal(
			shown("Transcription", 401, "Unauthorized"),
			"Your sign-in was not accepted — reload the page and sign in again.",
		);
	});

	it("falls back plainly when the server sent no reason", () => {
		assert.equal(shown("Transcription", 502, ""), "Transcription failed — please try again.");
		assert.equal(shown("Transcription", 400, ""), "No usable audio was recorded — please try again.");
		assert.equal(shown("Read-aloud", 404, ""), "Read-aloud failed (status 404) — please try again.");
	});
});

describe("utterance detector", () => {
	const SILENCE = 0;
	const VOICE = 0.3;
	const FRAME = 100;

	function feed(vad: VadSegmenter, level: number, frames: number): string[] {
		const events: string[] = [];
		for (let i = 0; i < frames; i++) events.push(vad.feed(level, FRAME));
		return events;
	}

	it("ends an utterance after speech and a pause, not before", () => {
		const vad = new VadSegmenter();
		assert.deepEqual(feed(vad, SILENCE, 5), ["none", "none", "none", "none", "none"]);
		assert.equal(vad.speaking, false);
		assert.equal(feed(vad, VOICE, 1)[0], "started");
		assert.equal(vad.speaking, true);
		assert.deepEqual(feed(vad, VOICE, 9), Array(9).fill("none"));
		// 700ms of pause is still inside the utterance; 800ms ends it.
		assert.deepEqual(feed(vad, SILENCE, 7), Array(7).fill("none"));
		assert.equal(vad.feed(SILENCE, FRAME), "ended");
		assert.equal(vad.speaking, false);
	});

	it("discards a blip too short to be speech", () => {
		const vad = new VadSegmenter();
		feed(vad, VOICE, 3); // 300ms < 500ms minimum
		const events = feed(vad, SILENCE, 8);
		assert.equal(events.at(-1), "discarded");
		assert.ok(!events.includes("ended"));
		assert.equal(vad.speaking, false);
	});

	it("ignores a pause shorter than the hangover mid-utterance", () => {
		const vad = new VadSegmenter();
		feed(vad, VOICE, 10);
		feed(vad, SILENCE, 3);
		assert.equal(vad.speaking, true);
		feed(vad, VOICE, 5);
		const events = feed(vad, SILENCE, 8);
		assert.equal(events.at(-1), "ended");
	});

	it("caps a segment however long the speaking goes", () => {
		const vad = new VadSegmenter({ maxSegmentMs: 2000 });
		feed(vad, VOICE, 19);
		assert.equal(vad.feed(VOICE, FRAME), "ended");
		assert.equal(vad.speaking, false);
	});

	it("treats the threshold itself as silence", () => {
		const vad = new VadSegmenter();
		assert.equal(vad.feed(0.02, FRAME), "none");
		assert.equal(vad.speaking, false);
	});
});

describe("microphone DSP constraints", () => {
	it("asks the browser for echo cancellation, noise suppression and gain control first", () => {
		assert.deepEqual(microphoneConstraintAttempts()[0], {
			audio: {
				echoCancellation: true,
				noiseSuppression: true,
				autoGainControl: true,
				channelCount: { ideal: 1 },
			},
		});
	});

	it("steps down to plainer audio, surrendering echo cancellation last", () => {
		const attempts = microphoneConstraintAttempts();
		assert.deepEqual(attempts.at(-2), { audio: { echoCancellation: true } });
		assert.deepEqual(attempts.at(-1), { audio: true });
	});

	it("recognizes only an over-constraint rejection as downgradable", () => {
		const rejected = new Error("cannot satisfy");
		rejected.name = "OverconstrainedError";
		assert.equal(isOverconstrainedError(rejected), true);
		assert.equal(isOverconstrainedError(new Error("denied")), false);
		assert.equal(isOverconstrainedError(null), false);
		assert.equal(isOverconstrainedError("OverconstrainedError"), false);
	});
});

describe("hands-free turn note", () => {
	it("scopes itself to the final reply and leaves how the agent works alone", () => {
		assert.match(HANDS_FREE_TURN_NOTE, /Hands-free voice mode is on/);
		assert.match(HANDS_FREE_TURN_NOTE, /Shape only your final reply/);
		assert.match(HANDS_FREE_TURN_NOTE, /Change nothing else about how you work/);
		assert.match(
			HANDS_FREE_TURN_NOTE,
			/investigation, tool use, intermediate updates and verification stay exactly as/,
		);
		assert.match(HANDS_FREE_TURN_NOTE, /do not reply to this note/);
	});

	it("mints a distinct request id per note", () => {
		const a = newNoteRequestId();
		const b = newNoteRequestId();
		assert.ok(a.length > 0);
		assert.notEqual(a, b);
	});

	it("places the note once the run shows working", async () => {
		let checks = 0;
		let placed = 0;
		const slept: number[] = [];
		const delivery = await deliverTurnNote({
			working: async () => {
				checks += 1;
				return checks >= 3;
			},
			place: async () => {
				placed += 1;
			},
			sleep: async (ms) => {
				slept.push(ms);
			},
			attempts: 10,
			intervalMs: 7,
		});
		assert.equal(delivery, "placed");
		assert.equal(placed, 1);
		assert.deepEqual(slept, [7, 7]);
	});

	it("places at once when the run is already working, with no wait", async () => {
		let slept = 0;
		const delivery = await deliverTurnNote({
			working: async () => true,
			place: async () => {},
			sleep: async () => {
				slept += 1;
			},
		});
		assert.equal(delivery, "placed");
		assert.equal(slept, 0);
	});

	it("drops the note rather than place it into an idle conversation", async () => {
		let placed = 0;
		const delivery = await deliverTurnNote({
			working: async () => false,
			place: async () => {
				placed += 1;
			},
			sleep: async () => {},
			attempts: 3,
			intervalMs: 1,
		});
		assert.equal(delivery, "dropped");
		assert.equal(placed, 0);
	});

	it("propagates a working-check failure instead of dropping silently", async () => {
		await assert.rejects(
			deliverTurnNote({
				working: async () => {
					throw new Error("no such session");
				},
				place: async () => {},
				sleep: async () => {},
			}),
			/no such session/,
		);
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
