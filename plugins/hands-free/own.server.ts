// Hands-free's server-only speech helpers: secret references, the upstream request builders, and the
// dictated-turn note's placement. Nothing here reaches the page bundle (web.tsx imports own.ts and
// vad.ts only); request builders place a resolved secret only in an Authorization header.

import type { SpeechSettingsValue } from "./own.ts";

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
	return apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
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
