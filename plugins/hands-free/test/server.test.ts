// The speech routes on a real server (`testServer`): a clip posted to the transcribe route reaches the
// configured speech-to-text service and its text comes back; a service that answers an error, or cannot be
// reached at all, answers with that reason in words (never a bare status the page can only call "try again").
import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, type TestServer, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SpeechKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let fake: Server;
let fakeUrl = "";
let fakeError = false;
let sawModel = "";

let t: TestServer;
let testedRoot = "";
let token = "";
let speechThing: ThingId;
let pi: WorkspaceId;

function startFake(): Promise<void> {
	fake = createServer((req, res) => {
		const chunks: Buffer[] = [];
		req.on("data", (chunk: Buffer) => chunks.push(chunk));
		req.on("end", () => {
			const body = Buffer.concat(chunks).toString("utf8");
			if (req.url?.includes("/audio/transcriptions")) {
				sawModel = body.includes("citrinet-asr") ? "citrinet-asr" : "";
				if (fakeError) {
					res.writeHead(400, { "Content-Type": "application/json" });
					res.end(JSON.stringify({ error: { message: "unsupported or unreadable audio", type: "proxy_error" } }));
				} else {
					res.writeHead(200, { "Content-Type": "application/json" });
					res.end(JSON.stringify({ text: "hello from fake" }));
				}
				return;
			}
			if (req.url?.includes("/audio/speech")) {
				if (fakeError) {
					res.writeHead(503, { "Content-Type": "application/json" });
					res.end(JSON.stringify({ error: { message: "model busy" } }));
				} else {
					res.writeHead(200, { "Content-Type": "audio/wav" });
					res.end(Buffer.from([1, 2, 3]));
				}
				return;
			}
			res.writeHead(404).end();
		});
	});
	return new Promise((resolve) => {
		fake.listen(0, "127.0.0.1", () => {
			const address = fake.address();
			assert.ok(address !== null && typeof address === "object");
			fakeUrl = `http://127.0.0.1:${address.port}/v1`;
			resolve();
		});
	});
}

/** A loopback port nothing listens on (bound once, then released), for the unreachable-service case. */
async function closedUrl(): Promise<string> {
	const server = createServer();
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const address = server.address();
	assert.ok(address !== null && typeof address === "object");
	const url = `http://127.0.0.1:${address.port}/v1`;
	await new Promise<void>((resolve) => server.close(() => resolve()));
	return url;
}

async function setSpeech(sttUrl: string, ttsUrl: string, apiKeyRef = ""): Promise<void> {
	const who = await owner(t, context);
	const client = await t.client(who, context);
	await client.root(async (ctx) => {
		const ref = await ctx.get(SpeechKind.contract, { workspace: pi, thing: speechThing });
		const setSettings = ref.setSettings;
		assert.ok(setSettings !== undefined, "the owner can set speech settings");
		await setSettings(
			{
				sttUrl,
				sttModel: "citrinet-asr",
				ttsUrl,
				ttsModel: "chatterbox-turbo",
				ttsVoice: "alloy",
				apiKeyRef,
			},
			ctx,
		);
	}, context);
}

beforeEach(async () => {
	fakeError = false;
	sawModel = "";
	await startFake();
	testedRoot = await mkdtemp(join(tmpdir(), "pirome-handsfree-test-"));
	await cp(ROOT, join(testedRoot, "hands-free"), { recursive: true, filter: (src) => !src.includes("node_modules") });
	t = await testServer({ plugins: [join(testedRoot, "hands-free")] }, context);
	const who = await owner(t, context);
	token = t.token(who);
	const things = await thingsStore(t.host, context);
	pi = things.pi;
	const places = await things.placesIn(pi, context);
	const speech = places.find((place) => place.kind.endsWith("hands-free.speech"));
	assert.ok(speech !== undefined, "the Speech thing is seeded in Pi");
	speechThing = speech.thing;
	await setSpeech(fakeUrl, fakeUrl);
});

afterEach(async () => {
	await t.close(context);
	await rm(testedRoot, { recursive: true, force: true });
	await new Promise<void>((resolve) => fake.close(() => resolve()));
});

async function postTranscribe(): Promise<Response> {
	return fetch(`http://127.0.0.1:${t.port}/x/pirome.hands-free/transcribe`, {
		method: "POST",
		headers: { Authorization: `Bearer ${token}` },
		body: new Blob([new Uint8Array([1, 2, 3])], { type: "audio/webm;codecs=opus" }),
	});
}

