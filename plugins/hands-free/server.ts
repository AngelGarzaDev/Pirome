import {
	bool,
	type Ctx,
	contribute,
	defineFacet,
	invalid,
	method,
	nul,
	obj,
	type Principal,
	str,
	ThingId,
	union,
} from "@earendil-works/pi-roam/v1";
import { Http, type HttpResponse, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Secrets, valueUnavailable, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { SpeechKind, SpeechSettings, SpeechSettingsPatch } from "./contract.ts";
import { messages } from "./messages.ts";
import { handsFreePlugin } from "./plugin.ts";
import {
	buildSpeakRequest,
	buildTranscribeRequest,
	cleanSettings,
	DEFAULT_SETTINGS,
	resolveSecretRef,
	type SpeechSettingsValue,
} from "./speech-client.ts";

const SettingsDoc = handsFreePlugin.document("settings", {
	schema: SpeechSettings,
	version: 1,
	initial: () => ({ ...DEFAULT_SETTINGS }),
	persist: true,
	checkpointWhen: () => true,
});

/** The vaulted API key's reference: its opaque vault token and the thing it is bound to (never the key). */
const KeyDoc = handsFreePlugin.document("api-key", {
	schema: obj({ token: str(), thing: str() }),
	version: 1,
	initial: () => ({ token: "", thing: "" }),
	persist: true,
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
		apiKeyStored: bool(),
		setSettings: method(SpeechSettingsPatch),
		setApiKey: method(obj({ thing: ThingId, key: str({ min: 1, max: 1_000 }) }), obj({})),
		clearApiKey: method(obj({ thing: ThingId }), obj({})),
		resolveKey: method(obj({}), union([str(), nul()])),
	},
});

type SettingsReader = {
	sttUrl: { value: string };
	sttModel: { value: string };
	ttsUrl: { value: string };
	ttsModel: { value: string };
	ttsVoice: { value: string };
	apiKeyStored: { value: boolean };
	resolveKey: (args: Record<string, never>, ctx: Ctx<Principal>) => Promise<string | null>;
};

const MAX_CLIP_BYTES = 25 * 1024 * 1024;
const MAX_SPEAK_BODY_BYTES = 64 * 1024;

