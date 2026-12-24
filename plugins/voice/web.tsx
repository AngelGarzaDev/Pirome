import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	Components,
	componentOf,
	ForumIcon,
	type ThingSettingsProps,
	thingPage,
	useAction,
} from "@earendil-works/pi-roam/v1/web";
import {
	AnswerFoot,
	type AnswerFootProps,
	type ComposerButtonProps,
	composerPart,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useMemo, useRef, useState } from "react";
import { SpeechKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { voicePlugin } from "./plugin.ts";
import {
	cleanSettings,
	DEFAULT_SETTINGS,
	pickRecordingMime,
	type SpeechSettingsValue,
	speechChunks,
} from "./speech-client.ts";
import styles from "./voice.module.css";

const SETTINGS_READ = ["sttUrl", "sttModel", "ttsUrl", "ttsModel", "ttsVoice", "apiKeyRef"] as const;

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
			const res = await fetch(voicePlugin.route("transcribe"), {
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
				const res = await fetch(voicePlugin.route("speak"), {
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

function SpeechSettingsPart({ held, readOnly }: ThingSettingsProps<typeof SpeechKind, typeof SETTINGS_READ>) {
	const action = useAction(held);
	const manage = held.can.manage;
	const [local, setLocal] = useState<SpeechSettingsValue>(() => ({
		...DEFAULT_SETTINGS,
		...held.data,
	}));
	const [localError, setLocalError] = useState<string | null>(null);

	if (manage === undefined) {
		return <p className={styles.help}>Only people with the Manage tick on Speech can change these settings.</p>;
	}

	const update = (field: keyof SpeechSettingsValue) => (event: { target: { value: string } }) => {
		setLocal((prev) => ({ ...prev, [field]: event.target.value }));
	};

	const save = () => {
		let clean: SpeechSettingsValue;
		try {
			clean = cleanSettings(local);
		} catch (e) {
			setLocalError(e instanceof Error ? e.message : String(e));
			return;
		}
		setLocalError(null);
		action.run((ctx) => manage.setSettings(clean, ctx));
	};

	const error = localError ?? action.error;

	return (
		<form
			className={styles.form}
			onSubmit={(event) => {
				event.preventDefault();
				save();
			}}
		>
			<label className={styles.field}>
				Speech-to-text URL
				<input
					type="text"
					value={local.sttUrl}
					onChange={update("sttUrl")}
					placeholder="https://api.openai.com/v1"
				/>
			</label>
			<label className={styles.field}>
				Speech-to-text model
				<input type="text" value={local.sttModel} onChange={update("sttModel")} />
			</label>
			<label className={styles.field}>
				Text-to-speech URL
				<input
					type="text"
					value={local.ttsUrl}
					onChange={update("ttsUrl")}
					placeholder="https://api.openai.com/v1"
				/>
			</label>
			<label className={styles.field}>
				Text-to-speech model
				<input type="text" value={local.ttsModel} onChange={update("ttsModel")} />
			</label>
			<label className={styles.field}>
				Text-to-speech voice
				<input type="text" value={local.ttsVoice} onChange={update("ttsVoice")} />
			</label>
			<label className={styles.field}>
				API key environment reference
				<input
					type="text"
					value={local.apiKeyRef}
					onChange={update("apiKeyRef")}
					placeholder="$MY_SPEECH_KEY"
					spellCheck={false}
					autoComplete="off"
				/>
			</label>
			<p className={styles.help}>
				Services must speak the OpenAI-compatible speech APIs (/audio/transcriptions and /audio/speech). For the
				key, enter only an environment reference like $MY_SPEECH_KEY — set that variable on the machine running Pi
				Roam; the key itself is never stored here. A key sent to an http:// service URL travels in plain text on
				your network — use https:// service URLs.
			</p>
			<button type="submit" className={styles.button} disabled={readOnly || action.pending}>
				Save speech settings
			</button>
			{error ? (
				<p role="alert" className={styles.error}>
					{error}
				</p>
			) : null}
		</form>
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
		part: voicePlugin.id("dictate"),
		component: DictateButton,
	});
	self.contribute(Components, [componentOf(AnswerFoot, ListenFoot, { replaces: true })]);
	self.contribute(Translations, messages.translations);
});