async function postSpeak(): Promise<Response> {
	return fetch(`http://127.0.0.1:${t.port}/x/pirome.hands-free/speak`, {
		method: "POST",
		headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
		body: JSON.stringify({ text: "Hello there." }),
	});
}

it("transcribes a posted clip through the configured service", async () => {
	const res = await postTranscribe();
	assert.equal(res.status, 200);
	assert.deepEqual(await res.json(), { text: "hello from fake" });
	assert.equal(sawModel, "citrinet-asr");
});

it("answers with the service's own error when transcription is refused upstream", async () => {
	fakeError = true;
	const res = await postTranscribe();
	assert.equal(res.status, 502);
	const body = await res.text();
	assert.match(body, /answered 400/);
	assert.match(body, /unsupported or unreadable audio/);
});

it("answers that the service cannot be reached when it is down", async () => {
	await setSpeech(await closedUrl(), fakeUrl);
	const res = await postTranscribe();
	assert.equal(res.status, 502);
	assert.match(await res.text(), /Could not reach the speech-to-text service/);
});

it("lets the page play read-aloud audio from blob URLs", async () => {
	const res = await fetch(`http://127.0.0.1:${t.port}/`, {
		headers: { Authorization: `Bearer ${token}` },
		redirect: "manual",
	});
	const policy = res.headers.get("content-security-policy") ?? "";
	assert.match(policy, /media-src[^;]*blob:/, `page CSP allows blob: media (got: ${policy.slice(0, 200)})`);
});

async function postDictatedTurn(body: unknown, signedIn = true): Promise<Response> {
	return fetch(`http://127.0.0.1:${t.port}/x/pirome.hands-free/dictate-turn`, {
		method: "POST",
		headers: {
			...(signedIn ? { Authorization: `Bearer ${token}` } : {}),
			"Content-Type": "application/json",
		},
		body: JSON.stringify(body),
	});
}

const DICTATED = { session: "s1", conversation: "1", text: "spoken words", requestId: "r1" };

it("refuses a dictated turn without a sign-in, like dictation itself", async () => {
	const res = await postDictatedTurn(DICTATED, false);
	assert.equal(res.status, 401);
});

it("rejects a dictated turn missing its session, text or request id", async () => {
	for (const body of [
		{ text: "spoken words", requestId: "r1" },
		{ session: "s1", requestId: "r1" },
		{ session: "s1", text: "   ", requestId: "r1" },
		{ session: "s1", text: "spoken words" },
	]) {
		const res = await postDictatedTurn(body);
		assert.equal(res.status, 400, JSON.stringify(body));
		assert.match(await res.text(), /could not be read/);
	}
});

it("answers a dictated turn for a session that is not there with the reason", async () => {
	const res = await postDictatedTurn({ ...DICTATED, session: "no-such-session" });
	assert.equal(res.status, 500);
	assert.match(await res.text(), /could not send that turn/);
});

it("speaks through the configured service, and names its error when refused", async () => {
	const ok = await postSpeak();
	assert.equal(ok.status, 200);
	assert.deepEqual([...new Uint8Array(await ok.arrayBuffer())], [1, 2, 3]);
	fakeError = true;
	const refused = await postSpeak();
	assert.equal(refused.status, 502);
	const body = await refused.text();
	assert.match(body, /answered 503/);
	assert.match(body, /model busy/);
});

it("answers that speech services are not set up yet when no URL is configured", async () => {
	await setSpeech("", fakeUrl);
	const res = await postTranscribe();
	assert.equal(res.status, 409);
	assert.match(await res.text(), /Set up speech services first/);
});

it("answers that the key is not set on the machine when its reference is unset", async () => {
	await setSpeech(fakeUrl, fakeUrl, "$PIROME_TEST_UNSET_KEY");
	const res = await postTranscribe();
	assert.equal(res.status, 500);
	assert.match(await res.text(), /not set on the machine/);
});

it("refuses dictation without a sign-in at admission", async () => {
	const res = await fetch(`http://127.0.0.1:${t.port}/x/pirome.hands-free/transcribe`, {
		method: "POST",
		body: new Blob([new Uint8Array([1, 2, 3])], { type: "audio/webm" }),
	});
	assert.equal(res.status, 401);
});
