import { Button, Field, Input, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	Components,
	componentOf,
	ErrorLine,
	ForumIcon,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import {
	AnswerFoot,
	type AnswerFootProps,
	type ComposerButtonProps,
	composerPart,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SpeechKind } from "./contract.ts";
import { applyHandsFreeTo } from "./filter.ts";
import styles from "./hands-free.module.css";
import { messages } from "./messages.ts";
import { handsFreePlugin } from "./plugin.ts";
import { cleanSettings, pickRecordingMime, speechChunks } from "./speech-client.ts";

const SETTINGS_READ = ["sttUrl", "sttModel", "ttsUrl", "ttsModel", "ttsVoice", "apiKeyStored"] as const;

/**
 * Hands-free state: one posture for this browser (away from the screen is a device posture, not a chat's),
 * kept in browser storage and broadcast on the page so the toggle, the filter, and read-aloud agree.
 * Flipping it is a tap on the toggle — the control follows the person holding the device.
 */
const MODE_KEY = "pirome.hands-free:on";
const MODE_EVENT = "pirome-hands-free-mode";

function readMode(): boolean {
	try {
		return window.localStorage.getItem(MODE_KEY) === "on";
	} catch {
		return false;
	}
}

function useHandsFree(): readonly [boolean, (on: boolean) => void] {
	const [on, setOn] = useState<boolean>(readMode);
	useEffect(() => {
		const sync = () => setOn(readMode());
		window.addEventListener(MODE_EVENT, sync);
		window.addEventListener("storage", sync);
		return () => {
			window.removeEventListener(MODE_EVENT, sync);
			window.removeEventListener("storage", sync);
		};
	}, []);
	const set = useCallback((next: boolean) => {
		try {
			if (next) window.localStorage.setItem(MODE_KEY, "on");
			else window.localStorage.removeItem(MODE_KEY);
		} catch {
			// Storage blocked: the mode still applies for this page.
		}
		window.dispatchEvent(new CustomEvent(MODE_EVENT));
		setOn(next);
	}, []);
	return [on, set] as const;
}

/** Answers already read aloud hands-free in this page's life (never twice). */
const READ_ALOUD = new Set<string>();

/** The composer's hands-free controls: the toggle beside Send, and — only while hands-free is on — Dictate.
 * No in-between: off is fully manual typing, on is the full voice posture. The filter this chat shows
 * while on is driven here (its effect), restored when it goes off or unmounts. */
function HandsFreeControls(props: ComposerButtonProps) {
	const { where } = props;
	const [on, setOn] = useHandsFree();
	const conversation = where.conversation === undefined ? null : String(where.conversation);
	useEffect(() => {
		if (conversation === null) return;
		applyHandsFreeTo(document, conversation, on);
		let queued = false;
		const reapply = () => {
			if (queued) return;
			queued = true;
			requestAnimationFrame(() => {
				queued = false;
				applyHandsFreeTo(document, conversation, on);
			});
		};
		const observer = new MutationObserver(reapply);
		if (document.body !== null) {
			observer.observe(document.body, {
				childList: true,
				subtree: true,
				attributes: true,
				attributeFilter: ["data-status"],
			});
		}
		return () => {
			observer.disconnect();
			applyHandsFreeTo(document, conversation, false);
		};
	}, [conversation, on]);
	return (
		<span className={styles.wrap}>
			{on ? <DictateButton {...props} /> : null}
			<button
				type="button"
				className={styles.button}
				aria-pressed={on}
				data-hands-free-mode=""
				onClick={() => setOn(!on)}
			>
				{on ? "Hands-free on" : "Hands-free"}
			</button>
		</span>
	);
}

function DictateButton({ insert }: ComposerButtonProps) {
	const [state, setState] = useState<"idle" | "starting" | "recording" | "transcribing">("idle");
	const [error, setError] = useState<string | null>(null);
	const recorderRef = useRef<MediaRecorder | null>(null);
	const streamRef = useRef<MediaStream | null>(null);
	const chunksRef = useRef<Blob[]>([]);
	const cancelledRef = useRef(false);

	const stopStream = () => {
		streamRef.current?.getTracks().forEach((track) => {
			track.stop();
		});
		streamRef.current = null;
	};

	const finish = async () => {
		const recorder = recorderRef.current;
		stopStream();
		if (!recorder) {
			if (!cancelledRef.current) setState("idle");
			return;
		}
		const blob = new Blob(chunksRef.current, {
			type: recorder?.mimeType || "audio/webm",
		});
		chunksRef.current = [];
		recorderRef.current = null;
		if (cancelledRef.current) {
			setState("idle");
			return;
		}
		if (blob.size === 0) {
			setError("No audio was recorded.");
			setState("idle");
			return;
		}
		setState("transcribing");
		try {
			const res = await fetch(handsFreePlugin.route("transcribe"), {
				method: "POST",
				body: blob,
			});
			if (cancelledRef.current) return;
			if (res.status === 409) {
				setError("Set up speech services first in Settings → Speech.");
			} else if (!res.ok) {
				setError(
					res.status === 403 ? "You must be signed in to dictate." : "Transcription failed — please try again.",
				);
			} else {
				const data = (await res.json()) as { text?: unknown };
				const text = typeof data.text === "string" ? data.text : "";
				if (cancelledRef.current) return;
				if (text) insert(text);
			}
		} catch {
			if (!cancelledRef.current) {
				setError("Transcription failed — please try again.");
			}
		}
		if (!cancelledRef.current) setState("idle");
	};

	const start = async () => {
		setError(null);
		cancelledRef.current = false;
		if (!navigator.mediaDevices?.getUserMedia) {
			setError("Microphone needs a secure page (localhost or https) in a browser that allows the mic.");
			return;
		}
		setState("starting");
		let stream: MediaStream;
		try {
			stream = await navigator.mediaDevices.getUserMedia({ audio: true });
		} catch {
			setError("Microphone access was refused.");
			setState("idle");
			return;
		}
		if (cancelledRef.current) {
			stream.getTracks().forEach((track) => {
				track.stop();
			});
			setState("idle");
			return;
		}
		if (typeof MediaRecorder === "undefined") {
			stream.getTracks().forEach((track) => {
				track.stop();
			});
			setError("This browser cannot record audio.");
			setState("idle");
			return;
		}
		const mime = pickRecordingMime((m) => MediaRecorder.isTypeSupported(m));
		const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
		streamRef.current = stream;
		recorderRef.current = recorder;
		chunksRef.current = [];
		recorder.ondataavailable = (event) => {
			if (event.data.size > 0) chunksRef.current.push(event.data);
		};
		recorder.onerror = () => {
			recorderRef.current = null;
			chunksRef.current = [];
			stopStream();
			if (!cancelledRef.current) {
				setError("Recording failed — please try again.");
				setState("idle");
			}
		};
		recorder.onstop = () => {
			void finish();
		};
		recorder.start();
		setState("recording");
	};

	useEffect(() => {
		return () => {
			cancelledRef.current = true;
			const recorder = recorderRef.current;
			if (recorder && recorder.state !== "inactive") {
				recorder.onstop = null;
				try {
					recorder.stop();
				} catch {
					// Already stopped.
				}
			}
			streamRef.current?.getTracks().forEach((track) => {
				track.stop();
			});
			streamRef.current = null;
		};
	}, []);

	const label =
		state === "recording"
			? "Stop"
			: state === "starting"
				? "Starting…"
				: state === "transcribing"
					? "Transcribing…"
					: "Dictate";

	return (
		<span className={styles.wrap}>
			<button
				type="button"
				className={styles.button}
				disabled={state === "transcribing" || state === "starting"}
				onClick={() => {
					if (state === "recording") {
						const rec = recorderRef.current;
						if (rec && rec.state !== "inactive") rec.stop();
					} else if (state === "idle") {
						void start();
					}
				}}
			>
				{label}
			</button>
			{error ? (
				<span role="alert" className={styles.error}>
					{error}
				</span>
			) : null}
		</span>
	);
}

function ListenFoot(props: AnswerFootProps) {
	const [handsFree] = useHandsFree();
	const { BuiltIn, answer } = props;
	const chunks = useMemo(() => speechChunks(answer.markdown), [answer.markdown]);
	const [busy, setBusy] = useState(false);
	const [playing, setPlaying] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const cancelledRef = useRef(false);
	const audioRef = useRef<HTMLAudioElement | null>(null);
	const urlsRef = useRef<string[]>([]);
	const generationRef = useRef(0);
	const pendingRef = useRef<{ resolve: () => void } | null>(null);

	const revokeAll = () => {
		for (const url of urlsRef.current) URL.revokeObjectURL(url);
		urlsRef.current = [];
	};

	const stop = () => {
		READ_ALOUD.add(props.answer.key);
		cancelledRef.current = true;
		generationRef.current += 1;
		pendingRef.current?.resolve();
		pendingRef.current = null;
		const audio = audioRef.current;
		if (audio) audio.pause();
		audioRef.current = null;
		revokeAll();
		setPlaying(false);
		setBusy(false);
	};

	const play = async () => {
		cancelledRef.current = false;
		generationRef.current += 1;
		const generation = generationRef.current;
		setError(null);
		setBusy(true);
		try {
			for (const chunk of chunks) {
				if (cancelledRef.current || generationRef.current !== generation) break;
				setPlaying(true);
				const res = await fetch(handsFreePlugin.route("speak"), {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ text: chunk }),
				});
				if (cancelledRef.current || generationRef.current !== generation) break;
				if (!res.ok) {
					setError(
						res.status === 409
							? "Set up speech services first in Settings → Speech."
							: "Read-aloud failed — please try again.",
					);
					break;
				}
				const blob = await res.blob();
				if (cancelledRef.current || generationRef.current !== generation) break;
				const url = URL.createObjectURL(blob);
				urlsRef.current.push(url);
				const audio = new Audio(url);
				audioRef.current = audio;
				await new Promise<void>((resolve, reject) => {
					pendingRef.current = { resolve };
					audio.onended = () => resolve();
					audio.onerror = () => reject(new Error("audio"));
					audio.play().catch(reject);
				});
				pendingRef.current = null;
				URL.revokeObjectURL(url);
				const urlIndex = urlsRef.current.indexOf(url);
				if (urlIndex >= 0) urlsRef.current.splice(urlIndex, 1);
				if (cancelledRef.current || generationRef.current !== generation) break;
			}
		} catch {
			if (!cancelledRef.current && generationRef.current === generation) {
				setError("Read-aloud failed — please try again.");
			}
		} finally {
			if (generationRef.current === generation) {
				revokeAll();
				setPlaying(false);
				setBusy(false);
			}
		}
	};

	useEffect(() => {
		return () => {
			cancelledRef.current = true;
			generationRef.current += 1;
			pendingRef.current?.resolve();
			pendingRef.current = null;
			const audio = audioRef.current;
			if (audio) audio.pause();
			for (const url of urlsRef.current) URL.revokeObjectURL(url);
			urlsRef.current = [];
		};
	}, []);

	const playRef = useRef(play);
	playRef.current = play;
	const wasArrived = useRef(props.arrived);
	useEffect(() => {
		const became = props.arrived && !wasArrived.current;
		wasArrived.current = props.arrived;
		if (!handsFree || !became || chunks.length === 0 || READ_ALOUD.has(props.answer.key)) return;
		READ_ALOUD.add(props.answer.key);
		void playRef.current();
	}, [handsFree, props.arrived, props.answer.key, chunks.length]);

	if (chunks.length === 0) {
		return <BuiltIn {...props} />;
	}

	const active = playing || busy;
	return (
		<span className={styles.foot}>
			<BuiltIn {...props} />
			<button
				type="button"
				className={styles.button}
				onClick={() => {
					if (active) {
						stop();
					} else {
						void play();
					}
				}}
			>
				{active ? "Stop" : error ? "Retry" : "Listen"}
			</button>
			{error ? (
				<span role="alert" className={styles.error}>
					{error}
				</span>
			) : null}
		</span>
	);
}

