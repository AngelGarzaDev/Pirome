// Pure speech helpers: settings validation, secret references, request
// builders, and text preparation. No Roam imports, so this file unit-tests
// on its own. Nothing here logs or returns a resolved secret value to a
// caller that displays it — request builders only place it in a header.

export type SpeechSettingsValue = {
	sttUrl: string;
	sttModel: string;
	ttsUrl: string;
	ttsModel: string;
	ttsVoice: string;
	apiKeyRef: string;
};

export const DEFAULT_SETTINGS: SpeechSettingsValue = {
	sttUrl: "",
	sttModel: "whisper-1",
	ttsUrl: "",
	ttsModel: "tts-1",
	ttsVoice: "alloy",
	apiKeyRef: "",
};

function trimmed(value: string | undefined): string {
	return (value ?? "").trim();
}

function checkUrl(url: string, label: string): void {
	if (!url) return;
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		throw new Error(`${label} must start with http:// or https://`);
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
		throw new Error(`${label} must start with http:// or https://`);
	}
}

export function cleanSettings(input: SpeechSettingsValue): SpeechSettingsValue {
	const sttUrl = trimmed(input.sttUrl);
	const ttsUrl = trimmed(input.ttsUrl);
	checkUrl(sttUrl, "Speech-to-text URL");
	checkUrl(ttsUrl, "Text-to-speech URL");
	const apiKeyRef = trimmed(input.apiKeyRef);
	if (apiKeyRef && !/^\$[A-Za-z_][A-Za-z0-9_]*$/.test(apiKeyRef)) {
		throw new Error("API key must be an environment reference like $MY_KEY — the key itself is never stored here.");
	}
	return {
		sttUrl,
		sttModel: trimmed(input.sttModel) || DEFAULT_SETTINGS.sttModel,
		ttsUrl,
		ttsModel: trimmed(input.ttsModel) || DEFAULT_SETTINGS.ttsModel,
		ttsVoice: trimmed(input.ttsVoice) || DEFAULT_SETTINGS.ttsVoice,
		apiKeyRef,
	};
}

