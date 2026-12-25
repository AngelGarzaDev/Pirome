import { contribute, defineFacet, method, str } from "@earendil-works/pi-roam/v1";
import { Http, type HttpResponse, thingServer } from "@earendil-works/pi-roam/v1/server";
import { SpeechKind, SpeechSettings, SpeechSettingsPatch } from "./contract.ts";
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
		setSettings: method(SpeechSettingsPatch),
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
	ctx: { principal?: { kind?: string } },
): Promise<HttpResponse> {
	if (ctx.principal?.kind !== "person") return { kind: "error", status: 403 };
	const settings: SpeechSettingsValue = {
		sttUrl: speech.sttUrl.value,
		sttModel: speech.sttModel.value,
		ttsUrl: speech.ttsUrl.value,
		ttsModel: speech.ttsModel.value,
		ttsVoice: speech.ttsVoice.value,
		apiKeyRef: speech.apiKeyRef.value,
	};
	if (!settings.sttUrl) return { kind: "error", status: 409 };
	let audio: Uint8Array;
	try {
		audio = await readBody(request, MAX_CLIP_BYTES);
	} catch {
		return { kind: "error", status: 413 };
	}
	if (audio.length === 0) return { kind: "error", status: 400 };
	const key = resolveSecretRef(settings.apiKeyRef, process.env);
	if (settings.apiKeyRef && !key) return { kind: "error", status: 500 };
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
	ctx: { principal?: { kind?: string } },
): Promise<HttpResponse> {
	if (ctx.principal?.kind !== "person") return { kind: "error", status: 403 };
	const settings: SpeechSettingsValue = {
		sttUrl: speech.sttUrl.value,
		sttModel: speech.sttModel.value,
		ttsUrl: speech.ttsUrl.value,
		ttsModel: speech.ttsModel.value,
		ttsVoice: speech.ttsVoice.value,
		apiKeyRef: speech.apiKeyRef.value,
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
	const key = resolveSecretRef(settings.apiKeyRef, process.env);
	if (settings.apiKeyRef && !key) return { kind: "error", status: 500 };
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
					// Only the fields given change; the whole merged settings are cleaned as before.
					Object.assign(draft, cleanSettings({ ...draft, ...value }));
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