/** The settings fields, in the order the face shows them, with their hints. */
const SPEECH_FIELDS = [
	{ field: "sttUrl", label: "sttUrl", placeholder: "https://api.openai.com/v1", inputMode: "url" },
	{ field: "sttModel", label: "sttModel" },
	{ field: "ttsUrl", label: "ttsUrl", placeholder: "https://api.openai.com/v1", inputMode: "url" },
	{ field: "ttsModel", label: "ttsModel" },
	{ field: "ttsVoice", label: "ttsVoice" },
] as const;

/**
 * The Speech settings face: one row per field, each field showing its saved value live until typed in,
 * written on blur by itself (a refusal keeps the draft to correct, a change by another person shows once
 * the field holds nothing unsent). Readers without Manage see the values as text.
 */
function SpeechSettingsPart({ held, readOnly }: ThingSettingsProps<typeof SpeechKind, typeof SETTINGS_READ>) {
	const action = useAction(held);
	const manage = readOnly ? undefined : held.can.manage;
	const { t } = useMessages(messages);
	type SpeechFieldName = (typeof SPEECH_FIELDS)[number]["field"];
	const [drafts, setDrafts] = useState<Partial<Record<SpeechFieldName, string>>>({});
	const [keyDraft, setKeyDraft] = useState("");
	const [localError, setLocalError] = useState<string | undefined>(undefined);

	if (manage === undefined) {
		return (
			<Stack gap="xSmall" data-speech-settings="">
				{SPEECH_FIELDS.map(({ field, label }) => (
					<Text key={field}>
						{t(label)}: {held.data[field] === "" ? t("notSet") : held.data[field]}
					</Text>
				))}
				<Text>
					{t("apiKey")}: {held.data.apiKeyStored ? t("apiKeyStored") : t("notSet")}
				</Text>
			</Stack>
		);
	}

	const saveField = (field: SpeechFieldName) => async () => {
		const draft = drafts[field];
		if (draft === undefined) return;
		if (draft === held.data[field] && !action.pending) {
			setDrafts((now) => ({ ...now, [field]: undefined }));
			return;
		}
		try {
			cleanSettings({ ...held.data, apiKeyRef: "", [field]: draft });
		} catch (cause) {
			setLocalError(cause instanceof Error ? cause.message : String(cause));
			return;
		}
		setLocalError(undefined);
		const sent = draft;
		const result = await action.overlap((ctx) => manage.setSettings({ [field]: sent }, ctx));
		if (result.kind === "done") {
			setDrafts((now) => (now[field] === sent ? { ...now, [field]: undefined } : now));
		}
	};

	return (
		<Stack align="stretch" data-speech-settings="" gap="small">
			{SPEECH_FIELDS.map((f) => (
				<Field.Root key={f.field}>
					<Field.Label>{t(f.label)}</Field.Label>
					<Input
						data-speech-field={f.field}
						{...("placeholder" in f ? { placeholder: f.placeholder } : {})}
						autoComplete="off"
						spellCheck={false}
						onBlur={() => void saveField(f.field)()}
						onValueChange={(next: string) => setDrafts((now) => ({ ...now, [f.field]: next }))}
						value={drafts[f.field] ?? held.data[f.field]}
					/>
				</Field.Root>
			))}
			<Field.Root>
				<Field.Label>{t("apiKey")}</Field.Label>
				<Input
					autoComplete="off"
					data-speech-field="apiKey"
					placeholder={held.data.apiKeyStored ? t("apiKeyStoredPlaceholder") : undefined}
					type="password"
					value={keyDraft}
					onValueChange={setKeyDraft}
				/>
				<Field.Description>{held.data.apiKeyStored ? t("apiKeyStoredHint") : t("apiKeyHint")}</Field.Description>
			</Field.Root>
			{keyDraft.trim() !== "" || held.data.apiKeyStored ? (
				<Stack direction="row" gap="small">
					{keyDraft.trim() !== "" ? (
						<Button
							data-speech-store-key=""
							pending={action.pending}
							onClick={() => {
								const sent = keyDraft;
								void action.overlap(async (ctx) => {
									const result = await manage.setApiKey({ key: sent }, ctx);
									setKeyDraft("");
									return result;
								});
							}}
						>
							{t("storeApiKey")}
						</Button>
					) : null}
					{held.data.apiKeyStored ? (
						<Button
							data-speech-clear-key=""
							hierarchy="tertiary"
							pending={action.pending}
							onClick={() => void action.run((ctx) => manage.clearApiKey({}, ctx))}
						>
							{t("removeApiKey")}
						</Button>
					) : null}
				</Stack>
			) : null}
			<ErrorLine text={localError ?? action.error} />
		</Stack>
	);
}

export default defineFacet((_host, self) => {
	thingPage(self, SpeechKind, {
		title: messages.message("kindTitle"),
		icon: ForumIcon,
		views: [],
		configuration: true,
		settings: { component: SpeechSettingsPart, read: SETTINGS_READ },
	});
	composerPart(self, {
		slot: "controls",
		part: handsFreePlugin.id("controls"),
		component: HandsFreeControls,
	});
	self.contribute(Components, [componentOf(AnswerFoot, ListenFoot, { replaces: true })]);
	self.contribute(Translations, messages.translations);
});
