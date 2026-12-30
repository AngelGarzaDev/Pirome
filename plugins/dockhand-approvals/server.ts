// The Dockhand approvals plugin on the server: the rules, a value per rules thing, and the approval request's
// type. The gate raises its requests from the worker, and Things wakes the parked call when one settles: nothing
// more here. The plugin registers no tools and touches no MCP server: which Dockhand tools exist at all is
// the `deploy/dockhand/` stack's registration, a change Angel makes server-side.
//
// A rules text with lines that aren't rules is refused here, at making and at `setRules` alike: the gate skips
// such lines, so accepting one would let a typo silently drop the rule its author meant to save (and, under
// `otherwise allow`, turn a mistyped `deny` into an allow). The Settings page names the lines while typing; the
// server is the backstop for every other writer.
import { defineFacet, invalid, str } from "@earendil-works/pi-roam/v1";
import { serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import { DockhandApproval, RulesKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { dockhandApprovalsPlugin } from "./plugin.ts";
import { DEFAULT_RULES, parseRules } from "./rules.ts";

/** A rules thing's text. Named apart from the kind: a kind and a value of one plugin can't share a name. */
const Rules = dockhandApprovalsPlugin.thingValue(RulesKind, "text", {
	version: 1,
	schema: str(),
	empty: DEFAULT_RULES,
});

/** Throws unless `text` parses clean: every line a rule, a comment, or blank (one `otherwise` at most). */
function checked(text: string): string {
	const { problems } = parseRules(text);
	if (problems.length > 0) {
		const lines = problems.map(({ line }) => line).join(", ");
		throw invalid("args", `dockhand-approvals: not rules, skipped lines would be lost — line ${lines}`, {
			message: messages.message("problems", lines),
		});
	}
	return text;
}

export default defineFacet((host, self) => {
	serveRequestTypes(self, [DockhandApproval]);
	thingServer(host, RulesKind, {
		values: [Rules],
		implement: ({ thing, self }) => {
			const rules = Rules.at(self, thing);
			return {
				rules: () => rules.value,
				setRules: ({ rules: text }, ctx) => rules.update(() => checked(text), ctx),
			};
		},
		/** A rules thing made with a text starts with it; without one, with `DEFAULT_RULES`. */
		making: async ({ thing, input }, ctx) => {
			if (input.rules !== undefined) await Rules.start(thing, checked(input.rules), ctx);
		},
	});
});
