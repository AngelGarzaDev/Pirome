// The Dockhand approvals plugin's contract. Data only: every facet imports it.
//
// - `RulesKind` (`pirome.dockhand-approvals.rules`): a rules text (`rules.ts` says its form). A thing at a place —
//   the Homelab workspace — applies to every session below it; with several, each must allow a call (the strictest
//   verdict wins). Admins of a place make and edit one; people and agents read it (agents hold it, which installs
//   the gate on their Dockhand calls).
// - `DockhandApproval` (`pirome.dockhand-approvals.dockhand`): the request a person answers on its card or in the
//   Inbox: run this Dockhand action, yes or no. Raised by the gate from the call it parks, so its card shows under
//   that call; `notice: false`: its settlement wakes the parked call (`RequestSettled`) instead of starting a turn.
//   Its input is the tool, a capped summary of the arguments (secret-naming values replaced; `summary.ts` says
//   how far that promise goes), the environment when the call carries one, and the rule that asked.

import { admin, bool, editor, method, obj, opt, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { dockhandApprovalsPlugin } from "./plugin.ts";

/**
 * The approval request's field caps, named once here (the schema's bounds and the worker's truncations
 * read the same values): a longer tool/environment/because is shown truncated on the card, never a raise
 * that fails validation.
 */
export const TOOL_MAX = 128;
export const ENVIRONMENT_MAX = 128;
export const BECAUSE_MAX = 400;

/**
 * The longest argument summary a person is asked about: a longer one can't be shown whole, so the gate
 * refuses the call instead of asking about a rendering it truncated (summary.ts renders under this cap).
 */
export const SUMMARY_MAX = 2_000;

/** A rules text: at most 20,000 characters. */
export const RulesText = str({ max: 20_000 });

/** The Dockhand rules: a text, read by people and agents, set by people with Edit (Admin). */
export const RulesKind = dockhandApprovalsPlugin.thing("rules", {
	version: 1,
	make: { atLeast: admin },
	state: { rules: str() },
	methods: {
		/** Replaces the rules text. */
		setRules: method(obj({ rules: RulesText })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["rules"], atLeast: viewer },
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "setRules"], atLeast: admin },
	},
	input: obj({ rules: opt(RulesText) }),
});

/** Run this Dockhand action? A person in the session who may Edit there (Editor or above) answers; the first
 * answer settles it. Approving a homelab write is a configuration-grade act, so mere Participants — who can
 * read the card and the conversation, but not configure the place — cannot settle it. */
export const DockhandApproval = dockhandApprovalsPlugin.request("dockhand", {
	version: 1,
	input: obj({
		tool: str({ max: TOOL_MAX }),
		argsSummary: str({ max: SUMMARY_MAX }),
		environment: opt(str({ max: ENVIRONMENT_MAX })),
		because: str({ max: BECAUSE_MAX }),
	}),
	answer: obj({ allow: bool() }),
	answeredBy: { atLeast: editor },
	// Raised by the session's agents, from the call the gate parks: its card shows under that call.
	raisedBy: "agents",
	workerRaise: true,
	// The parked call learns the answer itself (`RequestSettled`): no status entry, so no turn of its own.
	notice: false,
	// A day, not the seven-day default: the request record carries the argument summary, and an approval
	// nobody has answered within a day is refused (settled expired) rather than left askable — and its
	// summary retained — for a week.
	lasts: 86_400_000,
	title: messages.message("requestTitle"),
	describe: ({ tool, argsSummary, environment }) =>
		environment === undefined ? `${tool}: ${argsSummary}` : `${tool} on ${environment}: ${argsSummary}`,
	waiting: "Waiting for a person to approve this Dockhand action",
});
