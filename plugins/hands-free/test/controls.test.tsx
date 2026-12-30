// Hands-free activation and the answer foot on page stand-ins (`/v1/testing/page`): one tap on
// Hands-free begins listening (the mic opens, Dictate reads Stop) with no second tap on Dictate;
// a page loading with hands-free remembered on does not open the mic by itself; and an answer foot
// draws the built-in foot with no Listen button in either mode. The mic and recorder are fakes
// counted by the test; nothing is transcribed or spoken here.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { Composer } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import type { AnswerFootProps, ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { AutoReadFoot, HandsFreeControls } from "../web.tsx";

class FakeRecorder {
	static isTypeSupported(): boolean {
		return true;
	}
	mimeType = "audio/webm";
	state = "inactive";
	ondataavailable: ((event: { data: Blob }) => void) | null = null;
	onerror: (() => void) | null = null;
	onstop: (() => void) | null = null;
	start(): void {
		this.state = "recording";
	}
	stop(): void {
		this.state = "inactive";
		this.onstop?.();
	}
}

/** A recorder that hands back one audio chunk when stopped, so a clip exists to transcribe. */
class EmittingRecorder extends FakeRecorder {
	override stop(): void {
		this.state = "inactive";
		this.ondataavailable?.({ data: new Blob(["clip"]) });
		this.onstop?.();
	}
}

let micCalls = 0;
let micConstraints: MediaStreamConstraints[] = [];
let page: PageStandIns | null = null;

function installFakeMic(): void {
	const stream = {
		getTracks: () => [{ stop: () => {} }],
	} as unknown as MediaStream;
	Object.assign(globalThis, { MediaRecorder: FakeRecorder });
	Object.defineProperty(globalThis.navigator, "mediaDevices", {
		configurable: true,
		value: {
			getUserMedia: async (constraints: MediaStreamConstraints) => {
				micCalls += 1;
				micConstraints.push(constraints);
				return stream;
			},
		},
	});
}

async function startPage(rememberedOn: boolean, storage: Record<string, string> = {}): Promise<PageStandIns> {
	micCalls = 0;
	micConstraints = [];
	page = await pageStandIns(
		{
			storage: {
				...(rememberedOn ? { "pirome.hands-free:on": "on" } : {}),
				...storage,
			},
		},
		context,
	);
	// After the stand-ins stand up: they install the page globals (navigator among them), so the fake
	// mic must land on the navigator the components will see.
	installFakeMic();
	return page;
}

afterEach(async () => {
	await page?.close(context);
	page = null;
});

/** Hands-free controls inside a composer, as production mounts them (DictateButton sends through the Root). */
function Shelled(props: ComposerButtonProps) {
	return (
		<Composer.Root onSubmit={() => {}} toText={() => ""}>
			<HandsFreeControls {...props} />
		</Composer.Root>
	);
}

function controls(
	inserted: string[],
	conversation: string | undefined = "1",
	session: string | undefined = "s1",
): ComposerButtonProps {
	return {
		where: {
			workspace: ids.workspace("pi"),
			...(session === undefined ? {} : { session: ids.session(session) }),
			...(conversation === undefined ? {} : { conversation: ids.conversation(conversation) }),
		},
		insert: (value) => {
			if (typeof value === "string") inserted.push(value);
		},
		focus: () => {},
	};
}

function BuiltInFoot() {
	return <span>built-in foot</span>;
}

function footProps(): AnswerFootProps {
	return {
		answer: { key: "a1", markdown: "Hello there." },
		time: null,
		quote: null,
		arrived: false,
		copy: null,
		quoteButton: null,
		timeNode: null,
		BuiltIn: BuiltInFoot,
	};
}

it("one tap on Hands-free begins listening, with no second tap on Dictate", async () => {
	const inserted: string[] = [];
	const p = await startPage(false);
	p.render(<Shelled {...controls(inserted)} />);
	installFakeMic();
	await p.screen.findByRole("button", { name: "Hands-free" });
	assert.equal(micCalls, 0);
	await p.user.click(await p.screen.findByRole("button", { name: "Hands-free" }));
	// Dictate is recording (it reads Stop), from that one tap alone. (Stand-ins replay the mount
	// under StrictMode, so the start effect runs twice there and the mic may open twice, the first
	// attempt superseded; a real page opens it once.)
	await p.screen.findByRole("button", { name: "Stop" });
	assert.ok(micCalls >= 1, "the mic opened from the toggle tap");
	assert.deepEqual(p.errors, []);
});

it("opens the mic with the browser's echo cancellation, noise suppression and gain control on", async () => {
	const inserted: string[] = [];
	const p = await startPage(false);
	p.render(<Shelled {...controls(inserted)} />);
	installFakeMic();
	await p.screen.findByRole("button", { name: "Hands-free" });
	await p.user.click(await p.screen.findByRole("button", { name: "Hands-free" }));
	await p.screen.findByRole("button", { name: "Stop" });
	// The capture asks for the browser's DSP (and mono) up front, in the constraints themselves, so
	// the recorder hears the cleaned signal — not the raw device stream.
	assert.ok(micConstraints.length >= 1);
	assert.deepEqual(micConstraints[0], {
		audio: {
			echoCancellation: true,
			noiseSuppression: true,
			autoGainControl: true,
			channelCount: { ideal: 1 },
		},
	});
	assert.deepEqual(p.errors, []);
});

/** A mic that hard-rejects every constrained attempt and only opens for plain audio. */
function installOverconstrainedMic(): void {
	const stream = {
		getTracks: () => [{ stop: () => {} }],
	} as unknown as MediaStream;
	Object.assign(globalThis, { MediaRecorder: FakeRecorder });
	Object.defineProperty(globalThis.navigator, "mediaDevices", {
		configurable: true,
		value: {
			getUserMedia: async (constraints: MediaStreamConstraints) => {
				micCalls += 1;
				micConstraints.push(constraints);
				if (constraints.audio !== true) {
					const error = new Error("cannot satisfy constraints");
					error.name = "OverconstrainedError";
					throw error;
				}
				return stream;
			},
		},
	});
}

it("steps down to plain audio when the browser rejects the DSP constraints", async () => {
	const inserted: string[] = [];
	const p = await startPage(false);
	p.render(<Shelled {...controls(inserted)} />);
	installOverconstrainedMic();
	await p.screen.findByRole("button", { name: "Hands-free" });
	await p.user.click(await p.screen.findByRole("button", { name: "Hands-free" }));
	// The constrained attempts are refused, plain audio opens the mic, and listening starts anyway:
	// a device that cannot honour a constraint must not lose the mic.
	await p.screen.findByRole("button", { name: "Stop" });
	assert.deepEqual(micConstraints.at(-1), { audio: true });
	assert.deepEqual(p.errors, []);
});

