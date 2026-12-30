import {
	BACKGROUND_CONTEXT,
	type Ctx,
	contribute,
	defineFacet,
	type Host,
	invalid,
	method,
	type PersonId,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	Http,
	type HttpRequest,
	type HttpResponse,
	ServerRuntime,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { DictatedTurn, SpeechKind, SpeechSettings } from "./contract.ts";
import { messages } from "./messages.ts";
import { buildSpeakRequest, buildTranscribeRequest, HANDS_FREE_TURN_NOTE, resolveSecretRef } from "./own.server.ts";
import { cleanSettings, DEFAULT_SETTINGS, type SpeechSettingsValue, upstreamErrorText } from "./own.ts";
import { handsFreePlugin } from "./plugin.ts";

const SettingsDoc = handsFreePlugin.document("settings", {
	schema: SpeechSettings,
	version: 1,
	initial: () => ({ ...DEFAULT_SETTINGS }),
	persist: true,
	// One small value: a checkpoint each time keeps it a single row.
	checkpointWhen: () => true,
});

const VoiceStore = handsFreePlugin.local("store", {
	version: 1,
	params: {},
	members: {
		sttUrl: str(),
		sttModel: str(),
		ttsUrl: str(),
		ttsModel: str(),
		ttsVoice: str(),
		apiKeyRef: str(),
		setSettings: method(SpeechSettings),
	},
});

type SettingsReader = {
	sttUrl: { value: string };
	sttModel: { value: string };
	ttsUrl: { value: string };
	ttsModel: { value: string };
	ttsVoice: { value: string };
	apiKeyRef: { value: string };
};

const MAX_CLIP_BYTES = 25 * 1024 * 1024;
const MAX_SPEAK_BODY_BYTES = 64 * 1024;

async function readBody(request: HttpRequest, max: number): Promise<Uint8Array> {
	const parts: Uint8Array[] = [];
	let total = 0;
	for await (const chunk of request.body(max)) {
		const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
		total += bytes.length;
		if (total > max) throw new Error("request body too large");
		parts.push(bytes);
	}
	const out = new Uint8Array(total);
	let offset = 0;
	for (const part of parts) {
		out.set(part, offset);
		offset += part.length;
	}
	return out;
}

/** A server-side speech failure: logged where Pi Roam's log is read (never the audio or the key), and answered
 * with the reason in words, so the page can tell an unreachable service from a misconfigured one instead of
 * a bare "try again". */
function fail(status: number, message: string, what: string, error?: unknown): HttpResponse {
	reportError(what, error ?? new Error(message), BACKGROUND_CONTEXT);
	return { kind: "error", status, message };
}

function serviceHost(url: string): string {
	try {
		return new URL(url).host;
	} catch {
		return "";
	}
}

function isTimeout(error: unknown): boolean {
	return error instanceof Error && error.name === "TimeoutError";
}

function requestContentType(request: HttpRequest): string {
	return request.headers.get("content-type") ?? "audio/webm";
}

/** The settings whole, read live from the store at request time (never a cached copy). */
function settingsOf(speech: SettingsReader): SpeechSettingsValue {
	return {
		sttUrl: speech.sttUrl.value,
		sttModel: speech.sttModel.value,
		ttsUrl: speech.ttsUrl.value,
		ttsModel: speech.ttsModel.value,
		ttsVoice: speech.ttsVoice.value,
		apiKeyRef: speech.apiKeyRef.value,
	};
}

/** The upstream call's signal: the caller's abort (a disconnect, a stop) or the 60-second timeout, whichever first. */
function upstreamSignal(ctx: Ctx): AbortSignal {
	const timeout = AbortSignal.timeout(60_000);
	return ctx.abortSignal ? AbortSignal.any([ctx.abortSignal, timeout]) : timeout;
}

/** Bounds on what an upstream speech answer may bring home before it is read whole. */
const MAX_REPLY_TEXT_BYTES = 64 * 1024;
const MAX_TRANSCRIBE_REPLY_BYTES = 1024 * 1024;
const MAX_AUDIO_REPLY_BYTES = 25 * 1024 * 1024;

/**
 * Reads an upstream body whole, bounded: a declared length past `max`, or a streamed total past it, refuses
 * (a `RangeError`) instead of bringing the whole thing home first. Response fakes without a stream fall back
 * to `arrayBuffer()` and the same bound applied after.
 */
async function readUpstream(res: Response, max: number): Promise<Uint8Array> {
	const declared = Number(res.headers.get("content-length") ?? "");
	if (Number.isFinite(declared) && declared > max) throw new RangeError("upstream body too large");
	if (res.body === null) {
		const buf = new Uint8Array(await res.arrayBuffer());
		if (buf.length > max) throw new RangeError("upstream body too large");
		return buf;
	}
	const reader = res.body.getReader();
	const parts: Uint8Array[] = [];
	let total = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			total += value.length;
			if (total > max) throw new RangeError("upstream body too large");
			parts.push(value);
		}
	} catch (error) {
		void reader.cancel().catch(() => {});
		throw error;
	}
	const out = new Uint8Array(total);
	let offset = 0;
	for (const part of parts) {
		out.set(part, offset);
		offset += part.length;
	}
	return out;
}

