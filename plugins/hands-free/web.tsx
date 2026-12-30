import { Button, Composer } from "@earendil-works/elanor-react";
import { defineFacet, PAGE_SIGN_IN_STORAGE, SIGN_IN_STORAGE, Translations } from "@earendil-works/pi-roam/v1";
import {
	Components,
	componentOf,
	ErrorLine,
	ForumIcon,
	InputRow,
	RowList,
	RowNote,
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
	type EntryRendererProps,
	entryRenderer,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DictatedTurn, HANDS_FREE_MODE_EVENT, HANDS_FREE_MODE_KEY, SpeechKind } from "./contract.ts";
import { applyHandsFreeTo } from "./filter.ts";
import styles from "./hands-free.module.css";
import { messages } from "./messages.ts";
import {
	cleanSettings,
	DEFAULT_SETTINGS,
	newNoteRequestId,
	SettingsProblem,
	type SpeechSettingsValue,
	speechChunks,
	speechErrorMessage,
} from "./own.ts";
import { handsFreePlugin } from "./plugin.ts";
import { isOverconstrainedError, microphoneConstraintAttempts, pickRecordingMime, VadSegmenter } from "./vad.ts";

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
 * Hands-free state: kept in browser storage and broadcast on the page so the toggle, the filter, and
 * read-aloud agree. It belongs to the session it was turned on in: mounting another session's composer
 * turns it off and forgets it (HandsFreeControls), so coming back starts off. Flipping it is a tap on
 * the toggle — the control follows the person holding the device.
 */
// The persisted strings live in contract.ts (GitHub's buttons read the same key/event); aliases keep the uses short.
const MODE_KEY = HANDS_FREE_MODE_KEY;
const MODE_EVENT = HANDS_FREE_MODE_EVENT;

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
 * Whether listening should resume when a composer remounts with hands-free already on within the same
 * session (a tab reload, a replayed mount): set when hands-free is tapped on in this tab, cleared when
 * tapped off or when another session mounts (navigation turns hands-free off for good, in
 * HandsFreeControls), kept in tab storage so reloading the tab resumes too (a fresh tab has none and
 * mounts idle — the mic is never opened on a page load nobody asked for in it).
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
		// Tab storage blocked: the in-memory flag still covers remounts in this page.
	}
}

/** The one DictateButton in this page currently holding the mic, if any: a second pane resuming must not open a second. */
let micOwner: object | null = null;

/**
 * Hands-free's owning session, tagged in storage beside the mode: the session it was turned on in
 * (adopted when its first message creates it). A composer mounting for any other session — by
 * clicking to it in this page, or by a fresh page load straight into it — turns hands-free off and
 * forgets it. Scoped by session, never by conversation: every session's main conversation carries
 * the same key, so conversation-keyed scoping saw no navigation at all. The in-page record below
 * covers storage being blocked, where the tag cannot be read.
 */
const OWNER_KEY = "pirome.hands-free:session";

function readOwner(): string | null {
	try {
		return window.localStorage.getItem(OWNER_KEY);
	} catch {
		return null;
	}
}

function writeOwner(session: string | null): void {
	try {
		if (session) window.localStorage.setItem(OWNER_KEY, session);
		else window.localStorage.removeItem(OWNER_KEY);
	} catch {
		// Storage blocked: the in-page session record below still scopes this page.
	}
}

/** The session whose composer last mounted with hands-free controls, this page's life. */
let lastSessionKey: string | null = null;

/** Panes filtering one conversation right now: rows restore only when the last pane leaves (two panes can share a chat). */
const filterMounts = new Map<string, number>();

/** Answers already read aloud hands-free in this page's life (never twice). */
const READ_ALOUD = new Set<string>();

/** Answers being read aloud right now: turn-based listening drops captured audio while any play. */
let readAloudCount = 0;

function readAloudActive(): boolean {
	return readAloudCount > 0;
}

/**
 * The playing foot's barge-in controls, registered while a reply plays or waits held: pause (speech
 * over it), resume (that speech turned out to be noise — the reply continues), drop (the speech
 * became the next turn — the held reply is abandoned). Cleared when the foot finishes either way.
 */
type ReadAloudControl = { pause: () => void; resume: () => void; drop: () => void };
let readAloudControl: ReadAloudControl | null = null;

/**
 * Set when a dictated turn is sent while the agent is still working on the previous reply (the
 * person barged in during generation, before anything was playing to pause): the in-progress reply
 * has been overtaken, so when it lands its foot stands down instead of reading aloud over the
 * person's new turn. Consumed by the next foot that would play; stale after two minutes (a run
 * that failed outright never produces the expected answer).
 */
let suppressNextReadAloudAt = 0;

/** One voice at a time: feet arriving while another plays wait, in mount order, for their turn. */
let playbackBusy = false;
const playbackWaiters: Array<() => void> = [];

/** Synchronous fast path: taken in the same tick playback starts, so its first fetch is too. */
function tryAcquirePlayback(): boolean {
	if (playbackBusy) return false;
	playbackBusy = true;
	return true;
}

function acquirePlayback(): Promise<void> {
	return new Promise((resolve) => playbackWaiters.push(resolve));
}

function releasePlayback(): void {
	const next = playbackWaiters.shift();
	if (next) next();
	else playbackBusy = false;
}

