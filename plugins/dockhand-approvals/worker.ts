// The Dockhand approvals plugin on a session's worker: the gate on the agent's Dockhand MCP calls, installed
// while the agents hold a rules thing (from the session or any place above it — the Homelab workspace).
//
// The gate is on a call only when it is a Dockhand write call the rules gate (`rules.ts`: a built-in Tier-1 write
// tool, or a tool a rule names): every other call, read-only Dockhand tools above all, returns at once. A gated
// call decides by the rules held: allow passes it, deny blocks it with the rule, ask parks it until a person
// answers. It asks by raising `DockhandApproval` from the call (its card shows under the call), and keeps the
// request, tool and argument summary in the call's task (a memo); Things signals the settlement to that task
// (`RequestSettled`, the type's `notice: false`), which wakes the call. A parked call runs its gate again on every
// wake (the answer, an install, a reopened harness): a pass reads the settlement and lets the call run or refuses
// it; one before it raises again (the same call, the same request: the status a restart may have missed) and parks
// again. A call whose arguments changed since it was asked about (an earlier hook rewrote them) is refused: an
// approval is for the arguments a person read. A rules change gives the part again: a call parked under the old
// rules is decided by the new ones on its next wake, and a question it no longer needs is withdrawn from the card
// and the Inbox.
//
// Knowing limits, carried over from the approvals recipe this adapts: a gate whose plugin is switched off is gone,
// and a call parked by it then runs without it — keep this plugin's enablement itself Admin-held. And the plugin
// widens nothing: a write tool the mcp-dockhand server has not registered (its `MCP_TOOLS_ALLOW` re-admission is
// Angel's to make in the Dockhand stack) never reaches the gate, because the call never reaches the agent.
import {
	type Context,
	contribute,
	defineFacet,
	type JsonValue,
	type RequestId,
	type SessionId,
	SessionRequestWrites,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	chord,
	hook,
	RequestSettled,
	type RequestSettledValue,
	raiseAsAgents,
	ToolTask,
	WorkerRuntime,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import { againAll, againWhen, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { DockhandApproval, RulesKind } from "./contract.ts";
import { dockhandApprovalsPlugin } from "./plugin.ts";
import { decide, dockhandTool, isGated, parseRules, type Rules } from "./rules.ts";
import { environmentOf, SUMMARY_MAX, summarizeArguments } from "./summary.ts";

/** Why the request is raised, as its card and the Inbox show it. */
const WHY = "The agent wants to run a Dockhand action the Dockhand rules ask about.";

/** The longest reason (`because`, the rule that asked) the request shows. */
const BECAUSE_MAX = 400;

/** What the gate asked about in a call's task: the request, the tool, and the summary a person reads in it.
 * `environment` is "" when the call carries none (a memo holds no optional). */
type Asked = {
	readonly request: RequestId;
	readonly tool: string;
	readonly summary: string;
	readonly environment: string;
};

/** The memo of a call's task holding its `Asked`. */
const ASKED = dockhandApprovalsPlugin.id("asked");

export default defineFacet((host) => {
	// The part reads `WorkerRuntime` (the session's id): a registry is read from an object's `self`.
	contribute(host, dockhandApprovalsPlugin.id("gate"), (self) => {
		const session = self.registry(WorkerRuntime).value.session;
		thingHarness(self, RulesKind, (things) => {
			const readable = things.flatMap((held) => {
				const read = withTicks(held.ref, "read");
				return read === undefined ? [] : [read];
			});
			if (readable.length === 0) return {};
			return {
				hooks: [
					gate(
						session,
						readable.map((read) => parseRules(read.rules.value)),
					),
				],
				// Each text as it is: a change gives the part again with the new rules.
				again: againAll(...readable.map((read) => againWhen([read.rules], (text) => text))),
			};
		});
	});
});

/** The gate on session `session`'s Dockhand write calls under `rules` (one parsed text per rules thing held). */
function gate(session: SessionId, rules: readonly Rules[]) {
	return hook(ToolTask, {
		beforeTool: async (call, api, context) => {
			const tool = dockhandTool(call.name);
			if (tool === undefined || !isGated(rules, tool)) return undefined;
			const summary = summarizeArguments(call.arguments);
			const environment = environmentOf(call.arguments);
			const asked = await api.memo<Asked>(ASKED, context);
			if (asked !== undefined && (asked.tool !== tool || asked.summary !== summary))
				return { block: "The Dockhand arguments changed after a person was asked about it." };
			const decision = decide(rules, tool, environment);
			if (decision.verdict !== "ask") {
				// Decided without the answer (the rules changed while it waited): the question goes.
				if (asked !== undefined) await withdraw(session, asked.request, context);
				if (decision.verdict === "allow") return undefined;
				return { block: `The Dockhand rules refuse this call (${decision.because}).` };
			}
			if (summary.length > SUMMARY_MAX)
				return { block: `This Dockhand call is too long to show a person whole (${summary.length} characters).` };
			const settled = asked === undefined ? undefined : await api.readSignal(RequestSettled, asked.request, context);
			if (settled?.kind === "value") return approved(settled.value) ? undefined : { block: refusal(settled.value) };
			// Not answered yet: raised from the call it gates; the same call raises the same request again.
			const gated = { conversationId: api.conversationId, callId: call.id, taskId: api.taskId };
			const input = {
				tool,
				argsSummary: summary,
				...(environment === undefined ? {} : { environment }),
				because: decision.because.slice(0, BECAUSE_MAX),
			};
			let receipt: Awaited<ReturnType<typeof raiseAsAgents>>;
			try {
				receipt = await raiseAsAgents(DockhandApproval, { input, why: WHY }, withRequestInvocation(gated, context));
			} catch (error) {
				// A pass while the type isn't back (its plugin reloading) waits on the request already asked.
				if (asked === undefined) throw error;
				return { sleep: { signals: [RequestSettled.key(asked.request)] } };
			}
			if (asked === undefined)
				await api.memo<Asked>(
					ASKED,
					{ request: receipt.request, tool, summary, environment: environment ?? "" },
					context,
				);
			// Closed with no wake to come (its session archived while it waited): refused, never parked for good.
			if (receipt.status !== "open" && receipt.status !== "resolved")
				return { block: refusal({ status: receipt.status }) };
			return { sleep: { signals: [RequestSettled.key(receipt.request)] } };
		},
	});
}

/** Whether a settlement says run it: resolved with a yes. */
function approved({ status, result }: RequestSettledValue): boolean {
	return status === "resolved" && isAllow(result);
}

/** Whether a resolved request's result is a yes (`{ allow: true }`): stored JSON. */
function isAllow(result: JsonValue | undefined): boolean {
	return typeof result === "object" && result !== null && "allow" in result && result.allow === true;
}

/** What the agent is told when its Dockhand action won't run. */
function refusal({ status }: Pick<RequestSettledValue, "status">): string {
	if (status === "expired") return "Nobody approved this Dockhand action in time.";
	if (status === "closed") return "The approval request was closed.";
	return "A person declined this Dockhand action.";
}

/** Withdraws request `request` of session `session`: no one is asked any more. One that can't be leaves it open. */
async function withdraw(session: SessionId, request: RequestId, context: Context): Promise<void> {
	try {
		await chord(async (ctx) => {
			await (await ctx.get(SessionRequestWrites, { session })).withdraw({ request }, ctx);
		}, context);
	} catch {
		// Only the question stays: the call is decided by the rules either way.
	}
}