// Resolve an environment reference ("$MY_KEY") against a server-side env
// map. Returns undefined for empty refs and for names that are not set.
// The resolved value must only ever go into an Authorization header.
export function resolveSecretRef(ref: string, env: Record<string, string | undefined>): string | undefined {
	const name = ref.trim();
	if (!/^\$[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return undefined;
	const value = env[name.slice(1)];
	return value ? value : undefined;
}

export function endpointFor(base: string, path: string): string {
	const trimmedBase = base.trim().replace(/\/+$/, "");
	return trimmedBase.endsWith(path) ? trimmedBase : trimmedBase + path;
}

function authHeaders(apiKey: string | undefined): Record<string, string> {
	return apiKey ? { Authorization: "Bearer " + apiKey } : {};
}

export function buildSpeakRequest(
	settings: SpeechSettingsValue,
	text: string,
	apiKey?: string,
): { url: string; headers: Record<string, string>; body: string } {
	return {
		url: endpointFor(settings.ttsUrl, "/audio/speech"),
		headers: { "Content-Type": "application/json", ...authHeaders(apiKey) },
		body: JSON.stringify({
			model: settings.ttsModel,
			input: text,
			voice: settings.ttsVoice || undefined,
			response_format: "mp3",
		}),
	};
}

export function filenameFor(contentType: string): string {
	const type = contentType.toLowerCase();
	if (type.includes("mp4")) return "clip.mp4";
	if (type.includes("ogg")) return "clip.ogg";
	if (type.includes("wav")) return "clip.wav";
	if (type.includes("mpeg") || type.includes("mp3")) return "clip.mp3";
	return "clip.webm";
}

export function buildTranscribeRequest(
	settings: SpeechSettingsValue,
	audio: Uint8Array,
	contentType: string,
	apiKey?: string,
): { url: string; headers: Record<string, string>; form: FormData } {
	const form = new FormData();
	form.append(
		"file",
		new Blob([new Uint8Array(audio)], { type: contentType || "audio/webm" }),
		filenameFor(contentType),
	);
	form.append("model", settings.sttModel);
	return {
		url: endpointFor(settings.sttUrl, "/audio/transcriptions"),
		headers: authHeaders(apiKey),
		form,
	};
}

/** The useful part of a speech service's error body: an OpenAI-style
 * `{error:{message}}` (or a plain-message body) flattened to one bounded line,
 * so a failure upstream can be shown to the signed-in person and logged
 * without handing them a wall of JSON. */
export function upstreamErrorText(body: string): string {
	const raw = body.trim();
	if (!raw) return "";
	let text = raw;
	try {
		const parsed = JSON.parse(raw) as {
			error?: { message?: unknown } | string;
			message?: unknown;
		};
		if (typeof parsed?.error === "string") text = parsed.error;
		else if (parsed?.error && typeof parsed.error.message === "string") text = parsed.error.message;
		else if (typeof parsed?.message === "string") text = parsed.message;
	} catch {
		// Not JSON: the body itself is the message.
	}
	const clean = text
		.replace(/\p{Cc}+/gu, " ")
		.replace(/\s+/g, " ")
		.trim();
	return clean.length > 200 ? clean.slice(0, 197).trimEnd() + "…" : clean;
}

/**
 * What the page tells the person when a speech route answers an error: the
 * server's own reason for the statuses the server sets (misconfigured,
 * unreachable, timed out, upstream answered), and a plain fallback for
 * anything else (a proxy's or the framework's bare status). `body` is the
 * error response's text.
 */
export function speechErrorText(what: "Transcription" | "Read-aloud", status: number, body: string): string {
	const detail = upstreamErrorText(body);
	if (status === 409) return "Set up speech services first in Settings → Speech.";
	if (status === 401) return "Your sign-in was not accepted — reload the page and sign in again.";
	if (status === 403) {
		return what === "Transcription"
			? "You must be signed in to dictate."
			: "You must be signed in to hear replies read aloud.";
	}
	if (status === 413) return detail || "That recording is too large — record a shorter clip.";
	if (status === 400) return detail || "No usable audio was recorded — please try again.";
	if (status === 500 || status === 502 || status === 504) {
		return detail || `${what} failed — please try again.`;
	}
	return `${what} failed (status ${status}) — please try again.`;
}

/**
 * The note each dictated turn carries to the agent, so it knows the person is speaking and listening
 * rather than typing and reading. Deliberately scoped to the final reply's shape: how the agent works
 * — investigation, tool use, intermediate updates, verification — is explicitly out of scope and must
 * stay exactly as it would otherwise. Placed as its own plugin input (never folded into the person's
 * words), and told not to reply to itself, since a steering note can also land after its turn ended.
 */
export const HANDS_FREE_TURN_NOTE =
	"Hands-free voice mode is on: the person dictates and listens instead of typing and reading. " +
	"Shape only your final reply to them for the ear — concise, plain sentences, no code blocks, tables " +
	"or long lists unless asked; point to files or links instead of pasting them. Change nothing else " +
	"about how you work: investigation, tool use, intermediate updates and verification stay exactly as " +
	"usual. Context only — do not reply to this note.";

/** A fresh id for one turn note, so a retried placement is taken once and two turns never share one. */
export function newNoteRequestId(): string {
	const uuid = (globalThis as { crypto?: Crypto }).crypto?.randomUUID?.();
	return uuid ?? `hands-free-note-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export type TurnNoteDelivery = "placed" | "dropped";

/**
 * Places the turn note into the run the person's dictated message just started. The note is steered
 * (`place` is the caller's `SessionControl.send` with `whenBusy: "steer"`), which only lands inside
 * that run while the conversation is working — steered at an idle conversation it would start a run
 * of its own and invite a reply to the note. So poll `working` until the run shows, then place at
 * once; if the run never shows (the submit failed, or its answer somehow already finished), drop the
 * note rather than place it late. A `working` failure (no such session) propagates to the caller.
 */
export async function deliverTurnNote(deps: {
	readonly working: () => Promise<boolean>;
	readonly place: () => Promise<void>;
	readonly sleep?: (ms: number) => Promise<void>;
	readonly attempts?: number;
	readonly intervalMs?: number;
}): Promise<TurnNoteDelivery> {
	const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
	const attempts = deps.attempts ?? 50;
	const intervalMs = deps.intervalMs ?? 200;
	for (let attempt = 0; attempt < attempts; attempt++) {
		if (await deps.working()) {
			await deps.place();
			return "placed";
		}
		if (attempt + 1 < attempts) await sleep(intervalMs);
	}
	return "dropped";
}

export type VadEvent = "none" | "started" | "ended" | "discarded";

/**
 * Endpointing for turn-based dictation: fed a loudness level (RMS, 0..1) per roughly 100ms frame, it
 * decides when an utterance has ended — enough speech, then a pause at least `silenceMs` — so the
 * segment can be transcribed without a stop tap. A blip shorter than `minSpeechMs` is discarded, not
 * ended, and a segment is capped at `maxSegmentMs` however long the speaking goes. Pure: no DOM, no
 * timers of its own (the caller supplies each frame's duration).
 */
export type VadOptions = {
	readonly threshold?: number;
	readonly silenceMs?: number;
	readonly minSpeechMs?: number;
	readonly maxSegmentMs?: number;
};

export class VadSegmenter {
	private active = false;
	private speech = 0;
	private silence = 0;
	private total = 0;
	private readonly opts: VadOptions;

	constructor(opts: VadOptions = {}) {
		this.opts = opts;
	}

	/** Whether speech has been detected in the segment currently being captured. */
	get speaking(): boolean {
		return this.active;
	}

	reset(): void {
		this.active = false;
		this.speech = 0;
		this.silence = 0;
		this.total = 0;
	}

	feed(level: number, dtMs: number): VadEvent {
		const threshold = this.opts.threshold ?? 0.02;
		const dt = Math.max(0, dtMs);
		if (!this.active) {
			if (level <= threshold) return "none";
			this.active = true;
			this.speech = dt;
			this.silence = 0;
			this.total = dt;
			return "started";
		}
		this.total += dt;
		if (level > threshold) {
			this.speech += dt;
			this.silence = 0;
		} else {
			this.silence += dt;
		}
		const silenceMs = this.opts.silenceMs ?? 800;
		if (this.silence >= silenceMs) {
			const ended = this.speech >= (this.opts.minSpeechMs ?? 500);
			this.reset();
			return ended ? "ended" : "discarded";
		}
		if (this.total >= (this.opts.maxSegmentMs ?? 60000)) {
			this.reset();
			return "ended";
		}
		return "none";
	}
}

const RECORDING_CANDIDATES = [
	"audio/webm;codecs=opus",
	"audio/webm",
	"audio/mp4",
	"audio/ogg;codecs=opus",
	"audio/ogg",
];

/**
 * Mic capture with the browser's own audio DSP switched on, as a ladder from most to least demanding.
 * Hands-free alternates listening and playing replies aloud on the same device, so the capture path
 * should clean the signal before the recorder and the loudness detector ever see it:
 *
 * - `echoCancellation` removes the loudspeakers' playback (our own read-aloud replies) leaking into
 *   the mic — the difference between turn-taking relying on dropping capture and the device itself
 *   subtracting the known playback.
 * - `noiseSuppression` removes stationary background (fans, HVAC) that would otherwise cost the
 *   speech service accuracy and could trip the silence detector.
 * - `autoGainControl` brings quiet or distant speech up to a consistent level, which helps both the
 *   speech service and the page's fixed-threshold loudness detector.
 * - `channelCount: { ideal: 1 }` asks for mono, what speech models expect, at half the data.
 *
 * The booleans are preferences, so a browser or device without a feature ignores it rather than
 * failing. The later rungs exist for browsers that hard-reject a constraint they cannot honour
 * (`OverconstrainedError`): echo cancellation is surrendered last, and plain audio finally always
 * opens the mic. Other failures (permission refused, no device) are not downgraded — the caller
 * stops on those instead of retrying.
 */
export function microphoneConstraintAttempts(): MediaStreamConstraints[] {
	return [
		{
			audio: {
				echoCancellation: true,
				noiseSuppression: true,
				autoGainControl: true,
				channelCount: { ideal: 1 },
			},
		},
		{ audio: { echoCancellation: true, noiseSuppression: true } },
		{ audio: { echoCancellation: true } },
		{ audio: true },
	];
}

/** Whether a `getUserMedia` failure is a rejected constraint (try the next, plainer attempt) rather
 * than a refusal or a missing device (retrying plainer would not help, and must not re-ask). */
export function isOverconstrainedError(error: unknown): boolean {
	return typeof error === "object" && error !== null && (error as { name?: unknown }).name === "OverconstrainedError";
}

export function pickRecordingMime(isSupported: (mime: string) => boolean): string {
	for (const candidate of RECORDING_CANDIDATES) {
		if (isSupported(candidate)) return candidate;
	}
	return "";
}

export function stripMarkdownForSpeech(markdown: string): string {
	return markdown
		.replace(/```[\s\S]*?```/g, " code ")
		.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/`([^`]*)`/g, "$1")
		.replace(/^#{1,6}\s+/gm, "")
		.replace(/^>\s?/gm, "")
		.replace(/^\s*(-{3,}|\*{3,}|_{3,})\s*$/gm, "")
		.replace(/\*\*([^*]+)\*\*/g, "$1")
		.replace(/__([^_]+)__/g, "$1")
		.replace(/\*([^*]+)\*/g, "$1")
		.replace(/\|/g, ", ")
		.replace(/\s+/g, " ")
		.trim();
}

export function chunkText(text: string, max = 800): string[] {
	const clean = text.trim();
	if (!clean) return [];
	const sentences: string[] = [];
	let start = 0;
	for (let i = 0; i < clean.length; i++) {
		const ch = clean[i];
		if (ch !== "." && ch !== "!" && ch !== "?") continue;
		if (
			ch === "." &&
			i > 0 &&
			i + 1 < clean.length &&
			clean[i - 1] >= "0" &&
			clean[i - 1] <= "9" &&
			clean[i + 1] >= "0" &&
			clean[i + 1] <= "9"
		) {
			continue;
		}
		let end = i + 1;
		while (end < clean.length && "\"'”’])".indexOf(clean[end]) >= 0) end++;
		const sentence = clean.slice(start, end).trim();
		if (sentence) sentences.push(sentence);
		start = end;
		while (start < clean.length && clean[start] === " ") start++;
	}
	const tail = clean.slice(start).trim();
	if (tail) sentences.push(tail);
	const chunks: string[] = [];
	let current = "";
	const pushCurrent = () => {
		if (current) {
			chunks.push(current);
			current = "";
		}
	};
	for (const raw of sentences) {
		let sentence = raw.trim();
		if (!sentence) continue;
		while (sentence.length > max) {
			pushCurrent();
			let cut = sentence.lastIndexOf(" ", max);
			if (cut <= 0) cut = max;
			chunks.push(sentence.slice(0, cut).trim());
			sentence = sentence.slice(cut).trim();
		}
		if (!sentence) continue;
		if (current && current.length + 1 + sentence.length > max) {
			pushCurrent();
			current = sentence;
		} else {
			current = current ? current + " " + sentence : sentence;
		}
	}
	pushCurrent();
	return chunks;
}

export function speechChunks(markdown: string, max = 800): string[] {
	return chunkText(stripMarkdownForSpeech(markdown), max);
}