/** An upstream error body's text, bounded (empty when it cannot be read or is past the bound). */
async function upstreamText(res: Response): Promise<string> {
	try {
		return new TextDecoder().decode(await readUpstream(res, MAX_REPLY_TEXT_BYTES));
	} catch {
		return "";
	}
}

async function transcribe(request: HttpRequest, speech: SettingsReader, ctx: Ctx): Promise<HttpResponse> {
	if (ctx.principal?.kind !== "person") {
		return { kind: "error", status: 403, message: "You must be signed in to dictate." };
	}
	const settings = settingsOf(speech);
	if (!settings.sttUrl) {
		return {
			kind: "error",
			status: 409,
			message: "Set up speech services first in Settings → Speech.",
		};
	}
	let audio: Uint8Array;
	try {
		audio = await readBody(request, MAX_CLIP_BYTES);
	} catch {
		return { kind: "error", status: 413, message: "That recording is too large — record a shorter clip." };
	}
	if (audio.length === 0) return { kind: "error", status: 400, message: "No audio was recorded." };
	const key = resolveSecretRef(settings.apiKeyRef, process.env);
	if (settings.apiKeyRef && !key) {
		return fail(
			500,
			"The speech API key is not set on the machine running Pi Roam — see Settings → Speech.",
			`hands-free: API key environment variable ${settings.apiKeyRef} is not set`,
		);
	}
	const contentType = requestContentType(request);
	let built: ReturnType<typeof buildTranscribeRequest>;
	try {
		built = buildTranscribeRequest(settings, audio, contentType, key);
	} catch (error) {
		return fail(
			500,
			"The speech-to-text settings are invalid — check Settings → Speech.",
			"hands-free: could not build the transcription request",
			error,
		);
	}
	const host = serviceHost(built.url);
	let res: Response;
	try {
		res = await fetch(built.url, {
			signal: upstreamSignal(ctx),
			method: "POST",
			headers: built.headers,
			body: built.form,
		});
	} catch (error) {
		if (isTimeout(error)) {
			return fail(
				504,
				`The speech-to-text service at ${host} took too long to answer.`,
				"hands-free: transcription timed out",
				error,
			);
		}
		return fail(
			502,
			`Could not reach the speech-to-text service at ${host} — check Settings → Speech and that the service is running.`,
			"hands-free: transcription service unreachable",
			error,
		);
	}
	if (!res.ok) {
		const excerpt = upstreamErrorText(await upstreamText(res));
		const head = [...audio.subarray(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
		return fail(
			502,
			`The speech-to-text service answered ${res.status}${excerpt ? `: ${excerpt}` : ""}.`,
			`hands-free: transcription service answered ${res.status}${excerpt ? ` (${excerpt})` : ""} (audio ${audio.length} bytes, ${contentType}, head ${head})`,
		);
	}
	let json: { text?: unknown };
	try {
		json = JSON.parse(new TextDecoder().decode(await readUpstream(res, MAX_TRANSCRIBE_REPLY_BYTES))) as {
			text?: unknown;
		};
	} catch (error) {
		return fail(
			502,
			"The speech-to-text service sent a reply Pi Roam could not read.",
			"hands-free: transcription reply was not JSON",
			error,
		);
	}
	const text = typeof json.text === "string" ? json.text.trim() : "";
	return { kind: "json", value: { text } };
}

async function speak(request: HttpRequest, speech: SettingsReader, ctx: Ctx): Promise<HttpResponse> {
	if (ctx.principal?.kind !== "person") {
		return { kind: "error", status: 403, message: "You must be signed in to hear replies read aloud." };
	}
	const settings = settingsOf(speech);
	if (!settings.ttsUrl) {
		return {
			kind: "error",
			status: 409,
			message: "Set up speech services first in Settings → Speech.",
		};
	}
	let text = "";
	try {
		const bytes = await readBody(request, MAX_SPEAK_BODY_BYTES);
		const parsed = JSON.parse(new TextDecoder().decode(bytes)) as { text?: unknown };
		text = typeof parsed.text === "string" ? parsed.text.trim() : "";
	} catch {
		return { kind: "error", status: 400, message: "That text could not be read aloud." };
	}
	if (!text || text.length > 4000)
		return { kind: "error", status: 400, message: "That text could not be read aloud." };
	const key = resolveSecretRef(settings.apiKeyRef, process.env);
	if (settings.apiKeyRef && !key) {
		return fail(
			500,
			"The speech API key is not set on the machine running Pi Roam — see Settings → Speech.",
			`hands-free: API key environment variable ${settings.apiKeyRef} is not set`,
		);
	}
	let built: ReturnType<typeof buildSpeakRequest>;
	try {
		built = buildSpeakRequest(settings, text, key);
	} catch (error) {
		return fail(
			500,
			"The text-to-speech settings are invalid — check Settings → Speech.",
			"hands-free: could not build the speech request",
			error,
		);
	}
	const host = serviceHost(built.url);
	let res: Response;
	try {
		res = await fetch(built.url, {
			signal: upstreamSignal(ctx),
			method: "POST",
			headers: built.headers,
			body: built.body,
		});
	} catch (error) {
		if (isTimeout(error)) {
			return fail(
				504,
				`The text-to-speech service at ${host} took too long to answer.`,
				"hands-free: speech timed out",
				error,
			);
		}
		return fail(
			502,
			`Could not reach the text-to-speech service at ${host} — check Settings → Speech and that the service is running.`,
			"hands-free: speech service unreachable",
			error,
		);
	}
	if (!res.ok) {
		const excerpt = upstreamErrorText(await upstreamText(res));
		return fail(
			502,
			`The text-to-speech service answered ${res.status}${excerpt ? `: ${excerpt}` : ""}.`,
			`hands-free: speech service answered ${res.status}${excerpt ? ` (${excerpt})` : ""}`,
		);
	}
	let buf: Uint8Array;
	try {
		buf = await readUpstream(res, MAX_AUDIO_REPLY_BYTES);
	} catch (error) {
		if (error instanceof RangeError) {
			return fail(
				502,
				"The text-to-speech service sent more audio than Pi Roam can play.",
				"hands-free: speech reply too large",
			);
		}
		return fail(
			502,
			"The text-to-speech service sent a reply Pi Roam could not read.",
			"hands-free: speech reply could not be read",
			error,
		);
	}
	const mime = res.headers.get("content-type")?.split(";")[0] || "audio/mpeg";
	return {
		kind: "bytes",
		mime,
		size: buf.length,
		read: async (offset: number, length: number) => buf.subarray(offset, offset + length),
	};
}

/**
 * Sends one dictated turn to its session's agent (`POST` from the page in place of the composer's
 * submit, for a detector-ended segment): the person's own input, authored by the signed-in
 * principal (never by anything the request claims), with the hands-free note appended to its text
 * and the person's words drawn cleanly by the `DictatedTurn` entry renderer. One input, one answer:
 * the note must ride inside the turn — as a separate steered input it earned a second, empty answer
 * whose read-aloud played over the real reply. When the conversation is working the turn waits
 * behind the run (`followUp`), as a submitted message would.
 */
async function dictatedTurn(
	request: HttpRequest,
	serverHost: Pick<Host<PiRoamPrincipal>, "root">,
	ctx: Ctx,
): Promise<HttpResponse> {
	const principal = ctx.principal;
	if (principal?.kind !== "person") {
		return { kind: "error", status: 403, message: "You must be signed in to dictate." };
	}
	let body: { session?: unknown; conversation?: unknown; text?: unknown; requestId?: unknown };
	try {
		const bytes = await readBody(request, 128 * 1024);
		body = JSON.parse(new TextDecoder().decode(bytes)) as typeof body;
	} catch {
		return { kind: "error", status: 400, message: "That dictated turn could not be read." };
	}
	const bounded = (value: unknown): string | null =>
		typeof value === "string" && value.length > 0 && value.length <= 200 ? value : null;
	const session = bounded(body.session);
	const requestId = bounded(body.requestId);
	const text =
		typeof body.text === "string" && body.text.trim().length > 0 && body.text.length <= 100_000
			? body.text.trim()
			: null;
	const conversation = bounded(body.conversation) ?? undefined;
	if (session === null || requestId === null || text === null) {
		return { kind: "error", status: 400, message: "That dictated turn could not be read." };
	}
	try {
		await serverHost.root(async (root) => {
			const control = await root.get(SessionControl, { session: session as SessionId });
			await control.send(
				{
					...(conversation === undefined ? {} : { conversation: conversation as ConversationKey }),
					text: `${text}\n\n${HANDS_FREE_TURN_NOTE}`,
					// Casts: the generic Principal types these fields as JsonValue; the person variant's are PersonId/string.
					author: { kind: "person", person: principal.person as PersonId, name: principal.name as string },
					entry: { kind: DictatedTurn.kind, data: { text, at: Date.now() } },
					requestId,
					whenBusy: "followUp",
				},
				root,
			);
		}, BACKGROUND_CONTEXT);
		return { kind: "json", value: { sent: true } };
	} catch (error) {
		return fail(500, "Hands-free could not send that turn.", "hands-free: dictated turn failed", error);
	}
}

export default defineFacet((host) => {
	host.serve(VoiceStore, (_params, self) => {
		const doc = self.document(SettingsDoc);
		return {
			sttUrl: self.derive([doc], ([value]) => value.sttUrl),
			sttModel: self.derive([doc], ([value]) => value.sttModel),
			ttsUrl: self.derive([doc], ([value]) => value.ttsUrl),
			ttsModel: self.derive([doc], ([value]) => value.ttsModel),
			ttsVoice: self.derive([doc], ([value]) => value.ttsVoice),
			apiKeyRef: self.derive([doc], ([value]) => value.apiKeyRef),
			setSettings: (value, ctx) =>
				self.tx(async (tx) => {
					const draft = await tx.draft(doc);
					let clean: SpeechSettingsValue;
					try {
						clean = cleanSettings(value);
					} catch (error) {
						const words = error instanceof Error ? error.message : String(error);
						throw invalid("args", `hands-free: ${words}`, { message: messages.message("settingsInvalid") });
					}
					Object.assign(draft, clean);
					return null;
				}, ctx),
		};
	});

	thingServer(host, SpeechKind, {
		implement: ({ self }) => {
			const speech = self.get(VoiceStore, {});
			return {
				sttUrl: () => speech.sttUrl,
				sttModel: () => speech.sttModel,
				ttsUrl: () => speech.ttsUrl,
				ttsModel: () => speech.ttsModel,
				ttsVoice: () => speech.ttsVoice,
				apiKeyRef: () => speech.apiKeyRef,
				setSettings: (value, ctx) => speech.setSettings(value, ctx),
			};
		},
	});

	contribute(host, handsFreePlugin.id("transcribe"), (self) => {
		const speech = self.get(VoiceStore, {});
		self.contribute(Http, {
			routes: {
				[`POST ${handsFreePlugin.route("transcribe")}`]: {
					handler: (request, ctx) => transcribe(request, speech, ctx),
				},
			},
		});
	});

	// Read-aloud plays the speak route's bytes from a blob URL in the page, which the baseline CSP's
	// media-src blocks (in Firefox, `media-src 'self'` does not cover blob:): a blob URL holds bytes the
	// page itself fetched, as the Files viewer's pictures do under its img-src blob: (files' page-media).
	contribute(host, handsFreePlugin.id("page-media"), (self) =>
		self.contribute(Http, { csp: { "media-src": ["blob:"] } }),
	);

	contribute(host, handsFreePlugin.id("dictate-turn"), (self) => {
		// The registry handle, read at each send (a cached host would keep an older generation's).
		const runtime = self.registry(ServerRuntime);
		self.contribute(Http, {
			routes: {
				[`POST ${handsFreePlugin.route("dictate-turn")}`]: {
					handler: (request, ctx) => dictatedTurn(request, runtime.value.host, ctx),
				},
			},
		});
	});

	contribute(host, handsFreePlugin.id("speak"), (self) => {
		const speech = self.get(VoiceStore, {});
		self.contribute(Http, {
			routes: {
				[`POST ${handsFreePlugin.route("speak")}`]: {
					handler: (request, ctx) => speak(request, speech, ctx),
				},
			},
		});
	});
});
