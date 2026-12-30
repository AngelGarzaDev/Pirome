// What a person is shown about a gated Dockhand call: a stable, human-readable rendering of its arguments — and
// nothing else. Pure, no Pi Roam import: the worker's gate summarizes with it, the tests call it.
//
// Safety: the summary is the input of the approval request, so it must never knowingly carry a secret. Values
// under a key that names one (password, secret, token, credential, api key, authorization, cookie, private or
// signing key, bearer, jwt, …) are replaced before rendering; so are the values of env-var pairs (`{key, value}`
// / `{name, value}` objects whose name looks secret-bearing, shouts in SCREAMING_SNAKE, or carries upstream's
// own `isSecret: true`), credentials embedded in string payloads (`PASSWORD=…` lines in a compose or raw .env
// body, `user:password@` URLs, PEM blocks, JWTs, `dh_…` API tokens, long credential-shaped strings).
// Redaction stays a heuristic, not a guarantee — `create_stack` and
// `update_stack_compose` payloads are exactly where a novel secret spelling could still slip through, and the
// raw arguments remain visible on the call's own tool card, which the platform already shows. Most built-in
// tools take ids and names only; the stack payloads are what the cap and redaction are load-bearing for.
//
// The rendering is capped and honest about its own limits: `assessArguments` reports `tooLong` (the rendering
// stopped at the cap) and `hidden` (part of the arguments couldn't be shown whole — a container nested past
// the depth limit, a cycle, a non-JSON value, a non-finite number). The gate refuses a call it cannot show a
// person whole instead of asking about a collapsed rendering, and compares summaries to tell an approval's
// arguments from changed ones, so neither flag may quietly pass. Raw arguments are never logged or stored
// beyond this summary (and the call's own tool card).

import { SUMMARY_MAX } from "./contract.ts";

/** The cap this rendering stops at (defined in contract.ts, where the request schema's bound lives). */
export { SUMMARY_MAX };

/** What a rendering of one call's arguments came to: its text, and whether showing it whole failed. */
export type ArgumentAssessment = {
	readonly summary: string;
	/** Part of the arguments is not in the summary (too deep, circular, or not JSON-sayable): never ask about it. */
	readonly hidden: boolean;
	/** The summary hit the length cap and stopped early: never ask about it. */
	readonly tooLong: boolean;
};

/** Keys whose values never reach a person: replaced in every summary. Deliberately broad — over-redacting an
 * `author` or a `passing` grade name costs less than leaking a credential. */
const SECRET_KEY =
	/pass|secret|token|credential|api[_-]?key|authorization|cookie|private[_-]?key|signing[_-]?key|access[_-]?key|bearer|jwt|auth|cert|ssh|encryption|dsn/i;

/** The call's environment as a string, or `undefined` when the arguments carry none. mcp-dockhand's tools carry
 * exactly one spelling, `environmentId` (a number upstream); reading any other key would let a decoy argument
 * the called tool ignores steer an `environment=` rule or mislabel the card, so no other key is consulted. */
export function environmentOf(arguments_: unknown): string | undefined {
	if (typeof arguments_ !== "object" || arguments_ === null || Array.isArray(arguments_)) return undefined;
	const value = (arguments_ as Record<string, unknown>).environmentId;
	if (typeof value === "string") return value === "" ? undefined : value;
	if (typeof value === "number" && Number.isFinite(value)) return String(value);
	return undefined;
}

/** A stable rendering of a call's arguments, capped at `SUMMARY_MAX`: object keys sorted at every depth,
 * secret-named values redacted, anything JSON can't say shown as its type. Two calls with the same arguments
 * summarize identically while neither is hidden or too long — the gate compares summaries to tell an
 * approval's arguments from changed ones, and refuses the hidden or too-long ones outright. */
export function summarizeArguments(arguments_: unknown): string {
	return assessArguments(arguments_).summary;
}

/** `summarizeArguments` with its limits stated: the gate asks only when nothing is hidden and nothing ran long. */
export function assessArguments(arguments_: unknown): ArgumentAssessment {
	const sink: Sink = { parts: [], length: 0, hidden: false, tooLong: false };
	render(arguments_, 0, new Set(), sink);
	return { summary: sink.parts.join("") + (sink.tooLong ? "…" : ""), hidden: sink.hidden, tooLong: sink.tooLong };
}

type Sink = { parts: string[]; length: number; hidden: boolean; tooLong: boolean };

function emit(sink: Sink, text: string): void {
	if (sink.tooLong) return;
	if (sink.length + text.length > SUMMARY_MAX) {
		sink.tooLong = true;
		return;
	}
	sink.parts.push(text);
	sink.length += text.length;
}

