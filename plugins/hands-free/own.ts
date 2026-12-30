// Hands-free's shared page/server helpers: the settings shape's defaults and validation, the texts a
// speech failure shows, and read-aloud's text preparation. No server-only code (that is own.server.ts)
// and no page code (that is web.tsx); the detector and mic ladder live in vad.ts. Nothing here logs or
// returns a resolved secret value to a caller that displays it.

import type { Static } from "@earendil-works/pi-roam/v1";
import type { SpeechSettings } from "./contract.ts";
import { messages } from "./messages.ts";

/** The settings whole, as the contract's schema types them (one definition, used by every facet). */
export type SpeechSettingsValue = Static<typeof SpeechSettings>;

export const DEFAULT_SETTINGS: SpeechSettingsValue = {
	sttUrl: "",
	sttModel: "whisper-1",
	ttsUrl: "",
	ttsModel: "tts-1",
	ttsVoice: "alloy",
	apiKeyRef: "",
};

/**
 * A settings problem with the field it belongs to (its `message` is the English log/agent text; the
 * settings form renders the catalog's words for the field, the server wraps any problem in one refusal).
 */
export class SettingsProblem extends Error {
	readonly field: "sttUrl" | "ttsUrl" | "apiKeyRef";
	constructor(field: SettingsProblem["field"], message: string) {
		super(message);
		this.field = field;
	}
}

function trimmed(value: string | undefined): string {
	return (value ?? "").trim();
}

function checkUrl(url: string, label: string, field: SettingsProblem["field"]): void {
	if (!url) return;
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		throw new SettingsProblem(field, `${label} must start with http:// or https://`);
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
		throw new SettingsProblem(field, `${label} must start with http:// or https://`);
	}
}

export function cleanSettings(input: SpeechSettingsValue): SpeechSettingsValue {
	const sttUrl = trimmed(input.sttUrl);
	const ttsUrl = trimmed(input.ttsUrl);
	checkUrl(sttUrl, "Speech-to-text URL", "sttUrl");
	checkUrl(ttsUrl, "Text-to-speech URL", "ttsUrl");
	const apiKeyRef = trimmed(input.apiKeyRef);
	if (apiKeyRef && !/^\$[A-Za-z_][A-Za-z0-9_]*$/.test(apiKeyRef)) {
		throw new SettingsProblem(
			"apiKeyRef",
			"API key must be an environment reference like $MY_KEY — the key itself is never stored here.",
		);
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
	return clean.length > 200 ? `${clean.slice(0, 197).trimEnd()}…` : clean;
}

/**
 * What the page tells the person when a speech route answers an error, as catalog message data (the page
 * renders it): the server's own reason for the statuses the server sets (misconfigured, unreachable,
 * timed out, upstream answered), and a plain fallback for anything else (a proxy's or the framework's
 * bare status). `body` is the error response's text.
 */
export function speechErrorMessage(what: "Transcription" | "Read-aloud", status: number, body: string) {
	const detail = upstreamErrorText(body);
	if (status === 409) return messages.message("setupFirst");
	if (status === 401) return messages.message("signInRejected");
	if (status === 403) return messages.message(what === "Transcription" ? "mustDictate" : "mustHear");
	if (status === 413) return messages.message("clipTooLarge", detail);
	if (status === 400) return messages.message("noUsableAudio", detail);
	if (status === 500 || status === 502 || status === 504) {
		return messages.message(what === "Transcription" ? "transcriptionFailed" : "readAloudFailed", detail);
	}
	return messages.message(what === "Transcription" ? "transcriptionFailedStatus" : "readAloudFailedStatus", status);
}

/** A fresh id for one turn note, so a retried placement is taken once and two turns never share one. */
export function newNoteRequestId(): string {
	const uuid = (globalThis as { crypto?: Crypto }).crypto?.randomUUID?.();
	return uuid ?? `hands-free-note-${Date.now()}-${Math.random().toString(36).slice(2)}`;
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

/**
 * Chunk ceiling, sized by measured synthesis latency (about 13 ms per character on Angel's
 * chatterbox-turbo): 800 characters took ~10 s to synthesize, so a reply started with ten
 * seconds of silence. At 300 the first clip is ready in ~3-4 s and later clips synthesize
 * faster than they play, which the two-deep prefetch in the foot relies on.
 */
export function chunkText(text: string, max = 300): string[] {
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
			current = current ? `${current} ${sentence}` : sentence;
		}
	}
	pushCurrent();
	return chunks;
}

export function speechChunks(markdown: string, max = 300): string[] {
	return chunkText(stripMarkdownForSpeech(markdown), max);
}
