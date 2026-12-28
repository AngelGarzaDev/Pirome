// What a person is shown about a gated Dockhand call: a stable, human-readable rendering of its arguments — and
// nothing else. Pure, no Pi Roam import: the worker's gate summarizes with it, the tests call it.
//
// Safety: the summary is the input of the approval request, so it must never carry a secret. Values under a key
// that names one (password, secret, token, credential, api key, authorization, cookie) are replaced before
// rendering, whatever the tool. Most built-in tools take ids and names only; stack creation and compose updates
// can carry larger payloads, which makes the cap and redaction load-bearing. Raw arguments are never logged or
// stored beyond this summary (and the call's own
// tool card, which the platform already shows).

/** The longest summary a person is asked about: a longer one can't be shown whole, so the gate refuses the call
 * instead of asking about a rendering it truncated. Well under the approvals recipe's 20,000-character command
 * limit: most Dockhand arguments here are ids and names, a few hundred characters at most. */
export const SUMMARY_MAX = 2_000;

/** Keys whose values never reach a person: replaced in every summary. */
const SECRET_KEY = /pass(word)?|secret|token|credential|api[_-]?key|authorization|cookie/i;

/** Argument keys carrying the Dockhand environment, best first: upstream's canonical `environmentId` leads, the
 * spellings other tools in the set use follow. */
const ENVIRONMENT_KEYS: readonly string[] = [
	"environmentId",
	"environment_id",
	"environmentID",
	"envId",
	"env_id",
	"environment",
	"environmentName",
	"environment_name",
];

/** The call's environment as a string (its id, usually), or `undefined` when the arguments carry none. */
export function environmentOf(arguments_: unknown): string | undefined {
	if (typeof arguments_ !== "object" || arguments_ === null || Array.isArray(arguments_)) return undefined;
	const record = arguments_ as Record<string, unknown>;
	for (const key of ENVIRONMENT_KEYS) {
		const value = environmentValue(record[key]);
		if (value !== undefined) return value;
	}
	return undefined;
}

function environmentValue(value: unknown): string | undefined {
	if (typeof value === "string") return value === "" ? undefined : value;
	if (typeof value === "number") return String(value);
	if (typeof value === "object" && value !== null && !Array.isArray(value)) {
		const record = value as Record<string, unknown>;
		return environmentValue(record.id) ?? environmentValue(record.name);
	}
	return undefined;
}

/** A stable rendering of a call's arguments: object keys sorted at every depth, secret-named values redacted,
 * anything JSON can't say shown as its type. Two calls with the same arguments summarize identically — the gate
 * compares summaries to tell an approval's arguments from changed ones. */
export function summarizeArguments(arguments_: unknown): string {
	return render(arguments_, 0, new Set());
}

function render(value: unknown, depth: number, seen: Set<object>): string {
	if (value === null) return "null";
	if (typeof value === "string") return JSON.stringify(value);
	if (typeof value === "number" || typeof value === "boolean") return JSON.stringify(value);
	if (value === undefined) return "undefined";
	if (typeof value !== "object") return typeof value;
	if (depth >= 6) return "[…]";
	if (seen.has(value)) return "[circular]";
	seen.add(value);
	try {
		if (Array.isArray(value)) return `[${value.map((each) => render(each, depth + 1, seen)).join(", ")}]`;
		const record = value as Record<string, unknown>;
		const entries = Object.keys(record)
			.sort()
			.map(
				(key) =>
					`${JSON.stringify(key)}: ${SECRET_KEY.test(key) ? '"[redacted]"' : render(record[key], depth + 1, seen)}`,
			);
		return `{${entries.join(", ")}}`;
	} finally {
		seen.delete(value);
	}
}