/**
 * Barge-in sustain: speech louder than the echo floor being measured during playback (see
 * DictateButton), held for this long, pauses the reply. Adaptive rather than a fixed loudness:
 * without echo cancellation the speakers' own voice sits in the floor, and only speech well above
 * it counts.
 */
const BARGE_MS = 300;

/** The composer's hands-free controls (exported for page tests): the toggle beside Send, and — only while
 * hands-free is on — Dictate. Turning it on starts listening in the same tap (DictateButton's autoStart).
 * No in-between: off is fully manual typing, on is the full voice posture. It is scoped to this
 * session: navigating to another turns it off and forgets it, so coming back starts off. The filter
 * this chat shows while on is driven here (its effect), restored when it goes off or unmounts. */
export function HandsFreeControls(props: ComposerButtonProps) {
	const { where } = props;
	const { t } = useMessages(messages);
	const [on, setOn] = useHandsFree();
	// Listening starts on the tap that turns hands-free on, in this composer instance only: a tap in
	// one pane never opens the mic in another already-mounted pane. A composer remounting later in
	// the same session (a tab reload, a replayed mount) with resume on — hands-free was tapped on in
	// this tab — begins listening again instead of sitting idle under an "on" button.
	const [listenOnActivate, setListenOnActivate] = useState<boolean>(() => readResume());
	const conversation = where.conversation === undefined ? null : String(where.conversation);
	const sessionKey = where.session === undefined ? "" : String(where.session);
	// Hands-free belongs to the session it was turned on in: mounting for a different session — by
	// clicking to it, or a fresh load straight into it (the stored owner tag names the other
	// session) — turns it off and forgets it. The composer before a session exists (start screen)
	// has no session yet: it neither counts nor clears, and mounting for the session its first
	// message creates is that same session being born, not a navigation away from it (adopted as
	// the owner then). Clicking away is leaving hands-free, by definition.
	useEffect(() => {
		if (sessionKey === "") return;
		const clear = () => {
			writeResume(false);
			writeOwner(null);
			setOn(false);
		};
		const owner = readOwner();
		if (on && owner !== null && owner !== sessionKey) clear();
		else if (lastSessionKey !== null && lastSessionKey !== sessionKey) clear();
		else if (on && owner === null) writeOwner(sessionKey);
		lastSessionKey = sessionKey;
	}, [sessionKey, on, setOn]);
	useEffect(() => {
		if (conversation === null) return;
		if (!on) {
			applyHandsFreeTo(document, conversation, false);
			return;
		}
		filterMounts.set(conversation, (filterMounts.get(conversation) ?? 0) + 1);
		applyHandsFreeTo(document, conversation, true);
		let frame = 0;
		const reapply = () => {
			if (frame !== 0) return;
			frame = requestAnimationFrame(() => {
				frame = 0;
				applyHandsFreeTo(document, conversation, true);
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
			if (frame !== 0) cancelAnimationFrame(frame);
			const left = (filterMounts.get(conversation) ?? 1) - 1;
			if (left <= 0) {
				filterMounts.delete(conversation);
				applyHandsFreeTo(document, conversation, false);
			} else {
				filterMounts.set(conversation, left);
			}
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
					// (Dictate unmounts, cancelling any recording in progress) and clears resume. Turning
					// on tags the owning session (none yet on the start screen: adopted when its first
					// message creates the session); turning off forgets the tag with the mode.
					writeResume(next);
					writeOwner(next && sessionKey !== "" ? sessionKey : null);
					setListenOnActivate(next);
					setOn(next);
				}}
			>
				{on ? t("modeOn") : t("modeOff")}
			</button>
		</span>
	);
}

/**
 * DictateButton as the composer mounts it: sending a finished turn is the composer's own submit (parts
 * are offered insert/focus only), reached through its context — the hook only a composer gives, called
 * unconditionally here; the listening itself is `DictateButtonInner`'s.
 */
function DictateButton(props: ComposerButtonProps & { autoStart?: boolean }) {
	const actions = Composer.useActions();
	return <DictateButtonInner {...props} submitTurn={() => actions.submit()} />;
}

function DictateButtonInner({
	where,
	insert,
	autoStart,
	submitTurn,
}: ComposerButtonProps & { autoStart?: boolean; readonly submitTurn: () => void }) {
	const { t } = useMessages(messages);
	const [state, setState] = useState<"idle" | "starting" | "listening">("idle");
	const [error, setError] = useState<string | null>(null);
	const recorderRef = useRef<MediaRecorder | null>(null);
	const streamRef = useRef<MediaStream | null>(null);
	const audioCtxRef = useRef<AudioContext | null>(null);
	const analyserRef = useRef<AnalyserNode | null>(null);
	const levelDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
	const chunksRef = useRef<Blob[]>([]);
	const cancelledRef = useRef(false);
	const startGenerationRef = useRef(0);
	const micTokenRef = useRef<object>({});
	const vadRef = useRef(new VadSegmenter());
	const loopRef = useRef(false);
	const taintedRef = useRef(false);
	const lastChunkAtRef = useRef(0);
	// Whether the browser confirms echo cancellation applied (lower adaptive factor when it does).
	const aecConfirmedRef = useRef(false);
	const bargeMsRef = useRef(0);
	const lastBargeAtRef = useRef(0);
	const echoFloorRef = useRef(0);
	const wasReadAloudRef = useRef(false);
	/** The segment being captured was seeded by a barge-in: its outcome resumes or drops the held reply. */
	const segmentSeededRef = useRef(false);
	/**
	 * Speech in the current segment started while the agent was still working on the previous
	 * reply. Sampled at the first speech slice, because the previous run may finish (and its
	 * working line vanish) while the person is still talking — a segment-end-only check misses
	 * exactly those early barges, and the overtaken reply then lands and plays.
	 */
	const segmentBargedRef = useRef(false);
	// Slices heard while a reply loads or plays, kept (header first, capped) so speech barged in
	// during generation is still there to transcribe when the interrupt fires.
	const bargeBufferRef = useRef<Blob[]>([]);
	const bargeSeededRef = useRef(false);
	const queueRef = useRef<Promise<void>>(Promise.resolve());
	const fetchRef = useRef<AbortController | null>(null);

	const releaseMic = useCallback(() => {
		if (micOwner === micTokenRef.current) micOwner = null;
	}, []);

	const stopStream = useCallback(() => {
		streamRef.current?.getTracks().forEach((track) => {
			track.stop();
		});
		streamRef.current = null;
		analyserRef.current = null;
		const ctx = audioCtxRef.current;
		audioCtxRef.current = null;
		if (ctx) void ctx.close().catch(() => {});
	}, []);

	/** End listening for good (manual stop, failure, unmount): mic given back, next tap starts again. */
	const teardown = useCallback(() => {
		loopRef.current = false;
		releaseMic();
		stopStream();
		if (!cancelledRef.current) setState("idle");
	}, [releaseMic, stopStream]);

	/**
	 * Sends a detector-ended turn as the person's own input through the server (which appends the
	 * hands-free note to its text — see HANDS_FREE_TURN_NOTE) instead of submitting the composer: one
	 * input, one answer, and the note needs no separate steering (as a steered input it earned a
	 * second, empty answer whose read-aloud played over the real reply). `false` when the send did
	 * not land: the caller then inserts the text for a manual send, as a manually stopped segment
	 * always did. No session yet (the start screen) means the composer submit is the only way in:
	 * the first turn of a new session goes through it, without the note.
	 */
	const sendDictatedTurn = async (text: string): Promise<boolean> => {
		const session = where.session;
		if (!session) return false;
		try {
			const res = await fetch(handsFreePlugin.route("dictate-turn"), {
				method: "POST",
				headers: { "Content-Type": "application/json", ...speechAuthHeaders() },
				body: JSON.stringify({
					session,
					...(where.conversation === undefined ? {} : { conversation: where.conversation }),
					text,
					requestId: newNoteRequestId(),
				}),
			});
			return res.ok;
		} catch {
			return false;
		}
	};

	/**
	 * Is the agent running on this conversation right now (its live working line drawn)? Sampled
	 * when speech starts and when a segment ends, always before anything is sent: a working line
	 * then belongs to the previous turn's run, so speech over it barged in during generation.
	 * Asked at send time it would false-positive on ordinary turns, whose own run has usually
	 * started by the time the send returns.
	 */
	const agentIsWorking = (): boolean => {
		if (where.conversation === undefined) return false;
		const key = String(where.conversation).replace(/"/g, '\\"');
		return document.querySelector(`section[data-transcript="${key}"] [data-transcript-working]`) !== null;
	};

	const noteDictatedTurnSent = (seeded: boolean, bargedDuringGeneration: boolean) => {
		if (seeded || !bargedDuringGeneration) return;
		suppressNextReadAloudAt = Date.now();
	};

	const transcribeSegment = async (blob: Blob, sendTurn: boolean, seeded = false, bargedAtSpeech = false) => {
		// bargedAtSpeech is captured at enqueue time: the next segment resets the live ref before
		// this queued transcription runs. The segment-end sample covers speech that began while
		// the previous run had not drawn its working line yet.
		const bargedDuringGeneration = !seeded && (bargedAtSpeech || agentIsWorking());
		if (blob.size === 0) {
			if (!cancelledRef.current) setError(t("noAudio"));
			if (seeded && !cancelledRef.current) readAloudControl?.resume();
			return;
		}
		try {
			// One fetch in flight at a time (the queue serializes segments): aborted on unmount, so a hung
			// transcription stops suppressing dictation instead of running to the server's timeout. The
			// dictated-turn send below is deliberately not aborted: once the server has the turn, it lands
			// whether or not this page is still here.
			const controller = new AbortController();
			fetchRef.current = controller;
			const res = await fetch(handsFreePlugin.route("transcribe"), {
				method: "POST",
				headers: speechAuthHeaders(),
				body: blob,
				signal: controller.signal,
			});
			if (fetchRef.current === controller) fetchRef.current = null;
			if (cancelledRef.current) return;
			if (!res.ok) {
				const detail = await res.text().catch(() => "");
				if (cancelledRef.current) return;
				setError(messages.render(speechErrorMessage("Transcription", res.status, detail)));
				// The barged speech was lost to a failed transcription: the held reply resumes.
				if (seeded) readAloudControl?.resume();
			} else {
				const data = (await res.json()) as { text?: unknown };
				const text = typeof data.text === "string" ? data.text : "";
				if (cancelledRef.current) return;
				if (text) {
					setError(null);
					if (sendTurn && where.session) {
						// A detector-ended turn goes as its own input (the server appends the note). If the
						// send did not land, the text waits in the composer for a manual send instead.
						const sent = await sendDictatedTurn(text);
						if (!sent && !cancelledRef.current) insert(text);
						if (sent) {
							noteDictatedTurnSent(seeded, bargedDuringGeneration);
							// The overtaken answer may have landed and started playing while this speech
							// was captured and transcribed; abandon it now that this turn is in.
							if (bargedDuringGeneration) readAloudControl?.drop();
						}
					} else {
						insert(text);
						if (sendTurn) {
							submitTurn();
							noteDictatedTurnSent(seeded, bargedDuringGeneration);
							if (bargedDuringGeneration) readAloudControl?.drop();
						}
					}
					// The barged speech became a turn (or waits in the composer as one): the held reply
					// is abandoned, never resumed over it.
					if (seeded) readAloudControl?.drop();
				} else if (seeded && !cancelledRef.current) {
					// Nothing was understood: noise, not a turn — the held reply resumes.
					readAloudControl?.resume();
				}
			}
		} catch {
			if (!cancelledRef.current) {
				setError(t("transcribeUnreachable"));
				if (seeded) readAloudControl?.resume();
			}
		}
	};

	/** Segments transcribe in the order spoken, while capture of the next is already running. */
	const enqueueSegment = (blob: Blob, sendTurn: boolean, seeded = false, bargedAtSpeech = false) => {
		queueRef.current = queueRef.current.then(() => transcribeSegment(blob, sendTurn, seeded, bargedAtSpeech));
	};

	const analyserLevel = (): number => {
		const analyser = analyserRef.current;
		if (analyser === null) return 0;
		if (levelDataRef.current === null || levelDataRef.current.length !== analyser.fftSize) {
			levelDataRef.current = new Uint8Array(analyser.fftSize);
		}
		const data = levelDataRef.current;
		analyser.getByteTimeDomainData(data);
		let sum = 0;
		for (const value of data) {
			const deviation = (value - 128) / 128;
			sum += deviation * deviation;
		}
		return Math.sqrt(sum / data.length);
	};

	/**
	 * One recorder per segment on the listening stream, started with a short timeslice so the detector
	 * sees the level every slice. A detected stop (or the segment cap) finalizes the segment and starts
	 * the next recorder in the same breath; a manual stop finalizes whatever was said and ends listening.
	 */
	const openSegmentRecorder = (): MediaRecorder | null => {
		const stream = streamRef.current;
		if (stream === null) return null;
		let recorder: MediaRecorder;
		try {
			const mime = pickRecordingMime((m) => MediaRecorder.isTypeSupported(m));
			recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
		} catch {
			return null;
		}
		recorderRef.current = recorder;
		chunksRef.current = [];
		bargeBufferRef.current = [];
		bargeSeededRef.current = false;
		segmentSeededRef.current = false;
		segmentBargedRef.current = false;
		lastChunkAtRef.current = performance.now();
		recorder.ondataavailable = (event) => {
			if (recorderRef.current !== recorder || event.data.size === 0 || cancelledRef.current) return;
			// Turn-based: while a reply is being read aloud, captured audio is dropped, not transcribed.
			// The running recorder is tainted by those slices; the first slice after playback rotates it.
			// Barge-in is the one exception: sustained speech over the reply (echo cancellation
			// confirmed applied) stops the reply — and, so speech barged in while the reply was still
			// generating is not lost, slices are buffered from the recorder's header while it loads or
			// plays (capped: at ~30s the recorder rotates, shedding the buffer with its header).
			if (readAloudActive()) {
				if (!wasReadAloudRef.current) {
					echoFloorRef.current = 0;
					bargeMsRef.current = 0;
				}
				wasReadAloudRef.current = true;
				if (!bargeSeededRef.current) vadRef.current.reset();
				taintedRef.current = true;
				if (aecConfirmedRef.current && analyserRef.current !== null) {
					if (bargeSeededRef.current) {
						chunksRef.current.push(event.data);
					} else if (bargeBufferRef.current.length >= 300) {
						if (!beginSegment() && loopRef.current) {
							setError(t("recordingFailed"));
							teardown();
						}
					} else {
						bargeBufferRef.current.push(event.data);
					}
					if (!bargeSeededRef.current && readAloudControl !== null) {
						// Adaptive trigger: the echo floor is the speakers' own level during playback
						// (attacking halfway to each new peak while idle, decaying slowly); speech must
						// clear it by a factor (tighter with confirmed echo cancellation) for BARGE_MS.
						const level = analyserLevel();
						const floor = echoFloorRef.current;
						const triggerLevel = Math.max(0.03, floor * 1.5);
						if (bargeMsRef.current === 0) {
							echoFloorRef.current = level > floor ? floor + (level - floor) * 0.5 : floor * 0.98;
						}
						const now = performance.now();
						const dt =
							lastBargeAtRef.current === 0 ? 100 : Math.min(500, Math.max(20, now - lastBargeAtRef.current));
						lastBargeAtRef.current = now;
						if (level > triggerLevel) bargeMsRef.current += dt;
						else bargeMsRef.current = Math.max(0, bargeMsRef.current - dt);
						if (bargeMsRef.current >= BARGE_MS) {
							bargeMsRef.current = 0;
							// Seed the segment with everything buffered since this recorder's header, credit
							// the detector with the speech just detected (so a short barge phrase ends as a
							// turn, not a discarded blip), then pause the reply (held, not dropped).
							chunksRef.current = [...bargeBufferRef.current];
							bargeSeededRef.current = true;
							segmentSeededRef.current = true;
							vadRef.current.reset();
							vadRef.current.feed(0.1, 500);
							readAloudControl.pause();
						}
					}
				}
				return;
			}
			if (taintedRef.current && !bargeSeededRef.current) {
				taintedRef.current = false;
				bargeMsRef.current = 0;
				vadRef.current.reset();
				if (!beginSegment() && loopRef.current) {
					setError(t("recordingFailed"));
					teardown();
				}
				return;
			}
			if (taintedRef.current) {
				// A barge-seeded segment is this recorder's own audio: keep it (and the credited speech),
				// and let this slice count normally below instead of rotating it away.
				taintedRef.current = false;
				bargeSeededRef.current = false;
			}
			chunksRef.current.push(event.data);
			// The barge buffer mirrors the segment from this recorder's first slice (its header):
			// a buffer started only when playback begins would seed a headerless, undecodable segment.
			if (aecConfirmedRef.current && analyserRef.current !== null && !bargeSeededRef.current) {
				bargeBufferRef.current.push(event.data);
			}
			wasReadAloudRef.current = false;
			const now = performance.now();
			const dt = Math.min(500, Math.max(20, now - lastChunkAtRef.current));
			lastChunkAtRef.current = now;
			if (analyserRef.current === null) {
				// No detector in this browser: rotate the recorder instead of trimming the front of its
				// slices (that would strip the container header); a manual Stop transcribes the current one.
				if (chunksRef.current.length > 600) beginSegment();
				return;
			}
			const vad = vadRef.current;
			const wasSpeaking = vad.speaking;
			const kind = vad.feed(analyserLevel(), dt);
			if (kind === "started") segmentBargedRef.current = agentIsWorking();
			if (kind === "discarded") {
				// A blip: shed the whole recorder (the next segment's header stays intact) and keep listening.
				// A discarded barge-seeded segment was noise, not a turn: the held reply resumes.
				const wasSeeded = segmentSeededRef.current;
				if (!beginSegment() && loopRef.current) {
					setError(t("recordingFailed"));
					teardown();
				}
				if (wasSeeded) readAloudControl?.resume();
				return;
			}
			if (kind !== "ended") {
				// Still idle after this slice a few seconds in: rotate so silence never piles up.
				if (!wasSpeaking && !vad.speaking && chunksRef.current.length > 30 && !beginSegment() && loopRef.current) {
					setError(t("recordingFailed"));
					teardown();
				}
				return;
			}
			const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
			chunksRef.current = [];
			if (recorder.state !== "inactive") recorder.stop();
			enqueueSegment(blob, true, segmentSeededRef.current, segmentBargedRef.current);
			if (loopRef.current && !cancelledRef.current && !beginSegment()) {
				setError(t("recordingFailed"));
				teardown();
			}
		};
		recorder.onerror = () => {
			if (recorderRef.current !== recorder) return;
			recorderRef.current = null;
			chunksRef.current = [];
			if (!cancelledRef.current) setError(t("recordingFailed"));
			teardown();
		};
		recorder.onstop = () => {
			// Only the current recorder's stop while the loop is off is a manual end of listening; a
			// superseded segment's stop (the next segment already started) settles nothing.
			if (recorderRef.current !== recorder || cancelledRef.current || loopRef.current) return;
			const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
			const hadSpeech = vadRef.current.speaking;
			const hasDetector = analyserRef.current !== null;
			chunksRef.current = [];
			recorderRef.current = null;
			teardown();
			// With a detector, a manually stopped silence is nothing to transcribe; without one
			// (a browser with no AudioContext) whatever was recorded goes to transcription.
			if (hasDetector && !hadSpeech) return;
			// A manually stopped barge-seeded segment was not sent as a turn: the held reply is
			// abandoned with listening, as any manual stop abandons the current stretch.
			if (segmentSeededRef.current) readAloudControl?.drop();
			enqueueSegment(blob, false, segmentSeededRef.current, segmentBargedRef.current);
		};
		return recorder;
	};

	/**
	 * Stop the current segment recorder (its late slices are dropped by the superseded guard in its
	 * handler) and start a fresh one. A segment's slices are only ever its own recorder's from its first
	 * slice: trimming or clearing a running recorder's slices would strip the container header
	 * (WebM/MP4/Ogg) and leave the speech service an undecodable blob, so rotation — never trimming — is
	 * how idle stretches are shed.
	 */
	const beginSegment = (): boolean => {
		const old = recorderRef.current;
		if (old && old.state !== "inactive") old.stop();
		const recorder = openSegmentRecorder();
		if (recorder === null) return false;
		recorder.start(100);
		lastChunkAtRef.current = performance.now();
		return true;
	};

	const start = async () => {
		const generation = ++startGenerationRef.current;
		setError(null);
		cancelledRef.current = false;
		if (!navigator.mediaDevices?.getUserMedia) {
			setError(t("micSecure"));
			return;
		}
		// One mic in the page: a resumed pane arriving while another already listens says so instead of
		// opening a second stream. Claimed here, given back by whichever exit does not reach listening.
		if (micOwner !== null && micOwner !== micTokenRef.current) {
			setError(t("micOtherPane"));
			setState("idle");
			return;
		}
		micOwner = micTokenRef.current;
		const releaseIfMine = () => {
			if (micOwner === micTokenRef.current && startGenerationRef.current === generation) micOwner = null;
		};
		setState("starting");
		// Open the mic with the browser's DSP on (echo cancellation, noise suppression, gain control —
		// see microphoneConstraintAttempts): the processing happens in the capture path, so both the
		// recorder and the loudness detector hear the cleaned signal. A browser that hard-rejects a
		// constraint steps down the ladder to plainer audio; any other failure (refused permission, no
		// device) stops here instead of retrying.
		let stream: MediaStream | undefined;
		for (const constraints of microphoneConstraintAttempts()) {
			try {
				stream = await navigator.mediaDevices.getUserMedia(constraints);
				break;
			} catch (error) {
				if (generation !== startGenerationRef.current) return;
				if (cancelledRef.current) {
					releaseIfMine();
					setState("idle");
					return;
				}
				if (!isOverconstrainedError(error)) {
					releaseIfMine();
					setError(t("micRefused"));
					setState("idle");
					return;
				}
			}
		}
		if (stream === undefined) {
			releaseIfMine();
			setError(t("micRefused"));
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
			setError(t("noRecorder"));
			setState("idle");
			return;
		}
		streamRef.current = stream;
		// Whether echo cancellation demonstrably applied to this track arms barge-in at all (see the
		// slice handler): without it the speakers' own voice would trigger — and transcribe as — a turn.
		try {
			aecConfirmedRef.current = stream.getAudioTracks()[0]?.getSettings().echoCancellation === true;
		} catch {
			aecConfirmedRef.current = false;
		}
		bargeMsRef.current = 0;
		lastBargeAtRef.current = 0;
		echoFloorRef.current = 0;
		wasReadAloudRef.current = false;
		segmentSeededRef.current = false;
		segmentBargedRef.current = false;
		// The detector: loudness from an analyser on the same stream. Unavailable (no AudioContext)
		// just means the manual Stop ends segments.
		try {
			// Cast: the vendor-prefixed constructor is not in the standard lib types.
			const AC =
				(
					globalThis as {
						AudioContext?: typeof AudioContext;
						webkitAudioContext?: typeof AudioContext;
					}
				).AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
			if (AC) {
				const ctx = new AC();
				audioCtxRef.current = ctx;
				const source = ctx.createMediaStreamSource(stream);
				const analyser = ctx.createAnalyser();
				analyser.fftSize = 512;
				source.connect(analyser);
				analyserRef.current = analyser;
				void ctx.resume().catch(() => {});
			}
		} catch {
			analyserRef.current = null;
		}
		vadRef.current.reset();
		loopRef.current = true;
		if (!beginSegment()) {
			setError(t("recordingFailed"));
			teardown();
			return;
		}
		setState("listening");
	};

	/** Tap while listening: finish the current segment now (transcribed automatically) and stop listening. */
	const stopListening = () => {
		loopRef.current = false;
		const recorder = recorderRef.current;
		if (recorder && recorder.state !== "inactive") {
			recorder.stop();
		} else {
			teardown();
		}
	};

	// Listening begins here, on mount, when autoStart: the tap that turned hands-free on in this
	// composer, or a mount resuming it in this tab after a remount in the same session. A fresh tab
	// loading with hands-free remembered on mounts idle, until Dictate is tapped.
	const startRef = useRef(start);
	useLayoutEffect(() => {
		startRef.current = start;
	});
	useEffect(() => {
		if (!autoStart) return;
		void startRef.current();
	}, [autoStart]);

	useEffect(() => {
		return () => {
			cancelledRef.current = true;
			fetchRef.current?.abort();
			loopRef.current = false;
			releaseMic();
			const recorder = recorderRef.current;
			if (recorder && recorder.state !== "inactive") {
				recorder.onstop = null;
				try {
					recorder.stop();
				} catch {
					// Already stopped.
				}
			}
			stopStream();
		};
	}, [releaseMic, stopStream]);

	const label = state === "listening" ? t("stop") : state === "starting" ? t("starting") : t("dictate");

	return (
		<span className={styles.wrap}>
			<button
				type="button"
				className={styles.button}
				disabled={state === "starting"}
				onClick={() => {
					if (state === "listening") {
						stopListening();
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
 * stops a reply in progress.
 */
export function AutoReadFoot(props: AnswerFootProps) {
	const [handsFree] = useHandsFree();
	const { t } = useMessages(messages);
	const { BuiltIn, answer } = props;
	const chunks = useMemo(() => speechChunks(answer.markdown), [answer.markdown]);
	const [error, setError] = useState<string | null>(null);
	const cancelledRef = useRef(false);
	const audioRef = useRef<HTMLAudioElement | null>(null);
	const urlsRef = useRef<string[]>([]);
	const generationRef = useRef(0);
	const pendingRef = useRef<{ resolve: () => void } | null>(null);
	// Every speech fetch in flight (the current clip's plus its prefetch): stop must abort them all,
	// or a generation already under way runs to completion after a barge-in.
	const fetchControllersRef = useRef(new Set<AbortController>());
	const playStateRef = useRef<"idle" | "playing" | "held" | "done">("idle");
	const nextIndexRef = useRef(0);

	const revokeAll = () => {
		for (const url of urlsRef.current) URL.revokeObjectURL(url);
		urlsRef.current = [];
	};

	/** Tears down the in-flight playback (fetches aborted, audio paused) without deciding its fate. */
	const teardownPlayback = () => {
		cancelledRef.current = true;
		for (const controller of fetchControllersRef.current) controller.abort();
		fetchControllersRef.current.clear();
		generationRef.current += 1;
		pendingRef.current?.resolve();
		pendingRef.current = null;
		const audio = audioRef.current;
		if (audio) audio.pause();
		audioRef.current = null;
		revokeAll();
	};

	const stop = () => {
		READ_ALOUD.add(props.answer.key);
		playStateRef.current = "done";
		teardownPlayback();
		setError(null);
	};

	/** Barge-in pause: the reply waits held (its current chunk unplayed) until resume or drop. */
	const pausePlayback = () => {
		if (playStateRef.current !== "playing") return;
		playStateRef.current = "held";
		teardownPlayback();
	};

	/** The held reply is abandoned because the person's speech became the next turn. */
	const dropPlayback = () => {
		playStateRef.current = "done";
		teardownPlayback();
		setError(null);
	};

	const play = async () => {
		cancelledRef.current = false;
		generationRef.current += 1;
		const generation = generationRef.current;
		setError(null);
		readAloudCount += 1;
		// Barge-in controls for this playback: pause holds it, resume continues from the chunk that
		// was cut off, drop abandons it. Registered for this foot's life until done.
		const control: ReadAloudControl = {
			pause: () => pausePlayback(),
			resume: () => {
				if (playStateRef.current === "held") void playRef.current();
			},
			drop: () => dropPlayback(),
		};
		playStateRef.current = "playing";
		readAloudControl = control;
		// One chunk fetched as a playable blob URL, or null when stopped/superseded or the route answered
		// an error (already shown). The next chunk fetches while the current clip plays, so clips follow
		// back to back instead of a generation-length silence between them (a cold local TTS model can
		// take seconds per chunk, which reads as the reading having stopped).
		const fetchClip = async (chunk: string): Promise<string | null> => {
			const controller = new AbortController();
			fetchControllersRef.current.add(controller);
			let res: Response;
			try {
				res = await fetch(handsFreePlugin.route("speak"), {
					method: "POST",
					headers: { "Content-Type": "application/json", ...speechAuthHeaders() },
					body: JSON.stringify({ text: chunk }),
					signal: controller.signal,
				});
			} finally {
				fetchControllersRef.current.delete(controller);
			}
			if (cancelledRef.current || generationRef.current !== generation) return null;
			if (!res.ok) {
				const detail = await res.text().catch(() => "");
				if (cancelledRef.current || generationRef.current !== generation) return null;
				setError(messages.render(speechErrorMessage("Read-aloud", res.status, detail)));
				return null;
			}
			const blob = await res.blob();
			if (cancelledRef.current || generationRef.current !== generation) return null;
			const url = URL.createObjectURL(blob);
			urlsRef.current.push(url);
			return url;
		};
		let acquired = tryAcquirePlayback();
		try {
			// One voice at a time: wait for any other foot's playback (or held pause, which released
			// its turn) to finish before fetching or playing anything.
			if (!acquired) {
				await acquirePlayback();
				acquired = true;
			}
			if (cancelledRef.current || generationRef.current !== generation) {
				// Paused/dropped while waiting: nothing was fetched, nothing to play.
			} else {
				const startIndex = nextIndexRef.current;
				// Two-deep prefetch: synthesis runs several times faster than playback, but a single
				// slow chunk (model hiccup, degenerate text) must not stall the voice — keep the next
				// two clips in flight so one slow synthesis only eats slack, never audibly.
				const inFlight = new Map<number, Promise<string | null>>();
				const queued = (index: number): Promise<string | null> | undefined => {
					const text = chunks[index];
					if (text === undefined) return undefined;
					let pending = inFlight.get(index);
					if (!pending) {
						pending = fetchClip(text);
						// A prefetch never awaited (stopped, or an earlier clip failed) must not reject unhandled.
						pending.catch(() => {});
						inFlight.set(index, pending);
					}
					return pending;
				};
				queued(startIndex);
				queued(startIndex + 1);
				for (let index = startIndex; index < chunks.length; index++) {
					if (cancelledRef.current || generationRef.current !== generation) break;
					queued(index + 2);
					const clip = queued(index);
					const url = clip === undefined ? null : await clip;
					if (url === null) break;
					const audio = new Audio(url);
					audioRef.current = audio;
					await new Promise<void>((resolve, reject) => {
						pendingRef.current = { resolve };
						audio.onended = () => resolve();
						audio.onerror = () => reject(new Error("audio"));
						audio.play().catch(reject);
					});
					pendingRef.current = null;
					// Only a clip heard to its end advances: one cut off by a barge pause replays on resume.
					if (!cancelledRef.current && generationRef.current === generation) nextIndexRef.current = index + 1;
					URL.revokeObjectURL(url);
					const urlIndex = urlsRef.current.indexOf(url);
					if (urlIndex >= 0) urlsRef.current.splice(urlIndex, 1);
					if (cancelledRef.current || generationRef.current !== generation) break;
				}
			}
		} catch {
			if (!cancelledRef.current && generationRef.current === generation) {
				setError(t("readAloudUnreachable"));
			}
		} finally {
			if (acquired) releasePlayback();
			readAloudCount = Math.max(0, readAloudCount - 1);
			if (playStateRef.current === "playing") playStateRef.current = "done";
			if (playStateRef.current === "done" && readAloudControl === control) readAloudControl = null;
			if (generationRef.current === generation) {
				revokeAll();
			}
		}
	};

	useEffect(() => {
		return () => {
			// A mount replay leaves the reply held (resumable), not dropped: setup runs again here.
			if (playStateRef.current === "playing") playStateRef.current = "held";
			cancelledRef.current = true;
			for (const controller of fetchControllersRef.current) controller.abort();
			fetchControllersRef.current.clear();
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
	useLayoutEffect(() => {
		playRef.current = play;
	});
	// The foot mounts only once the answer is finished and revealed, with `arrived` already true for an
	// answer written in while shown — there is no false-to-true transition to watch. So the first pass
	// decides: an answer that arrives into a session already hands-free is read once, here; one that
	// was already on screen when hands-free turns on is not read (every such foot would speak at once).
	const startedRef = useRef(false);
	useEffect(() => {
		if (startedRef.current) return;
		startedRef.current = true;
		if (!handsFree || !props.arrived || chunks.length === 0 || READ_ALOUD.has(props.answer.key)) return;
		READ_ALOUD.add(props.answer.key);
		// Overtaken: a dictated turn was sent while this reply was still being generated — the person
		// already moved on, so this answer stands down (consuming the flag for the next reply).
		if (suppressNextReadAloudAt !== 0) {
			const fresh = Date.now() - suppressNextReadAloudAt < 120_000;
			suppressNextReadAloudAt = 0;
			if (fresh) return;
		}
		void playRef.current();
	}, [handsFree, props.arrived, props.answer.key, chunks.length]);

	const stopRef = useRef(stop);
	useLayoutEffect(() => {
		stopRef.current = stop;
	});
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

/**
 * What a dictated turn draws in the transcript: the person's words under their sender line, exactly
 * as a typed message draws — the hands-free note appended to the model's copy is never drawn. The
 * filter counts this entry kind as conversation (filter.ts), so spoken turns stay visible while
 * hands-free is on, like typed ones.
 */
function DictatedTurnBody({ entry }: EntryRendererProps<{ text: string; at: number }>) {
	return <span>{entry.data.text}</span>;
}

function SpeechSettingsPart({ held, readOnly }: ThingSettingsProps<typeof SpeechKind, typeof SETTINGS_READ>) {
	const action = useAction(held);
	const manage = held.can.manage;
	const { t } = useMessages(messages);
	const [local, setLocal] = useState<SpeechSettingsValue>(() => ({
		...DEFAULT_SETTINGS,
		...held.data,
	}));
	const [localError, setLocalError] = useState<string | null>(null);

	if (manage === undefined) {
		return <RowNote>{t("manageOnly")}</RowNote>;
	}

	const update = (field: keyof SpeechSettingsValue) => (value: string) => {
		setLocal((prev) => ({ ...prev, [field]: value }));
	};

	const save = () => {
		let clean: SpeechSettingsValue;
		try {
			clean = cleanSettings(local);
		} catch (error) {
			// The form shows the catalog words for the field the problem belongs to.
			if (error instanceof SettingsProblem) {
				setLocalError(
					error.field === "apiKeyRef"
						? t("badKeyRef")
						: t("badUrl", t(error.field === "sttUrl" ? "sttUrlLabel" : "ttsUrlLabel")),
				);
			} else {
				setLocalError(error instanceof Error ? error.message : String(error));
			}
			return;
		}
		setLocalError(null);
		action.run((ctx) => manage.setSettings(clean, ctx));
	};

	const error = localError ?? action.error;

	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				save();
			}}
		>
			<div inert={readOnly || undefined}>
				<RowList>
					<InputRow
						label={t("sttUrlLabel")}
						onChange={update("sttUrl")}
						placeholder="https://api.openai.com/v1"
						value={local.sttUrl}
					/>
					<InputRow label={t("sttModelLabel")} onChange={update("sttModel")} value={local.sttModel} />
					<InputRow
						label={t("ttsUrlLabel")}
						onChange={update("ttsUrl")}
						placeholder="https://api.openai.com/v1"
						value={local.ttsUrl}
					/>
					<InputRow label={t("ttsModelLabel")} onChange={update("ttsModel")} value={local.ttsModel} />
					<InputRow label={t("ttsVoiceLabel")} onChange={update("ttsVoice")} value={local.ttsVoice} />
					<InputRow
						label={t("apiKeyRefLabel")}
						onChange={update("apiKeyRef")}
						placeholder="$MY_SPEECH_KEY"
						secret
						value={local.apiKeyRef}
					/>
				</RowList>
			</div>
			<RowNote>{t("settingsHelp")}</RowNote>
			<Button disabled={readOnly || action.pending} pending={action.pending} type="submit">
				{t("saveSettings")}
			</Button>
			<ErrorLine text={error ?? undefined} />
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
	entryRenderer(self, DictatedTurn, DictatedTurnBody);
	self.contribute(Components, [componentOf(AnswerFoot, AutoReadFoot, { replaces: true })]);
	self.contribute(Translations, messages.translations);
});