it("resumes listening when the same session remounts the composer", async () => {
	const inserted: string[] = [];
	const p = await startPage(false);
	p.render(<Shelled key="a" {...controls(inserted)} />);
	installFakeMic();
	await p.screen.findByRole("button", { name: "Hands-free" });
	await p.user.click(await p.screen.findByRole("button", { name: "Hands-free" }));
	await p.screen.findByRole("button", { name: "Stop" });
	const calls = micCalls;
	// A remount inside the same session (a tab reload, a replayed mount) with the mode remembered on:
	// listening resumes there instead of sitting idle under an "on" button.
	p.render(<Shelled key="b" {...controls(inserted)} />);
	// The old tree's Stop is still on screen until the remount commits: its idle Dictate is the sign.
	await p.screen.findByRole("button", { name: "Dictate" });
	await p.screen.findByRole("button", { name: "Stop" });
	assert.ok(micCalls > calls, "the remounted composer opened the mic again");
	assert.deepEqual(p.errors, []);
});

it("keeps hands-free when the first message creates the conversation", async () => {
	const inserted: string[] = [];
	const p = await startPage(false);
	// The composer before a session exists has no session (or conversation): turning hands-free on
	// there, then the first message creating the session and mounting its composer, is not a navigation.
	p.render(<Shelled key="new" {...controls(inserted, undefined, undefined)} />);
	installFakeMic();
	await p.screen.findByRole("button", { name: "Hands-free" });
	await p.user.click(await p.screen.findByRole("button", { name: "Hands-free" }));
	await p.screen.findByRole("button", { name: "Stop" });
	const calls = micCalls;
	p.render(<Shelled key="created" {...controls(inserted)} />);
	await p.screen.findByRole("button", { name: "Hands-free on" });
	const deadline = Date.now() + 5000;
	while (micCalls <= calls && Date.now() < deadline) await new Promise((r) => setTimeout(r, 25));
	await p.screen.findByRole("button", { name: "Stop" });
	assert.ok(micCalls > calls, "listening continued into the created session");
	assert.deepEqual(p.errors, []);
});

it("turns hands-free off when navigating to another session, and forgets it", async () => {
	const inserted: string[] = [];
	const p = await startPage(false);
	p.render(<Shelled key="a" {...controls(inserted)} />);
	installFakeMic();
	await p.screen.findByRole("button", { name: "Hands-free" });
	await p.user.click(await p.screen.findByRole("button", { name: "Hands-free" }));
	await p.screen.findByRole("button", { name: "Stop" });
	// A switch remounts the composer for the other session. Its main conversation carries the SAME key
	// as this session's ("1" — keys are per-session), so only the session id can tell the switch:
	// hands-free turns off there, Dictate gone.
	p.render(<Shelled key="b" {...controls(inserted, "1", "s2")} />);
	await p.screen.findByRole("button", { name: "Hands-free" });
	assert.equal(p.screen.queryByRole("button", { name: "Dictate" }), null);
	assert.equal(p.screen.queryByRole("button", { name: "Stop" }), null);
	// Coming back to the first session finds it still off: the setting was forgotten, not remembered.
	p.render(<Shelled key="c" {...controls(inserted)} />);
	await p.screen.findByRole("button", { name: "Hands-free" });
	assert.equal(p.screen.queryByRole("button", { name: "Dictate" }), null);
	assert.deepEqual(p.errors, []);
});

it("does not open a second mic when another pane remounts while one listens", async () => {
	const a: string[] = [];
	const b: string[] = [];
	const p = await startPage(false);
	p.render(
		<>
			<Shelled key="a" {...controls(a)} />
			<Shelled key="b" {...controls(b)} />
		</>,
	);
	installFakeMic();
	const [first] = await p.screen.findAllByRole("button", { name: "Hands-free" });
	await p.user.click(first!);
	await p.screen.findAllByRole("button", { name: "Stop" });
	assert.equal(p.screen.getAllByRole("button", { name: "Stop" }).length, 1);
	const calls = micCalls;
	// The second pane remounts with resume on while the first holds the mic: it says so, opens nothing.
	p.render(
		<>
			<Shelled key="a" {...controls(a)} />
			<Shelled key="b2" {...controls(b)} />
		</>,
	);
	const alert = await p.screen.findByRole("alert");
	assert.match(alert.textContent ?? "", /already listening in another pane/);
	assert.equal(micCalls, calls);
	assert.equal(p.screen.getAllByRole("button", { name: "Stop" }).length, 1);
	assert.deepEqual(p.errors, []);
});

it("loading into a different session than the owner starts with hands-free off", async () => {
	const inserted: string[] = [];
	// Hands-free was turned on in another session (its tag survived in this browser) and this page
	// loads straight into this session: off from the first render's settling, Dictate never appears.
	const p = await startPage(true, { "pirome.hands-free:session": "other-session" });
	p.render(<Shelled {...controls(inserted)} />);
	await p.screen.findByRole("button", { name: "Hands-free" });
	assert.equal(p.screen.queryByRole("button", { name: "Dictate" }), null);
	assert.equal(micCalls, 0);
	assert.deepEqual(p.errors, []);
});

it("loading with Hands-free remembered on does not start listening by itself", async () => {
	const inserted: string[] = [];
	const p = await startPage(true);
	p.render(<Shelled {...controls(inserted)} />);
	await p.screen.findByRole("button", { name: "Hands-free on" });
	await p.screen.findByRole("button", { name: "Dictate" });
	assert.equal(micCalls, 0);
	assert.deepEqual(p.errors, []);
});

it("sends the page's sign-in token on the transcription fetch, and inserts the text", async () => {
	const inserted: string[] = [];
	page = await pageStandIns({ storage: { [SIGN_IN_STORAGE]: "test-token" } }, context);
	const p = page;
	installFakeMic();
	Object.assign(globalThis, { MediaRecorder: EmittingRecorder });
	p.render(<Shelled {...controls(inserted)} />);
	await p.screen.findByRole("button", { name: "Hands-free" });
	await p.user.click(await p.screen.findByRole("button", { name: "Hands-free" }));
	await p.screen.findByRole("button", { name: "Stop" });
	// Stand in for the route: capture what the page sends and answer text, as the server would.
	let seenHeaders: Record<string, string> | undefined;
	const seenUrls: string[] = [];
	const realFetch = globalThis.fetch;
	Object.assign(globalThis, {
		fetch: async (url: unknown, init?: { headers?: Record<string, string> }) => {
			seenUrls.push(String(url));
			seenHeaders = init?.headers;
			return { ok: true, status: 200, json: async () => ({ text: "hello from fetch" }) };
		},
	});
	try {
		await p.user.click(await p.screen.findByRole("button", { name: "Stop" }));
		await p.screen.findByRole("button", { name: "Dictate" });
	} finally {
		Object.assign(globalThis, { fetch: realFetch });
	}
	// A plain fetch carries no sign-in and admission answers 401 before the route runs: the token must ride.
	assert.equal(seenHeaders?.Authorization, "Bearer test-token");
	assert.deepEqual(inserted, ["hello from fetch"]);
	// A manually stopped segment only inserts — it is not sent as its own input, so no such send goes out.
	assert.ok(
		seenUrls.every((url) => !url.includes("dictate-turn")),
		`unexpected dictated-turn send: ${JSON.stringify(seenUrls)}`,
	);
	assert.deepEqual(p.errors, []);
});

