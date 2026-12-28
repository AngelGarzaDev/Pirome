// The plugin's texts people read: its kind's title and ticks, the rules' Settings part, the approval request.

import { dockhandApprovalsPlugin } from "./plugin.ts";

export const messages = dockhandApprovalsPlugin.messages({
	en: {
		kindTitle: "Dockhand rules",
		tickRead: "Read",
		tickEdit: "Edit",
		rules: "Rules",
		rulesHelp:
			"One rule per line: allow, ask or deny a Dockhand tool, optionally narrowed with environment=<environmentId>, and otherwise allow, ask or deny for a gated tool no rule matches. Every Dockhand tool is gated except the known read-only ones, unless a rule names a read tool too. Within one text an environment-narrowed rule beats an unnarrowed one for its environment; across rules things the strictest verdict wins.",
		problems: (lines: string) => `Not a rule, skipped: line ${lines}`,
		save: "Save",
		requestTitle: "Approve a Dockhand action",
	},
});
