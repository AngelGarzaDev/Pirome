// Hands-free dictation capture helpers (page): the utterance detector and the mic/DSP ladder.
// Pure over their inputs (levels, errors, mime probes): no timers or DOM of their own, so they
// unit-test on their own; web.tsx drives them from the recorder callbacks.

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
