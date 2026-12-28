// The Dockhand approvals plugin on the server: the rules, a value per rules thing, and the approval request's
// type. The gate raises its requests from the worker, and Things wakes the parked call when one settles: nothing
// more here. The plugin registers no tools and touches no MCP server: which Dockhand tools exist at all is the
// mcp-dockhand stack's own `MCP_TOOLS_ALLOW` setting, a change Angel makes server-side.
import { defineFacet, str } from "@earendil-works/pi-roam/v1";
import { serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import { DockhandApproval, RulesKind } from "./contract.ts";
import { dockhandApprovalsPlugin } from "./plugin.ts";
import { DEFAULT_RULES } from "./rules.ts";

/** A rules thing's text. Named apart from the kind: a kind and a value of one plugin can't share a name. */
const Rules = dockhandApprovalsPlugin.thingValue(RulesKind, "text", {
	version: 1,
	schema: str(),
	empty: DEFAULT_RULES,
});

export default defineFacet((host, self) => {
	serveRequestTypes(self, [DockhandApproval]);
	thingServer(host, RulesKind, {
		values: [Rules],
		implement: ({ thing, self }) => {
			const rules = Rules.at(self, thing);
			return {
				rules: () => rules.value,
				setRules: ({ rules: text }, ctx) => rules.update(() => text, ctx),
			};
		},
		/** A rules thing made with a text starts with it; without one, with `DEFAULT_RULES`. */
		making: async ({ thing, input }, ctx) => {
			if (input.rules !== undefined) await Rules.start(thing, input.rules, ctx);
		},
	});
});
