// Dockhand rules: which Dockhand MCP write calls an agent runs at once, which wait for a person, and which it may
// not run. Pure, no Pi Roam import: the worker's gate decides with it, the page checks a text with it, the tests
// call it.
//
// A rules text is one rule per line:
//
//   allow|ask|deny <tool-pattern> [environment=<env-pattern>]
//   otherwise allow|ask|deny
//
// Blank lines and `#` comments are ignored. A tool pattern matches the bare Dockhand tool name (`restart_container`);
// `*` matches any text, so `*_container` matches every container tool. An `environment=` narrowing (its alias is
// `env=`) matches the call's environment (its `environmentId` argument, as a string) only when both tool and
// environment patterns match; a call with no environment never matches a narrowed rule. `otherwise` is the verdict
// for a gated tool no pattern matches (`ask` without the line).
//
// Which calls the gate is on at all is separate from the verdict: a tool is gated when it is one of the built-in
// write tools (`WRITE_TOOLS`, the set Angel re-admits server-side) or when a rule names it (a pattern that
// matches it). Every other Dockhand call — the read-only tools under `MCP_READ_ONLY` above all — passes untouched,
// whatever `otherwise` says. Adding a tool to the gate is therefore a rules edit, not a code change: one
// `ask <tool>` line gates it (its verdict may be allow or deny). The strictest verdict wins across rules texts
// (deny over ask over allow). Within a text, an environment-narrowed rule beats an unnarrowed one (it is the more
// specific intent: `allow restart_container environment=3` softens the broad `ask restart_container` for that
// environment only), and within each of those tiers deny wins over ask over allow, so a broad `allow *_stack`
// cannot soften a specific `ask restart_stack`.
//
// Rules are a convenience, not a sandbox: an `allow` is a standing yes for every matching call, in every session
// below the rules thing's place. Allow narrowly.

/** A rule's verdict; also what an unmatched gated tool gets (`otherwise`). */
export type Verdict = "allow" | "ask" | "deny";

/** One parsed rule: its verdict, its patterns as written, and their matchers. */
export type Rule = {
	readonly verdict: Verdict;
	readonly pattern: string;
	readonly matches: RegExp;
	/** The `environment=` narrowing's matcher, when the rule carries one. */
	readonly environment?: RegExp;
};

/** A parsed rules text: its rules in order, the verdict for an unmatched gated tool, and the lines it couldn't read. */
export type Rules = {
	readonly rules: readonly Rule[];
	readonly otherwise: Verdict;
	readonly problems: readonly { readonly line: number; readonly text: string }[];
};

/** What `decide` answers: the verdict, and the rule that gave it (none: `otherwise`). */
export type Decision = { readonly verdict: Verdict; readonly because: string };

/** The Dockhand write tools this gate is on by default: the set Angel re-admits under read-only mode with
 * exact names in the mcp-dockhand stack's `MCP_TOOLS_ALLOW`. Until a tool is registered server-side the gate has
 * nothing to gate, which is expected: the plugin never widens MCP registration itself. */
export const WRITE_TOOLS: readonly string[] = [
	"start_container",
	"stop_container",
	"restart_container",
	"start_stack",
	"stop_stack",
	"restart_stack",
	"create_stack",
	"update_stack_compose",
	"pull_image",
	"update_container",
	"scan_image",
];

/** The rules a new rules thing starts with: every built-in write tool asked about, nothing auto-approved. */
export const DEFAULT_RULES = `# One rule per line: allow, ask or deny a Dockhand tool, optionally
# narrowed with environment=<id or name> (for example environment=3).
# The strictest rule that matches wins: deny, then ask, then allow.
# Read-only Dockhand tools are never gated, whatever otherwise says.
ask start_container
ask stop_container
ask restart_container
ask start_stack
ask stop_stack
ask restart_stack
ask create_stack
ask update_stack_compose
ask pull_image
ask update_container
ask scan_image
# Example, once environments are known: allow restarts on one host, ask on the rest.
# allow restart_container environment=3
otherwise ask
`;

const VERDICTS: readonly Verdict[] = ["allow", "ask", "deny"];

