import { defineFacet, PAGE_SIGN_IN_STORAGE, SIGN_IN_STORAGE, Translations } from "@earendil-works/pi-roam/v1";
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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SpeechKind } from "./contract.ts";
import { applyHandsFreeTo } from "./filter.ts";
import styles from "./hands-free.module.css";
import { messages } from "./messages.ts";
import { handsFreePlugin } from "./plugin.ts";
import {
	cleanSettings,
	DEFAULT_SETTINGS,
	pickRecordingMime,
	type SpeechSettingsValue,
	speechChunks,
	speechErrorText,
} from "./speech-client.ts";

const SETTINGS_READ = ["sttUrl", "sttModel", "ttsUrl", "ttsModel", "ttsVoice", "apiKeyRef"] as const;

/**
 * The page's sign-in token, as this tab was signed in (its session-storage copy, else the origin's): a plain
 * `fetch` to a plugin route carries no sign-in of its own — Roam answers 401 at admission before the route
 * ever runs — so the speech routes are fetched with it as a bearer token, as the sign-in plugin's own
 * sign-out does. `null` signed out (or storage blocked): the route then answers 401 and the page says so.
 */
function signInToken(): string | null {
	try {
		return sessionStorage.getItem(PAGE_SIGN_IN_STORAGE) ?? localStorage.getItem(SIGN_IN_STORAGE);
	} catch {
		return null;
	}
}

function speechAuthHeaders(): Record<string, string> {
	const token = signInToken();
	return token === null ? {} : { Authorization: `Bearer ${token}` };
}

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

/**
 * Whether listening should resume when a composer mounts with hands-free already on: set when hands-free
 * is tapped on in this tab, cleared when tapped off, kept in tab storage so reloading the tab resumes too
 * (a fresh tab has none and mounts idle — the mic is never opened on a page load nobody asked for in it).
 * The composer remounts on every session switch (keyed by conversation), so without this the mode would
 * show on in the next session while nothing listens.
 */
const RESUME_KEY = "pirome.hands-free:resume-listening";
let resumeFallback = false;

function readResume(): boolean {
	try {
		return sessionStorage.getItem(RESUME_KEY) === "on";
	} catch {
		return resumeFallback;
	}
}

function writeResume(on: boolean): void {
	resumeFallback = on;
	try {
		if (on) sessionStorage.setItem(RESUME_KEY, "on");
		else sessionStorage.removeItem(RESUME_KEY);
	} catch {
		// Tab storage blocked: the in-memory flag still covers session switches in this page.
	}
}

/** The one DictateButton in this page currently holding the mic, if any: a second pane resuming must not open a second. */
let micOwner: object | null = null;

/** Answers already read aloud hands-free in this page's life (never twice). */
const READ_ALOUD = new Set<string>();

/** The composer's hands-free controls (exported for page tests): the toggle beside Send, and — only while
 * hands-free is on — Dictate. Turning it on starts listening in the same tap (DictateButton's autoStart).
 * No in-between: off is fully manual typing, on is the full voice posture. The filter this chat shows
 * while on is driven here (its effect), restored when it goes off or unmounts. */
export function HandsFreeControls(props: ComposerButtonProps) {
	const { where } = props;
	const [on, setOn] = useHandsFree();
	// Listening starts on the tap that turns hands-free on, in this composer instance only: a tap in
	// one pane never opens the mic in another already-mounted pane. A composer mounting later (a
	// session switch remounts it, a tab reload remounts it) with resume on — hands-free was tapped on
	// in this tab — begins listening again instead of sitting idle under an "on" button.
	const [listenOnActivate, setListenOnActivate] = useState<boolean>(() => readResume());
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
			{on ? <DictateButton {...props} autoStart={listenOnActivate} /> : null}
			<button
				type="button"
				className={styles.button}
				aria-pressed={on}
				data-hands-free-mode=""
				onClick={() => {
					const next = !on;
					// The tap that turns hands-free on also begins listening; a tap off stops it
					// (Dictate unmounts, cancelling any recording in progress) and clears resume.
					writeResume(next);
					setListenOnActivate(next);
					setOn(next);
				}}
			>
				{on ? "Hands-free on" : "Hands-free"}
			</button>
		</span>
	);
}