function render(value: unknown, depth: number, seen: Set<object>, sink: Sink): void {
	if (sink.tooLong) return;
	if (value === null) {
		emit(sink, "null");
		return;
	}
	if (typeof value === "string") {
		const scrubbed = scrubString(value);
		// A huge leaf is capped before it is stringified whole: JSON length is never shorter than the raw
		// text, so past the cap the `tooLong` outcome (and the emitted prefix) is the same either way.
		emit(sink, JSON.stringify(scrubbed.length > SUMMARY_MAX ? scrubbed.slice(0, SUMMARY_MAX) : scrubbed));
		return;
	}
	if (typeof value === "number") {
		// JSON.stringify renders NaN/Infinity as `null`: say so via `hidden` rather than collide with a real null.
		if (!Number.isFinite(value)) sink.hidden = true;
		emit(sink, JSON.stringify(value));
		return;
	}
	if (typeof value === "boolean") {
		emit(sink, JSON.stringify(value));
		return;
	}
	if (value === undefined) {
		emit(sink, "undefined");
		return;
	}
	if (typeof value !== "object") {
		// bigint/function/symbol render as their type only: two different values would read identically.
		sink.hidden = true;
		emit(sink, typeof value);
		return;
	}
	if (depth >= 6) {
		sink.hidden = true;
		emit(sink, "[…]");
		return;
	}
	if (seen.has(value)) {
		sink.hidden = true;
		emit(sink, "[circular]");
		return;
	}
	seen.add(value);
	try {
		if (Array.isArray(value)) {
			emit(sink, "[");
			value.forEach((each, index) => {
				if (index > 0) emit(sink, ", ");
				render(each, depth + 1, seen, sink);
			});
			emit(sink, "]");
			return;
		}
		const record = value as Record<string, unknown>;
		const redacted = redactedKeys(record);
		emit(sink, "{");
		Object.keys(record)
			.sort()
			.forEach((key, index) => {
				if (index > 0) emit(sink, ", ");
				emit(sink, `${JSON.stringify(key)}: `);
				if (redacted.has(key)) emit(sink, '"[redacted]"');
				else render(record[key], depth + 1, seen, sink);
			});
		emit(sink, "}");
	} finally {
		seen.delete(value);
	}
}

/** The keys of one object whose values are replaced: secret-naming keys, plus an env-var pair's `value` when
 * the pair's own name/key says the value is sensitive (or upstream marked the pair `isSecret`). */
function redactedKeys(record: Record<string, unknown>): ReadonlySet<string> {
	const redacted = new Set(Object.keys(record).filter((key) => SECRET_KEY.test(key)));
	const named =
		typeof record.name === "string" ? record.name : typeof record.key === "string" ? record.key : undefined;
	if (
		"value" in record &&
		(record.isSecret === true ||
			(named !== undefined && (SECRET_KEY.test(named) || /^[A-Z][A-Z0-9_]*_[A-Z0-9_]+$/.test(named))))
	)
		redacted.add("value");
	return redacted;
}

/** Credential assignments inside a string payload (a compose body, a raw .env file), passwords inside URLs,
 * PEM blocks, JWTs and Dockhand API tokens (`dh_…`), and long mixed-class token-shaped strings, replaced
 * before rendering: a secret under an innocent key like `compose` still never reaches the card. Only the
 * value goes; the line's shape (which variable, YAML or .env) stays readable. A pure-hex string (a Docker
 * container id, a digest) is never token-scrubbed: the approver has to be able to tell which container a
 * call names, and an id is not a credential. */
function scrubString(value: string): string {
	const withoutBlocks = value
		.replace(/-----BEGIN [A-Z0-9 ]*-----.*?-----END [A-Z0-9 ]*-----/gs, "[redacted]")
		.replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*\b/g, "[redacted]")
		.replace(/\bdh_[A-Za-z0-9_-]{16,}\b/g, "[redacted]");
	const lines = withoutBlocks.split("\n").map((line) => {
		const assignment = line.match(
			/^(\s*(?:-\s*)?["']?)([A-Za-z0-9_.-]*?(?:pass|secret|token|credential|api[_-]?key|authorization|cookie|private[_-]?key|signing[_-]?key|access[_-]?key|bearer|jwt|auth|cert|ssh|encryption|dsn)[A-Za-z0-9_.-]*)(["']?\s*[:=]\s*)\S.*$/i,
		);
		if (assignment !== null) return `${assignment[1]}${assignment[2]}${assignment[3]}[redacted]`;
		return line;
	});
	return lines
		.join("\n")
		.replace(/(\/\/[^/\s:@]+:)[^/\s@]+@/g, "$1[redacted]@")
		.replace(/[A-Za-z0-9+/=_-]{40,}/g, (token) =>
			/^[0-9a-f]+$/i.test(token) || !(/[a-z]/.test(token) && /[A-Z]/.test(token) && /\d/.test(token))
				? token
				: "[redacted]",
		);
}