/** Parses a rules text; a line it can't read is listed in `problems` and otherwise skipped. */
export function parseRules(text: string): Rules {
	const rules: Rule[] = [];
	const problems: { line: number; text: string }[] = [];
	let otherwise: Verdict = "ask";
	text.split("\n").forEach((raw, index) => {
		const line = raw.trim();
		if (line === "" || line.startsWith("#")) return;
		const [word = "", ...rest] = line.split(/\s+/);
		const verdict = VERDICTS.find((each) => each === rest[0]);
		if (word === "otherwise" && rest.length === 1 && verdict !== undefined) otherwise = verdict;
		else if (isVerdict(word) && rest.length >= 1 && rest.length <= 2) {
			const [pattern = "", narrowing] = rest;
			const environment = narrowing?.startsWith("environment=")
				? narrowing.slice("environment=".length)
				: narrowing?.startsWith("env=")
					? narrowing.slice("env=".length)
					: undefined;
			if (pattern !== "" && (narrowing === undefined || (environment !== undefined && environment !== "")))
				rules.push({
					verdict: word,
					pattern,
					matches: matcher(pattern),
					...(environment === undefined ? {} : { environment: matcher(environment) }),
				});
			else problems.push({ line: index + 1, text: raw });
		} else problems.push({ line: index + 1, text: raw });
	});
	return { rules, otherwise, problems };
}

/** The bare Dockhand tool of an installed MCP tool name (`mcp__Dockhand__restart_container` →
 * `restart_container`), or `undefined` for any other tool. The server segment is case-insensitive and may carry a
 * disambiguating hash suffix (`mcp__Dockhand-ab12__…` spellings aside, `_` between words: `Dockhand_3fa9c1`), as
 * Pi names a second server of one alias. */
export function dockhandTool(name: string): string | undefined {
	const parts = name.split("__");
	if (parts[0] !== "mcp" || parts.length < 3) return undefined;
	const server = parts[1] ?? "";
	if (!/^dockhand(?:_[A-Za-z0-9]+)?$/i.test(server)) return undefined;
	const tool = parts.slice(2).join("__");
	return tool === "" ? undefined : tool;
}

/** Whether the gate is on `tool` under any of `rules` (one parsed text per rules thing held): a built-in write
 * tool, or a tool some rule's pattern matches. Everything else passes untouched — the gate never sees it. */
export function isGated(rules: readonly Rules[], tool: string): boolean {
	if (WRITE_TOOLS.includes(tool)) return true;
	return rules.some((each) => each.rules.some((rule) => rule.matches.test(tool)));
}

/** The verdict for `tool` (on `environment`, when the call carries one) under every one of `rules` (a parsed text
 * per rules thing held): the strictest. Only meaningful for a gated tool (`isGated`); the gate asks first. */
export function decide(rules: readonly Rules[], tool: string, environment?: string): Decision {
	const [first, ...rest] = rules.map((each) => decideOne(each, tool, environment));
	if (first === undefined) return { verdict: "ask", because: "no rules" };
	return rest.reduce((strictest, each) => (rank(each.verdict) > rank(strictest.verdict) ? each : strictest), first);
}

function isVerdict(word: string): word is Verdict {
	return VERDICTS.some((each) => each === word);
}

function rank(verdict: Verdict): number {
	return VERDICTS.indexOf(verdict);
}

/** One rules text's verdict for `tool`: the environment-narrowed matches first, then the unnarrowed ones (deny
 * over ask over allow within each tier — a narrowed rule is the more specific intent), then `otherwise`. */
function decideOne(rules: Rules, tool: string, environment: string | undefined): Decision {
	for (const narrowed of [true, false]) {
		for (const verdict of ["deny", "ask", "allow"] as const) {
			const rule = rules.rules.find(
				(each) =>
					each.verdict === verdict &&
					each.matches.test(tool) &&
					(narrowed
						? each.environment !== undefined && environment !== undefined && each.environment.test(environment)
						: each.environment === undefined),
			);
			if (rule !== undefined)
				return {
					verdict,
					because:
						rule.environment === undefined
							? `${verdict} ${rule.pattern}`
							: `${verdict} ${rule.pattern} (environment)`,
				};
		}
	}
	return { verdict: rules.otherwise, because: `otherwise ${rules.otherwise}` };
}

/** A pattern's matcher over a whole name: `*` matches any text, everything else is literal. */
function matcher(pattern: string): RegExp {
	const body = pattern
		.split("*")
		.map((piece) => piece.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
		.join(".*");
	return new RegExp(`^${body}$`, "s");
}