async function readBody(
	request: { body: (max: number) => AsyncIterable<Uint8Array> },
	max: number,
): Promise<Uint8Array> {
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

function requestContentType(request: unknown): string {
	const headers = (request as { headers?: Headers }).headers;
	return headers?.get("content-type") ?? "audio/webm";
}

async function transcribe(
	request: { body: (max: number) => AsyncIterable<Uint8Array> },
	speech: SettingsReader,
	ctx: Ctx<Principal>,
): Promise<HttpResponse> {
	if (ctx.principal?.kind !== "person") return { kind: "error", status: 403 };
	const settings: SpeechSettingsValue = {
		sttUrl: speech.sttUrl.value,
		sttModel: speech.sttModel.value,
		ttsUrl: speech.ttsUrl.value,
		ttsModel: speech.ttsModel.value,
		ttsVoice: speech.ttsVoice.value,
		apiKeyRef: "",
	};
	if (!settings.sttUrl) return { kind: "error", status: 409 };
	let audio: Uint8Array;
	try {
		audio = await readBody(request, MAX_CLIP_BYTES);
	} catch {
		return { kind: "error", status: 413 };
	}
	if (audio.length === 0) return { kind: "error", status: 400 };
	// The vaulted key if there is one, else a legacy environment reference; none: an unauthenticated request.
	const key = (await speech.resolveKey({}, ctx)) ?? undefined;
	try {
		const built = buildTranscribeRequest(settings, audio, requestContentType(request), key);
		const res = await fetch(built.url, {
			signal: AbortSignal.timeout(60000),
			method: "POST",
			headers: built.headers,
			body: built.form,
		});
		if (!res.ok) return { kind: "error", status: 502 };
		const json = (await res.json()) as { text?: unknown };
		const text = typeof json.text === "string" ? json.text.trim() : "";
		return { kind: "json", value: { text } };
	} catch {
		return { kind: "error", status: 502 };
	}
}

async function speak(
	request: { body: (max: number) => AsyncIterable<Uint8Array> },
	speech: SettingsReader,
	ctx: Ctx<Principal>,
): Promise<HttpResponse> {
	if (ctx.principal?.kind !== "person") return { kind: "error", status: 403 };
	const settings: SpeechSettingsValue = {
		sttUrl: speech.sttUrl.value,
		sttModel: speech.sttModel.value,
		ttsUrl: speech.ttsUrl.value,
		ttsModel: speech.ttsModel.value,
		ttsVoice: speech.ttsVoice.value,
		apiKeyRef: "",
	};
	if (!settings.ttsUrl) return { kind: "error", status: 409 };
	let text = "";
	try {
		const bytes = await readBody(request, MAX_SPEAK_BODY_BYTES);
		const parsed = JSON.parse(new TextDecoder().decode(bytes)) as { text?: unknown };
		text = typeof parsed.text === "string" ? parsed.text.trim() : "";
	} catch {
		return { kind: "error", status: 400 };
	}
	if (!text || text.length > 4000) return { kind: "error", status: 400 };
	// The vaulted key if there is one, else a legacy environment reference; none: an unauthenticated request.
	const key = (await speech.resolveKey({}, ctx)) ?? undefined;
	try {
		const built = buildSpeakRequest(settings, text, key);
		const res = await fetch(built.url, {
			signal: AbortSignal.timeout(60000),
			method: "POST",
			headers: built.headers,
			body: built.body,
		});
		if (!res.ok) return { kind: "error", status: 502 };
		const buf = new Uint8Array(await res.arrayBuffer());
		if (buf.length > 25 * 1024 * 1024) return { kind: "error", status: 502 };
		const mime = res.headers.get("content-type")?.split(";")[0] || "audio/mpeg";
		return {
			kind: "bytes",
			mime,
			size: buf.length,
			read: async (offset: number, length: number) => buf.subarray(offset, offset + length),
		};
	} catch {
		return { kind: "error", status: 502 };
	}
}

export default defineFacet((host) => {
	host.serve(VoiceStore, (_params, self) => {
		const doc = self.document(SettingsDoc);
		const keyDoc = self.document(KeyDoc);
		const envRefKey = (): string | null => resolveSecretRef(doc.value.apiKeyRef, process.env) ?? null;
		return {
			sttUrl: self.derive([doc], ([value]) => value.sttUrl),
			sttModel: self.derive([doc], ([value]) => value.sttModel),
			ttsUrl: self.derive([doc], ([value]) => value.ttsUrl),
			ttsModel: self.derive([doc], ([value]) => value.ttsModel),
			ttsVoice: self.derive([doc], ([value]) => value.ttsVoice),
			apiKeyStored: self.derive([keyDoc], ([value]) => value.token !== ""),
			setSettings: (value, ctx) =>
				self.tx(async (tx) => {
					const draft = await tx.draft(doc);
					// Only the fields given change; the whole merged settings are cleaned as before.
					Object.assign(draft, cleanSettings({ ...draft, ...value }));
					return null;
				}, ctx),
			setApiKey: async ({ thing, key }, ctx) => {
				const value = key.trim();
				if (value === "") {
					throw invalid("args", "hands-free: the API key is empty", { message: messages.message("apiKeyEmpty") });
				}
				const secrets = await ctx.get(Secrets, {});
				const bytes = new TextEncoder().encode(value);
				const previous = keyDoc.value;
				if (previous.token !== "" && previous.thing === thing) {
					await secrets.replace({ thing, token: previous.token, value: bytes }, ctx);
					return {};
				}
				if (previous.token !== "") {
					await secrets
						.remove({ thing: previous.thing as ThingId, token: previous.token }, ctx)
						.catch(() => undefined);
				}
				const token = await secrets.put({ thing, value: bytes }, ctx);
				await self.tx(async (tx) => {
					const draft = await tx.draft(keyDoc);
					draft.token = token;
					draft.thing = thing;
					return null;
				}, ctx);
				return {};
			},
			clearApiKey: async ({ thing }, ctx) => {
				const previous = keyDoc.value;
				if (previous.token !== "" && previous.thing === thing) {
					const secrets = await ctx.get(Secrets, {});
					await secrets.remove({ thing, token: previous.token }, ctx).catch(() => undefined);
					await self.tx(async (tx) => {
						const draft = await tx.draft(keyDoc);
						draft.token = "";
						draft.thing = "";
						return null;
					}, ctx);
				}
				return {};
			},
			resolveKey: async (_args, ctx) => {
				const { token, thing } = keyDoc.value;
				if (token === "") return envRefKey();
				try {
					const secrets = await ctx.get(Secrets, {});
					return await withSecret(
						secrets,
						{ thing: thing as ThingId, token },
						(bytes) => new TextDecoder().decode(bytes),
						ctx,
					);
				} catch (error) {
					if (valueUnavailable(error)) return envRefKey();
					throw error;
				}
			},
		};
	});

	thingServer(host, SpeechKind, {
		implement: ({ thing, self }) => {
			const speech = self.get(VoiceStore, {});
			return {
				sttUrl: () => speech.sttUrl,
				sttModel: () => speech.sttModel,
				ttsUrl: () => speech.ttsUrl,
				ttsModel: () => speech.ttsModel,
				ttsVoice: () => speech.ttsVoice,
				apiKeyStored: () => speech.apiKeyStored,
				setSettings: (value, ctx) => speech.setSettings(value, ctx),
				setApiKey: (value, ctx) => speech.setApiKey({ thing, ...value }, ctx),
				clearApiKey: (_value, ctx) => speech.clearApiKey({ thing }, ctx),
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