function DictateButton({ insert, autoStart }: ComposerButtonProps & { autoStart?: boolean }) {
	const [state, setState] = useState<"idle" | "starting" | "recording" | "transcribing">("idle");
	const [error, setError] = useState<string | null>(null);
	const recorderRef = useRef<MediaRecorder | null>(null);
	const streamRef = useRef<MediaStream | null>(null);
	const chunksRef = useRef<Blob[]>([]);
	const cancelledRef = useRef(false);
	const startGenerationRef = useRef(0);
	const micTokenRef = useRef<object>({});

	const releaseMic = useCallback(() => {
		if (micOwner === micTokenRef.current) micOwner = null;
	}, []);

	const stopStream = () => {
		streamRef.current?.getTracks().forEach((track) => {
			track.stop();
		});
		streamRef.current = null;
	};

	const finish = async () => {
		const recorder = recorderRef.current;
		releaseMic();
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
				headers: speechAuthHeaders(),
				body: blob,
			});
			if (cancelledRef.current) return;
			if (!res.ok) {
				const detail = await res.text().catch(() => "");
				if (cancelledRef.current) return;
				setError(speechErrorText("Transcription", res.status, detail));
			} else {
				const data = (await res.json()) as { text?: unknown };
				const text = typeof data.text === "string" ? data.text : "";
				if (cancelledRef.current) return;
				if (text) insert(text);
			}
		} catch {
			if (!cancelledRef.current) {
				setError("Transcription failed — Pi Roam could not be reached. Please try again.");
			}
		}
		if (!cancelledRef.current) setState("idle");
	};

	const start = async () => {
		const generation = ++startGenerationRef.current;
		setError(null);
		cancelledRef.current = false;
		if (!navigator.mediaDevices?.getUserMedia) {
			setError("Microphone needs a secure page (localhost or https) in a browser that allows the mic.");
			return;
		}
		// One mic in the page: a resumed pane arriving while another already listens says so instead of
		// opening a second stream. Claimed here, given back by whichever exit does not reach recording.
		if (micOwner !== null && micOwner !== micTokenRef.current) {
			setError("Hands-free is already listening in another pane.");
			setState("idle");
			return;
		}
		micOwner = micTokenRef.current;
		const releaseIfMine = () => {
			if (micOwner === micTokenRef.current && startGenerationRef.current === generation) micOwner = null;
		};
		setState("starting");
		let stream: MediaStream;
		try {
			stream = await navigator.mediaDevices.getUserMedia({ audio: true });
		} catch {
			releaseIfMine();
			setError("Microphone access was refused.");
			setState("idle");
			return;
		}
		if (generation !== startGenerationRef.current) {
			// A newer start (a replayed mount) superseded this attempt; it owns the state now.
			stream.getTracks().forEach((track) => {
				track.stop();
			});
			return;
		}
		if (cancelledRef.current) {
			releaseIfMine();
			stream.getTracks().forEach((track) => {
				track.stop();
			});
			setState("idle");
			return;
		}
		if (typeof MediaRecorder === "undefined") {
			releaseIfMine();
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
			releaseMic();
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

	// Listening begins here, on mount, when autoStart: the tap that turned hands-free on in this
	// composer, or a mount resuming it in this tab after a session switch or reload. A fresh tab
	// loading with hands-free remembered on mounts idle, until Dictate is tapped.
	const startRef = useRef(start);
	startRef.current = start;
	useEffect(() => {
		if (!autoStart) return;
		void startRef.current();
	}, [autoStart]);

	useEffect(() => {
		return () => {
			releaseMic();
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
	}, [releaseMic]);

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

/**
 * What a finished answer gets from hands-free (exported for page tests): the built-in foot, unchanged,
 * and no button of its own — there is no per-answer Listen button in either mode. An answer that
 * arrives while hands-free is on is read aloud automatically, once, in chunks; leaving hands-free
 * stops a reply in progress, which is the stop a Listen button used to give by hand.
 */
export function AutoReadFoot(props: AnswerFootProps) {
	const [handsFree] = useHandsFree();
	const { BuiltIn, answer } = props;
	const chunks = useMemo(() => speechChunks(answer.markdown), [answer.markdown]);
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
		setError(null);
	};

	const play = async () => {
		cancelledRef.current = false;
		generationRef.current += 1;
		const generation = generationRef.current;
		setError(null);
		try {
			for (const chunk of chunks) {
				if (cancelledRef.current || generationRef.current !== generation) break;
				const res = await fetch(handsFreePlugin.route("speak"), {
					method: "POST",
					headers: { "Content-Type": "application/json", ...speechAuthHeaders() },
					body: JSON.stringify({ text: chunk }),
				});
				if (cancelledRef.current || generationRef.current !== generation) break;
				if (!res.ok) {
					const detail = await res.text().catch(() => "");
					if (cancelledRef.current || generationRef.current !== generation) break;
					setError(speechErrorText("Read-aloud", res.status, detail));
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

	const stopRef = useRef(stop);
	stopRef.current = stop;
	useEffect(() => {
		if (!handsFree) stopRef.current();
	}, [handsFree]);

	if (chunks.length === 0) {
		return <BuiltIn {...props} />;
	}
	return (
		<>
			<BuiltIn {...props} />
			{handsFree && error ? (
				<span role="alert" className={styles.error}>
					{error}
				</span>
			) : null}
		</>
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
		part: handsFreePlugin.id("controls"),
		component: HandsFreeControls,
	});
	self.contribute(Components, [componentOf(AnswerFoot, AutoReadFoot, { replaces: true })]);
	self.contribute(Translations, messages.translations);
});
