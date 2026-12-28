// The plugin's texts people read: its kind's title and ticks, the rules' Settings part, the approval request.

import { dockhandApprovalsPlugin } from "./plugin.ts";

export const messages = dockhandApprovalsPlugin.messages({
	en: {
		kindTitle: "Dockhand rules",
		tickRead: "Read",
		tickEdit: "Edit",
		rules: "Rules",
		rulesHelp:
			"One rule per line: allow, ask or deny a Dockhand tool, optionally narrowed with environment=<id or name>, and otherwise allow, ask or deny for a gated tool no rule matches. The strictest rule that matches wins. Read-only tools are never gated.",
		problems: (lines: string) => `Not a rule, skipped: line ${lines}`,
		save: "Save",
		requestTitle: "Approve a Dockhand action",
	},
});