/** A loudness the test speaks in: the analyser fake fills its frame this many byte-steps from silence. */
class FakeAnalyser {
	static level = 0;
	fftSize = 512;
	getByteTimeDomainData(data: Uint8Array): void {
		data.fill(128 + Math.round(FakeAnalyser.level));
	}
}

class FakeAudioContext {
	createMediaStreamSource(): { connect: () => void } {
		return { connect: () => {} };
	}
	createAnalyser(): FakeAnalyser {
		return new FakeAnalyser();
	}
	resume(): Promise<void> {
		return Promise.resolve();
	}
	close(): Promise<void> {
		return Promise.resolve();
	}
}

/**
 * A recorder emitting a slice every 20ms while recording, as a timesliced MediaRecorder does. Its first
 * slice of each recording carries a HEADER marker, as a real container's first slice carries its
 * header: a segment assembled without it is exactly what a speech service cannot decode.
 */
class SegmentRecorder {
	static isTypeSupported(): boolean {
		return true;
	}
	mimeType = "audio/webm";
	state = "inactive";
	ondataavailable: ((event: { data: Blob }) => void) | null = null;
	onerror: (() => void) | null = null;
	onstop: (() => void) | null = null;
	#timer: ReturnType<typeof setInterval> | null = null;
	#emitted = 0;
	start(): void {
		this.state = "recording";
		this.#timer = setInterval(() => {
			this.#emitted += 1;
			this.ondataavailable?.({ data: new Blob([this.#emitted === 1 ? "HEADER" : "x"]) });
		}, 20);
	}
	stop(): void {
		if (this.#timer !== null) clearInterval(this.#timer);
		this.#timer = null;
		this.state = "inactive";
		this.onstop?.();
	}
}

async function untilInserted(inserted: string[], count: number): Promise<void> {
	const deadline = Date.now() + 8000;
	while (inserted.length < count && Date.now() < deadline) {
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
	assert.equal(inserted.length, count, `expected ${count} transcribed turns, got ${JSON.stringify(inserted)}`);
}

it("transcribes each utterance when the speaker stops, with no Stop tap", async () => {
	const inserted: string[] = [];
	const p = await startPage(false);
	installFakeMic();
	const prevRecorder = globalThis.MediaRecorder;
	const prevAudioContext = (globalThis as { AudioContext?: unknown }).AudioContext;
	Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
	let fetchCalls = 0;
	const bodies: string[] = [];
	const sentTexts: string[] = [];
	const realFetch = globalThis.fetch;
	Object.assign(globalThis, {
		fetch: async (url: unknown, init?: { body?: Blob | string }) => {
			// A detector-ended turn is sent as its own input through the server, not inserted/submitted.
			if (String(url).includes("dictate-turn")) {
				const parsed = JSON.parse(String(init?.body ?? "")) as { text?: unknown };
				sentTexts.push(typeof parsed.text === "string" ? parsed.text : "");
				return { ok: true, status: 200, json: async () => ({ sent: true }) };
			}
			bodies.push(init?.body instanceof Blob ? await init.body.text() : "");
			fetchCalls += 1;
			const text = `turn ${fetchCalls}`;
			return { ok: true, status: 200, json: async () => ({ text }) };
		},
	});
	let submits = 0;
	try {
		p.render(
			<Composer.Root
				toText={() => ""}
				onSubmit={() => {
					submits += 1;
				}}
			>
				<HandsFreeControls {...controls(inserted)} />
			</Composer.Root>,
		);
		installFakeMic();
		Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
		await p.screen.findByRole("button", { name: "Hands-free" });
		await p.user.click(await p.screen.findByRole("button", { name: "Hands-free" }));
		await p.screen.findByRole("button", { name: "Stop" });
		// Sit silent a while first: idle rotation must shed recorders without ever trimming a header.
		await new Promise((resolve) => setTimeout(resolve, 1500));
		// Two turns: speak (level up) then stop (level down) — each pause transcribes and sends.
		for (const expected of [1, 2]) {
			FakeAnalyser.level = 40;
			await new Promise((resolve) => setTimeout(resolve, 750));
			FakeAnalyser.level = 0;
			await untilInserted(sentTexts, expected);
		}
		assert.deepEqual(sentTexts, ["turn 1", "turn 2"]);
		assert.deepEqual(inserted, [], "detected turns are sent as their own input, never inserted");
		assert.equal(submits, 0, "the composer submit is not used for a detected turn");
		// Every segment sent must begin with its recorder's first slice — the container header.
		assert.equal(bodies.length, 2);
		assert.ok(
			bodies.every((body) => body.startsWith("HEADER")),
			`segments lost their header: ${JSON.stringify(bodies)}`,
		);
		assert.deepEqual(p.errors, []);
	} finally {
		FakeAnalyser.level = 0;
		Object.assign(globalThis, { fetch: realFetch });
		(globalThis as { AudioContext?: unknown }).AudioContext = prevAudioContext;
		Object.assign(globalThis, { MediaRecorder: prevRecorder });
	}
});

it("sends a dictated turn as its own input naming its session, conversation and text", async () => {
	const inserted: string[] = [];
	const p = await startPage(false);
	installFakeMic();
	const prevRecorder = globalThis.MediaRecorder;
	const prevAudioContext = (globalThis as { AudioContext?: unknown }).AudioContext;
	Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
	const realFetch = globalThis.fetch;
	const sent: {
		body: { session?: unknown; conversation?: unknown; text?: unknown; requestId?: unknown };
		headers?: Record<string, string>;
	}[] = [];
	let submits = 0;
	Object.assign(globalThis, {
		fetch: async (url: unknown, init?: { headers?: Record<string, string>; body?: unknown }) => {
			if (String(url).includes("dictate-turn")) {
				sent.push({
					body: JSON.parse(String(init?.body ?? "")) as (typeof sent)[number]["body"],
					headers: init?.headers,
				});
				return { ok: true, status: 200, json: async () => ({ sent: true }) };
			}
			return { ok: true, status: 200, json: async () => ({ text: "spoken turn" }) };
		},
	});
	try {
		p.render(
			<Composer.Root
				toText={() => ""}
				onSubmit={() => {
					submits += 1;
				}}
			>
				<HandsFreeControls {...controls(inserted)} />
			</Composer.Root>,
		);
		installFakeMic();
		Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
		await p.screen.findByRole("button", { name: "Hands-free" });
		await p.user.click(await p.screen.findByRole("button", { name: "Hands-free" }));
		await p.screen.findByRole("button", { name: "Stop" });
		FakeAnalyser.level = 40;
		await new Promise((resolve) => setTimeout(resolve, 750));
		FakeAnalyser.level = 0;
		const deadline = Date.now() + 8000;
		while (sent.length < 1 && Date.now() < deadline) {
			await new Promise((resolve) => setTimeout(resolve, 25));
		}
		// The turn went as its own input (the server appends the hands-free note to its text): the
		// composer was neither inserted into nor submitted for it.
		assert.equal(sent.length, 1);
		assert.deepEqual(inserted, []);
		assert.equal(submits, 0);
		assert.equal(sent[0]?.body.session, "s1");
		assert.equal(sent[0]?.body.conversation, "1");
		assert.equal(sent[0]?.body.text, "spoken turn");
		assert.ok(typeof sent[0]?.body.requestId === "string" && sent[0].body.requestId.length > 0);
		assert.equal(sent[0]?.headers?.["Content-Type"], "application/json");
		assert.deepEqual(p.errors, []);
	} finally {
		FakeAnalyser.level = 0;
		Object.assign(globalThis, { fetch: realFetch });
		(globalThis as { AudioContext?: unknown }).AudioContext = prevAudioContext;
		Object.assign(globalThis, { MediaRecorder: prevRecorder });
	}
});

it("inserts a dictated turn into the composer when sending it as its own input fails", async () => {
	const inserted: string[] = [];
	const p = await startPage(false);
	installFakeMic();
	const prevRecorder = globalThis.MediaRecorder;
	const prevAudioContext = (globalThis as { AudioContext?: unknown }).AudioContext;
	Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
	const realFetch = globalThis.fetch;
	Object.assign(globalThis, {
		fetch: async (url: unknown) => {
			if (String(url).includes("dictate-turn")) {
				return { ok: false, status: 500, json: async () => ({}) };
			}
			return { ok: true, status: 200, json: async () => ({ text: "spoken turn" }) };
		},
	});
	let submits = 0;
	try {
		p.render(
			<Composer.Root
				toText={() => ""}
				onSubmit={() => {
					submits += 1;
				}}
			>
				<HandsFreeControls {...controls(inserted)} />
			</Composer.Root>,
		);
		installFakeMic();
		Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
		await p.screen.findByRole("button", { name: "Hands-free" });
		await p.user.click(await p.screen.findByRole("button", { name: "Hands-free" }));
		await p.screen.findByRole("button", { name: "Stop" });
		FakeAnalyser.level = 40;
		await new Promise((resolve) => setTimeout(resolve, 750));
		FakeAnalyser.level = 0;
		// The send failed, so the words wait in the composer (inserted, not submitted) for a manual send.
		await untilInserted(inserted, 1);
		assert.deepEqual(inserted, ["spoken turn"]);
		assert.equal(submits, 0);
		assert.deepEqual(p.errors, []);
	} finally {
		FakeAnalyser.level = 0;
		Object.assign(globalThis, { fetch: realFetch });
		(globalThis as { AudioContext?: unknown }).AudioContext = prevAudioContext;
		Object.assign(globalThis, { MediaRecorder: prevRecorder });
	}
});

it("draws no Listen button on an answer foot while hands-free is off", async () => {
	const p = await startPage(false);
	p.render(<AutoReadFoot {...footProps()} />);
	await p.screen.findByText("built-in foot");
	assert.equal(p.screen.queryByRole("button", { name: /listen|stop|retry/i }), null);
	assert.deepEqual(p.errors, []);
});

/** Fetch/play ordering across a read-aloud, as the fakes observe it. */
let audioEvents: string[] = [];

/** A stand-in `Audio` that ends at once, and a speak route answering one fake clip per call. */
class FakeAudio {
	onended: (() => void) | null = null;
	onerror: ((event: unknown) => void) | null = null;
	play(): Promise<void> {
		audioEvents.push("play");
		queueMicrotask(() => this.onended?.());
		return Promise.resolve();
	}
	pause(): void {}
}

/** An `Audio` that stays playing until released, so a reply is genuinely in flight. */
class SlowAudio {
	static instances: SlowAudio[] = [];
	onended: (() => void) | null = null;
	onerror: ((event: unknown) => void) | null = null;
	paused = false;
	playing = false;
	constructor() {
		SlowAudio.instances.push(this);
	}
	play(): Promise<void> {
		this.playing = true;
		audioEvents.push("play");
		return Promise.resolve();
	}
	pause(): void {
		this.paused = true;
	}
	release(): void {
		this.onended?.();
	}
}

/** A mic whose track reports the echo cancellation it was asked for (barge-in's precondition). */
function installBargeMic(echoCancellation: boolean): void {
	const stream = {
		getTracks: () => [{ stop: () => {} }],
		getAudioTracks: () => [{ stop: () => {}, getSettings: () => ({ echoCancellation }) }],
	} as unknown as MediaStream;
	Object.assign(globalThis, { MediaRecorder: FakeRecorder });
	Object.defineProperty(globalThis.navigator, "mediaDevices", {
		configurable: true,
		value: {
			getUserMedia: async (constraints: MediaStreamConstraints) => {
				micCalls += 1;
				micConstraints.push(constraints);
				return stream;
			},
		},
	});
}

function stubSpeak(): { calls: () => number; restore: () => void } {
	audioEvents = [];
	let calls = 0;
	const realFetch = globalThis.fetch;
	const realAudio = globalThis.Audio;
	const realCreate = URL.createObjectURL;
	const realRevoke = URL.revokeObjectURL;
	Object.defineProperty(globalThis, "Audio", { configurable: true, writable: true, value: FakeAudio });
	Object.assign(globalThis, {
		fetch: async () => {
			calls += 1;
			audioEvents.push("fetch");
			return { ok: true, status: 200, blob: async () => new Blob(["audio"]) };
		},
	});
	URL.createObjectURL = () => "blob:fake";
	URL.revokeObjectURL = () => {};
	return {
		calls: () => calls,
		restore: () => {
			Object.assign(globalThis, { fetch: realFetch });
			Object.defineProperty(globalThis, "Audio", { configurable: true, writable: true, value: realAudio });
			URL.createObjectURL = realCreate;
			URL.revokeObjectURL = realRevoke;
		},
	};
}

it("reads a just-arrived answer aloud when hands-free is already on", async () => {
	const p = await startPage(true);
	const speak = stubSpeak();
	try {
		// The foot mounts at completion with arrived already true (written in while shown). Its own key:
		// answers already read in this page's life are never read twice, across tests too.
		p.render(<AutoReadFoot {...footProps()} arrived answer={{ key: "fresh-answer", markdown: "Hello there." }} />);
		await p.screen.findByText("built-in foot");
		const deadline = Date.now() + 5000;
		while (speak.calls() < 1 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 25));
		assert.equal(speak.calls(), 1);
		assert.equal(p.screen.queryByRole("alert"), null);
		assert.deepEqual(p.errors, []);
	} finally {
		speak.restore();
	}
});

it("starts fetching the next read-aloud chunk before the first clip can play", async () => {
	const p = await startPage(true);
	const speak = stubSpeak();
	try {
		// Two-plus chunks of plain sentences. The next chunk's fetch must begin up front (overlapping
		// the current clip's playback) rather than after it ends, so a slow local TTS generation does
		// not leave a silence between clips. (Stand-ins replay the mount and cancel the first play
		// attempt, so fetch ordering — both fetches started before any play — is what is observable.)
		const markdown = `${"One. ".repeat(200)}${"Two. ".repeat(200)}`;
		p.render(<AutoReadFoot {...footProps()} arrived answer={{ key: "prefetch-answer", markdown }} />);
		await p.screen.findByText("built-in foot");
		const deadline = Date.now() + 5000;
		while (audioEvents.length < 2 && Date.now() < deadline) {
			await new Promise((r) => setTimeout(r, 25));
		}
		assert.deepEqual(audioEvents.slice(0, 2), ["fetch", "fetch"], JSON.stringify(audioEvents));
		assert.equal(p.screen.queryByRole("alert"), null);
		assert.deepEqual(p.errors, []);
	} finally {
		speak.restore();
	}
});

it("does not read a historical answer aloud", async () => {
	const p = await startPage(true);
	const speak = stubSpeak();
	try {
		p.render(<AutoReadFoot {...footProps()} />);
		await p.screen.findByText("built-in foot");
		await new Promise((r) => setTimeout(r, 400));
		assert.equal(speak.calls(), 0);
		assert.deepEqual(p.errors, []);
	} finally {
		speak.restore();
	}
});

it("draws no Listen button on an answer foot while hands-free is on", async () => {
	const p = await startPage(true);
	p.render(<AutoReadFoot {...footProps()} />);
	await p.screen.findByText("built-in foot");
	assert.equal(p.screen.queryByRole("button", { name: /listen|stop|retry/i }), null);
	assert.deepEqual(p.errors, []);
});

it("aborts a hung transcription fetch when dictation unmounts", async () => {
	const inserted: string[] = [];
	const p = await startPage(false);
	installFakeMic();
	const prevRecorder = globalThis.MediaRecorder;
	const prevAudioContext = (globalThis as { AudioContext?: unknown }).AudioContext;
	Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
	const realFetch = globalThis.fetch;
	const signals: AbortSignal[] = [];
	Object.assign(globalThis, {
		fetch: async (_url: unknown, init?: { signal?: AbortSignal }) => {
			if (init?.signal) signals.push(init.signal);
			return new Promise((_resolve, reject) => {
				init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
			});
		},
	});
	try {
		p.render(
			<Composer.Root onSubmit={() => {}} toText={() => ""}>
				<HandsFreeControls {...controls(inserted)} />
			</Composer.Root>,
		);
		installFakeMic();
		Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
		await p.screen.findByRole("button", { name: "Hands-free" });
		await p.user.click(await p.screen.findByRole("button", { name: "Hands-free" }));
		await p.screen.findByRole("button", { name: "Stop" });
		await new Promise((resolve) => setTimeout(resolve, 1500));
		FakeAnalyser.level = 40;
		await new Promise((resolve) => setTimeout(resolve, 750));
		FakeAnalyser.level = 0;
		const deadline = Date.now() + 10000;
		while (signals.length === 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 25));
		assert.ok(signals.length > 0, "the transcription fetch began");
		const live = signals.at(-1)!;
		assert.equal(live.aborted, false);
		// Toggling hands-free off unmounts Dictate: its hung fetch is aborted, not left running.
		await p.user.click(await p.screen.findByRole("button", { name: "Hands-free on" }));
		while (!live.aborted && Date.now() < deadline) await new Promise((r) => setTimeout(r, 25));
		assert.equal(live.aborted, true, "unmount aborted the hung fetch");
	} finally {
		FakeAnalyser.level = 0;
		Object.assign(globalThis, { fetch: realFetch });
		(globalThis as { AudioContext?: unknown }).AudioContext = prevAudioContext;
		Object.assign(globalThis, { MediaRecorder: prevRecorder });
	}
});

it("keeps the filter while another pane on the same conversation stays, and restores rows when the last leaves", async () => {
	const inserted: string[] = [];
	const p = await startPage(true);
	const transcript = (
		<section data-transcript="1">
			<div data-row-key="work">
				<span>Working…</span>
			</div>
			<div data-row-key="user">
				<span data-transcript-user="">Hello</span>
			</div>
		</section>
	);
	const workRow = () => document.querySelector('[data-row-key="work"]') as HTMLElement | null;
	const untilDisplay = async (expected: string) => {
		const deadline = Date.now() + 5000;
		while (workRow()?.style.display !== expected && Date.now() < deadline) {
			await new Promise((r) => setTimeout(r, 25));
		}
		assert.equal(workRow()?.style.display, expected);
	};
	p.render(
		<>
			{transcript}
			<Shelled key="a" {...controls(inserted)} />
			<Shelled key="b" {...controls(inserted)} />
		</>,
	);
	await p.screen.findAllByRole("button", { name: "Hands-free on" });
	await untilDisplay("none");
	// One pane leaves: the other still filters this conversation, so rows stay hidden.
	p.render(
		<>
			{transcript}
			<Shelled key="a" {...controls(inserted)} />
		</>,
	);
	await new Promise((r) => setTimeout(r, 300));
	assert.equal(workRow()?.style.display, "none");
	// The last pane leaves: every row comes back.
	p.render(transcript);
	await untilDisplay("");
	assert.deepEqual(p.errors, []);
});

it("stops watching the transcript when the last pane unmounts", async () => {
	const inserted: string[] = [];
	const p = await startPage(true);
	const transcript = (
		<section data-transcript="1">
			<div data-row-key="work">
				<span>Working…</span>
			</div>
		</section>
	);
	const workRow = () => document.querySelector('[data-row-key="work"]') as HTMLElement | null;
	p.render(
		<>
			{transcript}
			<Shelled {...controls(inserted)} />
		</>,
	);
	await p.screen.findByRole("button", { name: "Hands-free on" });
	{
		const deadline = Date.now() + 5000;
		while (workRow()?.style.display !== "none" && Date.now() < deadline) {
			await new Promise((r) => setTimeout(r, 25));
		}
	}
	assert.equal(workRow()?.style.display, "none");
	// Last pane leaves (the transcript stays): rows restore, and later mutations — a new row arriving, a
	// status flip — no longer re-hide them: the observer is gone with the pane.
	p.render(transcript);
	await new Promise((r) => setTimeout(r, 100));
	assert.equal(workRow()?.style.display, "");
	const section = document.querySelector("section[data-transcript]")!;
	const late = document.createElement("div");
	late.setAttribute("data-row-key", "late");
	section.appendChild(late);
	section.setAttribute("data-status", "working");
	await new Promise((r) => setTimeout(r, 400));
	assert.equal(workRow()?.style.display, "", "no queued frame or observer re-hides rows after unmount");
	assert.deepEqual(p.errors, []);
});

it("clears a dictation failure alert when a later segment transcribes", async () => {
	const inserted: string[] = [];
	const p = await startPage(false);
	installFakeMic();
	const prevRecorder = globalThis.MediaRecorder;
	const prevAudioContext = (globalThis as { AudioContext?: unknown }).AudioContext;
	Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
	const realFetch = globalThis.fetch;
	let transcribeCalls = 0;
	const sent: { text?: unknown }[] = [];
	Object.assign(globalThis, {
		fetch: async (url: unknown, init?: { body?: unknown }) => {
			if (String(url).includes("dictate-turn")) {
				sent.push(JSON.parse(String(init?.body ?? "{}")) as { text?: unknown });
				return { ok: true, status: 200, json: async () => ({ sent: true }) };
			}
			transcribeCalls += 1;
			if (transcribeCalls === 1) {
				return { ok: false, status: 502, text: async () => "service down" };
			}
			return { ok: true, status: 200, json: async () => ({ text: "second turn" }) };
		},
	});
	try {
		p.render(
			<Composer.Root onSubmit={() => {}} toText={() => ""}>
				<HandsFreeControls {...controls(inserted)} />
			</Composer.Root>,
		);
		installFakeMic();
		Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
		await p.screen.findByRole("button", { name: "Hands-free" });
		await p.user.click(await p.screen.findByRole("button", { name: "Hands-free" }));
		await p.screen.findByRole("button", { name: "Stop" });
		await new Promise((resolve) => setTimeout(resolve, 1500));
		FakeAnalyser.level = 40;
		await new Promise((resolve) => setTimeout(resolve, 750));
		FakeAnalyser.level = 0;
		// The first segment fails upstream: its reason shows.
		{
			const deadline = Date.now() + 10000;
			while (p.screen.queryByText("service down") === null && Date.now() < deadline) {
				await new Promise((r) => setTimeout(r, 25));
			}
		}
		assert.ok(p.screen.queryByText("service down") !== null, "the failure reason shows");
		assert.ok(p.screen.queryByRole("alert") !== null);
		FakeAnalyser.level = 40;
		await new Promise((resolve) => setTimeout(resolve, 750));
		FakeAnalyser.level = 0;
		{
			const deadline = Date.now() + 10000;
			while (sent.length < 1 && Date.now() < deadline) {
				await new Promise((r) => setTimeout(r, 25));
			}
		}
		assert.equal(sent.length, 1);
		assert.equal(sent[0]?.text, "second turn");
		await new Promise((resolve) => setTimeout(resolve, 300));
		assert.equal(p.screen.queryByRole("alert"), null, "the stale failure alert is gone");
		assert.deepEqual(p.errors, []);
	} finally {
		FakeAnalyser.level = 0;
		Object.assign(globalThis, { fetch: realFetch });
		(globalThis as { AudioContext?: unknown }).AudioContext = prevAudioContext;
		Object.assign(globalThis, { MediaRecorder: prevRecorder });
	}
});

/** Barge-in rig: hands-free listening with a controllable analyser level, and a speak route whose
 * fetch stays in flight for a while (ignoring its signal) so the play attempt — and its registered
 * interrupt — stay alive through the level rise. (Stand-ins replay mounts and cancel mount-effect
 * playback itself, so what is observable is the recovery: barged speech transcribed and sent.) */
async function bargeRig(echoCancellation: boolean, transcribeText = "next turn") {
	const inserted: string[] = [];
	const p = await startPage(true);
	installBargeMic(echoCancellation);
	const prevRecorder = globalThis.MediaRecorder;
	const prevAudioContext = (globalThis as { AudioContext?: unknown }).AudioContext;
	const realFetch = globalThis.fetch;
	const realAudio = globalThis.Audio;
	const realCreate = URL.createObjectURL;
	const realRevoke = URL.revokeObjectURL;
	SlowAudio.instances = [];
	Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
	Object.defineProperty(globalThis, "Audio", { configurable: true, writable: true, value: SlowAudio });
	URL.createObjectURL = () => "blob:fake";
	URL.revokeObjectURL = () => {};
	const dictated: string[] = [];
	const transcribedBodies: string[] = [];
	let speakCalls = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let resolveSpeak: (() => void) | null = null;
	Object.assign(globalThis, {
		fetch: async (url: unknown, init?: { body?: unknown }) => {
			if (String(url).includes("speak")) {
				speakCalls += 1;
				return await new Promise((resolve) => {
					const done = () => resolve({ ok: true, status: 200, blob: async () => new Blob(["audio"]) });
					resolveSpeak = done;
					timer = setTimeout(done, 1200);
				});
			}
			if (String(url).includes("dictate-turn")) {
				const body = JSON.parse(String(init?.body ?? "{}")) as { text?: unknown };
				dictated.push(typeof body.text === "string" ? body.text : "");
				return { ok: true, status: 200, json: async () => ({ sent: true }) };
			}
			if (init?.body instanceof Blob) transcribedBodies.push(await init.body.text());
			return { ok: true, status: 200, json: async () => ({ text: transcribeText }) };
		},
	});
	const restore = () => {
		FakeAnalyser.level = 0;
		if (timer !== undefined) clearTimeout(timer);
		// Resolve (never abandon) the in-flight speak fetch: a forever-pending play attempt would
		// leave the module read-aloud count stuck for the next test in this file.
		resolveSpeak?.();
		Object.assign(globalThis, { fetch: realFetch });
		Object.defineProperty(globalThis, "Audio", { configurable: true, writable: true, value: realAudio });
		URL.createObjectURL = realCreate;
		URL.revokeObjectURL = realRevoke;
		(globalThis as { AudioContext?: unknown }).AudioContext = prevAudioContext;
		Object.assign(globalThis, { MediaRecorder: prevRecorder });
	};
	return { p, inserted, restore, dictated, transcribedBodies, speakCalls: () => speakCalls };
}

async function renderBargeFoot(p: PageStandIns, inserted: string[], answerKey: string): Promise<void> {
	p.render(
		<>
			<Composer.Root onSubmit={() => {}} toText={() => ""}>
				<HandsFreeControls {...controls(inserted)} />
			</Composer.Root>
			<AutoReadFoot
				key={answerKey}
				{...footProps()}
				arrived
				answer={{ key: answerKey, markdown: "Hello there, this is a reply that keeps playing." }}
			/>
		</>,
	);
}

it("barge-in: speech over a loading/playing reply is kept, transcribed and sent as the next turn", async () => {
	const rig = await bargeRig(true);
	const { p, inserted, restore } = rig;
	try {
		// Listening first, for several recorder slices, and only then does the reply start playing:
		// the barge buffer must still begin at this recorder's first slice (its header), not at
		// whenever playback happened to begin.
		p.render(
			// biome-ignore lint/complexity/noUselessFragments: the stand-in render tree differs without the fragment root (dropping it breaks this test)
			<>
				<Composer.Root onSubmit={() => {}} toText={() => ""}>
					<HandsFreeControls {...controls(inserted)} />
				</Composer.Root>
			</>,
		);
		installBargeMic(true);
		Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
		await p.screen.findByRole("button", { name: "Dictate" });
		await p.user.click(await p.screen.findByRole("button", { name: "Dictate" }));
		await p.screen.findByRole("button", { name: "Stop" });
		await new Promise((resolve) => setTimeout(resolve, 500));
		await renderBargeFoot(p, inserted, "barge-answer-1");
		installBargeMic(true);
		Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
		// Speak over the reply for a moment, then stop: the interrupt fires on the sustained speech,
		// the buffered slices become the segment, and the pause after ends it as a turn.
		FakeAnalyser.level = 40;
		await new Promise((resolve) => setTimeout(resolve, 800));
		FakeAnalyser.level = 0;
		const deadline = Date.now() + 8000;
		while (rig.dictated.length < 1 && Date.now() < deadline) {
			await new Promise((r) => setTimeout(r, 25));
		}
		assert.deepEqual(rig.dictated, ["next turn"]);
		// The recovered segment is this recorder's own audio from its first slice: the container
		// header must lead it, or the speech service receives an undecodable blob.
		assert.equal(rig.transcribedBodies.length, 1);
		assert.ok(
			rig.transcribedBodies[0]?.startsWith("HEADER"),
			`segment lost its header: ${JSON.stringify(rig.transcribedBodies)}`,
		);
		assert.deepEqual(p.errors, []);
	} finally {
		restore();
	}
});

it("barge-in held reply resumes when the barged speech transcribes to nothing", async () => {
	const rig = await bargeRig(true, "");
	const { p, inserted, restore } = rig;
	try {
		await renderBargeFoot(p, inserted, "barge-answer-3");
		installBargeMic(true);
		Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
		await p.screen.findByRole("button", { name: "Dictate" });
		await p.user.click(await p.screen.findByRole("button", { name: "Dictate" }));
		await p.screen.findByRole("button", { name: "Stop" });
		const callsBefore = rig.speakCalls();
		FakeAnalyser.level = 40;
		await new Promise((resolve) => setTimeout(resolve, 800));
		FakeAnalyser.level = 0;
		// The segment ends, transcribes to nothing, and the held reply resumes: a new speech fetch.
		const deadline = Date.now() + 8000;
		while (rig.speakCalls() <= callsBefore && Date.now() < deadline) {
			await new Promise((r) => setTimeout(r, 25));
		}
		assert.ok(rig.speakCalls() > callsBefore, `speakCalls=${rig.speakCalls()} before=${callsBefore}`);
		assert.deepEqual(rig.dictated, []);
		assert.deepEqual(p.errors, []);
	} finally {
		restore();
	}
});

it("barge-in stays off when echo cancellation did not apply (speech over a reply is dropped)", async () => {
	const rig = await bargeRig(false);
	const { p, inserted, restore } = rig;
	try {
		await renderBargeFoot(p, inserted, "barge-answer-2");
		installBargeMic(false);
		Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
		await p.screen.findByRole("button", { name: "Dictate" });
		await p.user.click(await p.screen.findByRole("button", { name: "Dictate" }));
		await p.screen.findByRole("button", { name: "Stop" });
		FakeAnalyser.level = 40;
		await new Promise((resolve) => setTimeout(resolve, 900));
		FakeAnalyser.level = 0;
		// Give any (wrongly) seeded segment its silence window to end in.
		await new Promise((resolve) => setTimeout(resolve, 2000));
		assert.deepEqual(rig.dictated, []);
		assert.deepEqual(p.errors, []);
	} finally {
		restore();
	}
});

it("dictating while the agent is still working suppresses the in-progress reply when it lands", async () => {
	const inserted: string[] = [];
	const p = await startPage(true);
	installFakeMic();
	const prevRecorder = globalThis.MediaRecorder;
	const prevAudioContext = (globalThis as { AudioContext?: unknown }).AudioContext;
	const realFetch = globalThis.fetch;
	const realAudio = globalThis.Audio;
	const realCreate = URL.createObjectURL;
	const realRevoke = URL.revokeObjectURL;
	Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
	Object.defineProperty(globalThis, "Audio", { configurable: true, writable: true, value: FakeAudio });
	URL.createObjectURL = () => "blob:fake";
	URL.revokeObjectURL = () => {};
	let speakCalls = 0;
	const dictated: string[] = [];
	Object.assign(globalThis, {
		fetch: async (url: unknown, init?: { body?: unknown }) => {
			if (String(url).includes("speak")) {
				speakCalls += 1;
				return { ok: true, status: 200, blob: async () => new Blob(["audio"]) };
			}
			if (String(url).includes("dictate-turn")) {
				const body = JSON.parse(String(init?.body ?? "{}")) as { text?: unknown };
				dictated.push(typeof body.text === "string" ? body.text : "");
				return { ok: true, status: 200, json: async () => ({ sent: true }) };
			}
			return { ok: true, status: 200, json: async () => ({ text: "second turn" }) };
		},
	});
	// The agent is still working on the previous reply: its live working line is on the transcript.
	const section = document.createElement("section");
	section.setAttribute("data-transcript", "1");
	section.innerHTML = '<div data-row-key="live"><span data-transcript-working="">Working…</span></div>';
	document.body.appendChild(section);
	try {
		p.render(
			<>
				<Composer.Root onSubmit={() => {}} toText={() => ""}>
					<HandsFreeControls {...controls(inserted)} />
				</Composer.Root>
			</>,
		);
		installFakeMic();
		Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
		await p.screen.findByRole("button", { name: "Dictate" });
		await p.user.click(await p.screen.findByRole("button", { name: "Dictate" }));
		await p.screen.findByRole("button", { name: "Stop" });
		FakeAnalyser.level = 40;
		await new Promise((resolve) => setTimeout(resolve, 750));
		FakeAnalyser.level = 0;
		const deadline = Date.now() + 8000;
		while (dictated.length < 1 && Date.now() < deadline) {
			await new Promise((r) => setTimeout(r, 25));
		}
		assert.deepEqual(dictated, ["second turn"]);
		// The in-progress reply lands next: overtaken, it must not speak.
		await renderBargeFoot(p, inserted, "overtaken-answer");
		await new Promise((resolve) => setTimeout(resolve, 600));
		assert.equal(speakCalls, 0, "the overtaken reply stood down");
		// The reply to the new turn speaks normally (the suppression was consumed by the first).
		await renderBargeFoot(p, inserted, "next-answer");
		const deadline2 = Date.now() + 5000;
		while (speakCalls < 1 && Date.now() < deadline2) {
			await new Promise((r) => setTimeout(r, 25));
		}
		assert.ok(speakCalls >= 1, "the next reply speaks");
		assert.deepEqual(p.errors, []);
	} finally {
		FakeAnalyser.level = 0;
		section.remove();
		Object.assign(globalThis, { fetch: realFetch });
		Object.defineProperty(globalThis, "Audio", { configurable: true, writable: true, value: realAudio });
		URL.createObjectURL = realCreate;
		URL.revokeObjectURL = realRevoke;
		(globalThis as { AudioContext?: unknown }).AudioContext = prevAudioContext;
		Object.assign(globalThis, { MediaRecorder: prevRecorder });
	}
});

it("an ordinary dictated turn (agent idle) does not suppress its own reply", async () => {
	const inserted: string[] = [];
	const p = await startPage(true);
	installFakeMic();
	const prevRecorder = globalThis.MediaRecorder;
	const prevAudioContext = (globalThis as { AudioContext?: unknown }).AudioContext;
	const realFetch = globalThis.fetch;
	const realAudio = globalThis.Audio;
	const realCreate = URL.createObjectURL;
	const realRevoke = URL.revokeObjectURL;
	Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
	Object.defineProperty(globalThis, "Audio", { configurable: true, writable: true, value: FakeAudio });
	URL.createObjectURL = () => "blob:fake";
	URL.revokeObjectURL = () => {};
	let speakCalls = 0;
	const dictated: string[] = [];
	Object.assign(globalThis, {
		fetch: async (url: unknown, init?: { body?: unknown }) => {
			if (String(url).includes("speak")) {
				speakCalls += 1;
				return { ok: true, status: 200, blob: async () => new Blob(["audio"]) };
			}
			if (String(url).includes("dictate-turn")) {
				const body = JSON.parse(String(init?.body ?? "{}")) as { text?: unknown };
				dictated.push(typeof body.text === "string" ? body.text : "");
				// Simulate this turn’s own run starting (working line drawn) before the send returns:
				// a send-time working check would false-positive here and suppress the reply.
				const own = document.createElement("section");
				own.setAttribute("data-transcript", "1");
				own.innerHTML = '<span data-transcript-working="">Working…</span>';
				document.body.appendChild(own);
				return { ok: true, status: 200, json: async () => ({ sent: true }) };
			}
			return { ok: true, status: 200, json: async () => ({ text: "ordinary turn" }) };
		},
	});
	try {
		p.render(
			<>
				<Composer.Root onSubmit={() => {}} toText={() => ""}>
					<HandsFreeControls {...controls(inserted)} />
				</Composer.Root>
			</>,
		);
		installFakeMic();
		Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
		await p.screen.findByRole("button", { name: "Dictate" });
		await p.user.click(await p.screen.findByRole("button", { name: "Dictate" }));
		await p.screen.findByRole("button", { name: "Stop" });
		FakeAnalyser.level = 40;
		await new Promise((resolve) => setTimeout(resolve, 750));
		FakeAnalyser.level = 0;
		const deadline = Date.now() + 8000;
		while (dictated.length < 1 && Date.now() < deadline) {
			await new Promise((r) => setTimeout(r, 25));
		}
		assert.deepEqual(dictated, ["ordinary turn"]);
		// No working row was present when the segment ended: the reply to this turn must speak.
		await renderBargeFoot(p, inserted, "ordinary-answer");
		const deadline2 = Date.now() + 5000;
		while (speakCalls < 1 && Date.now() < deadline2) {
			await new Promise((r) => setTimeout(r, 25));
		}
		assert.ok(speakCalls >= 1, "the reply to an ordinary dictated turn speaks");
		assert.deepEqual(p.errors, []);
	} finally {
		FakeAnalyser.level = 0;
		Object.assign(globalThis, { fetch: realFetch });
		Object.defineProperty(globalThis, "Audio", { configurable: true, writable: true, value: realAudio });
		URL.createObjectURL = realCreate;
		URL.revokeObjectURL = realRevoke;
		(globalThis as { AudioContext?: unknown }).AudioContext = prevAudioContext;
		Object.assign(globalThis, { MediaRecorder: prevRecorder });
	}
});

it("barging in early still suppresses when the previous run finishes mid-speech", async () => {
	const inserted: string[] = [];
	const p = await startPage(true);
	installFakeMic();
	const prevRecorder = globalThis.MediaRecorder;
	const prevAudioContext = (globalThis as { AudioContext?: unknown }).AudioContext;
	const realFetch = globalThis.fetch;
	const realAudio = globalThis.Audio;
	const realCreate = URL.createObjectURL;
	const realRevoke = URL.revokeObjectURL;
	Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
	Object.defineProperty(globalThis, "Audio", { configurable: true, writable: true, value: FakeAudio });
	URL.createObjectURL = () => "blob:fake";
	URL.revokeObjectURL = () => {};
	let speakCalls = 0;
	const dictated: string[] = [];
	Object.assign(globalThis, {
		fetch: async (url: unknown, init?: { body?: unknown }) => {
			if (String(url).includes("speak")) {
				speakCalls += 1;
				return { ok: true, status: 200, blob: async () => new Blob(["audio"]) };
			}
			if (String(url).includes("dictate-turn")) {
				const body = JSON.parse(String(init?.body ?? "{}")) as { text?: unknown };
				dictated.push(typeof body.text === "string" ? body.text : "");
				return { ok: true, status: 200, json: async () => ({ sent: true }) };
			}
			return { ok: true, status: 200, json: async () => ({ text: "early barge" }) };
		},
	});
	// The previous run is still going when the person starts talking over it…
	const section = document.createElement("section");
	section.setAttribute("data-transcript", "1");
	section.innerHTML = '<div data-row-key="live"><span data-transcript-working="">Working…</span></div>';
	document.body.appendChild(section);
	try {
		p.render(
			<>
				<Composer.Root onSubmit={() => {}} toText={() => ""}>
					<HandsFreeControls {...controls(inserted)} />
				</Composer.Root>
			</>,
		);
		installFakeMic();
		Object.assign(globalThis, { MediaRecorder: SegmentRecorder, AudioContext: FakeAudioContext });
		await p.screen.findByRole("button", { name: "Dictate" });
		await p.user.click(await p.screen.findByRole("button", { name: "Dictate" }));
		await p.screen.findByRole("button", { name: "Stop" });
		FakeAnalyser.level = 40;
		await new Promise((resolve) => setTimeout(resolve, 350));
		// …but the run finishes while he is still talking: the working line is gone before the
		// segment ends. The speech-start sample must still mark this as a barge.
		section.remove();
		await new Promise((resolve) => setTimeout(resolve, 450));
		FakeAnalyser.level = 0;
		const deadline = Date.now() + 8000;
		while (dictated.length < 1 && Date.now() < deadline) {
			await new Promise((r) => setTimeout(r, 25));
		}
		assert.deepEqual(dictated, ["early barge"]);
		await renderBargeFoot(p, inserted, "finished-mid-speech-answer");
		await new Promise((resolve) => setTimeout(resolve, 600));
		assert.equal(speakCalls, 0, "the overtaken reply stood down despite finishing mid-speech");
		assert.deepEqual(p.errors, []);
	} finally {
		FakeAnalyser.level = 0;
		section.remove();
		Object.assign(globalThis, { fetch: realFetch });
		Object.defineProperty(globalThis, "Audio", { configurable: true, writable: true, value: realAudio });
		URL.createObjectURL = realCreate;
		URL.revokeObjectURL = realRevoke;
		(globalThis as { AudioContext?: unknown }).AudioContext = prevAudioContext;
		Object.assign(globalThis, { MediaRecorder: prevRecorder });
	}
});
