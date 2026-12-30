// The GitHub credential's agent tools on a session's worker (`thingTools` on the kind, behind code mode):
// each opens the credential with the `use` tick and calls its server method — the token never reaches this
// side. The push tool is gated: its hook shows a person the proposal's exact commits and files (raised from
// the call, rc-approvals' pattern) and parks the call until answered. A bundle is made with the model's own
// bash (`git bundle create`, no credential involved) and read here from the session's folder.
import { readFile, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import {
	arr,
	type Context,
	contribute,
	defineFacet,
	int,
	invalid,
	obj,
	oneOf,
	opt,
	type RequestId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { conversationKey, type Location } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	chord,
	hook,
	RequestSettled,
	type RequestSettledValue,
	raiseAsAgents,
	ToolTask,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	SessionHarness,
	thingTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
	BUNDLE_MAX,
	Closed,
	// The credential argument's own schema (the branded id), so a tool's parameters validate, not cast.
	CredentialId,
	CredentialKind,
	IssueInfo,
	Merged,
	Opened,
	PUSH_TOOL,
	PushApproval,
	PushProposal,
	RepoInfo,
	RepoRef,
	SUMMARY_MAX,
} from "./contract.ts";
import { githubPlugin } from "./plugin.ts";

/** Where a conversation works now (`OpenHarness.location`); none when it works nowhere. */
type LocationOf = (conversation: ConversationId, context: Context) => Promise<Location | undefined>;

const FROM =
	"`credential` is that credential thing's id (from the things the session holds, or a make's answer); `repo` is its paired `owner/repo`";

export default defineFacet((host, self) => {
	contribute(host, githubPlugin.id("agent"), (agent) => {
		const harness = agent.registry(SessionHarness);
		const locationOf: LocationOf = async (conversation, context) =>
			harness.value?.location(conversationKey(conversation), context);
		thingTools(agent, CredentialKind, {
			description:
				"GitHub credentials: never push with bash (it has no token) — commit, bundle one branch (`git bundle create`), proposePush, then an approved push; pushable branches are `main` or `agent/<name>-<task>`, fast-forward only. Also read paired repositories, list/open/close issues and pull requests, and merge PRs. Tokens stay in Pi's vault.",
			tools: () => [readRepo(), listIssues(), open(), close(), merge(), proposePush(locationOf), push()],
			hooks: [pushGate],
		});
	});
	void self;
});

function readRepo() {
	return defineTool({
		name: "read-repo",
		description: `Reads one repository a GitHub credential serves (${FROM}). Answers its full name, description, default branch and open issue count.`,
		parameters: obj({ credential: CredentialId, repo: RepoRef }),
		replay: "safe",
		structuredOutputSchema: RepoInfo,
		execute: async ({ credential, repo }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(CredentialKind, credential, "use", ctx)).readRepo({ repo }, ctx),
					context,
				),
			),
	});
}

function listIssues() {
	return defineTool({
		name: "list-issues",
		description: `Lists a paired repository's issues and pull requests (${FROM}). Answers number, title, kind, state and address for each (at most 30).`,
		parameters: obj({ credential: CredentialId, repo: RepoRef, state: oneOf("open", "closed", "all") }),
		replay: "safe",
		structuredOutputSchema: arr(IssueInfo),
		execute: async ({ credential, repo, state }, _api, context) =>
			answered(
				await chord(
					async (ctx) =>
						(await getThingWith(CredentialKind, credential, "use", ctx)).listIssues({ repo, state }, ctx),
					context,
				),
			),
	});
}

function open() {
	return defineTool({
		name: "open",
		description: `Opens an issue, or a pull request (kind "pr" needs head; base defaults to the repository's default branch), on a paired repository (${FROM}). Answers its number and address.`,
		parameters: obj({
			credential: CredentialId,
			repo: RepoRef,
			kind: oneOf("issue", "pr"),
			title: str({ min: 1, max: 256 }),
			body: str({ max: 65_536 }),
			head: opt(str({ min: 1, max: 255 })),
			base: opt(str({ min: 1, max: 255 })),
		}),
		structuredOutputSchema: Opened,
		execute: async ({ credential, repo, kind, title, body, head, base }, _api, context) =>
			answered(
				await chord(
					async (ctx) =>
						(await getThingWith(CredentialKind, credential, "use", ctx)).open(
							{
								repo,
								kind,
								title,
								body,
								...(head === undefined ? {} : { head }),
								...(base === undefined ? {} : { base }),
							},
							ctx,
						),
					context,
				),
			),
	});
}

function close() {
	return defineTool({
		name: "close",
		description: `Closes an issue or pull request on a paired repository (${FROM}). Answers its number and state.`,
		parameters: obj({
			credential: CredentialId,
			repo: RepoRef,
			kind: oneOf("issue", "pr"),
			number: int({ min: 1 }),
		}),
		structuredOutputSchema: Closed,
		execute: async ({ credential, repo, kind, number }, _api, context) =>
			answered(
				await chord(
					async (ctx) =>
						(await getThingWith(CredentialKind, credential, "use", ctx)).close({ repo, kind, number }, ctx),
					context,
				),
			),
	});
}

function merge() {
	return defineTool({
		name: "merge",
		description: `Merges an open pull request on a paired repository (${FROM}). Answers whether it merged and the merge commit.`,
		parameters: obj({
			credential: CredentialId,
			repo: RepoRef,
			number: int({ min: 1 }),
			mergeMethod: oneOf("merge", "squash", "rebase"),
			sha: opt(str({ min: 7, max: 64 })),
		}),
		structuredOutputSchema: Merged,
		execute: async ({ credential, repo, number, mergeMethod, sha }, _api, context) =>
			answered(
				await chord(
					async (ctx) =>
						(await getThingWith(CredentialKind, credential, "use", ctx)).merge(
							{ repo, number, mergeMethod, ...(sha === undefined ? {} : { sha }) },
							ctx,
						),
					context,
				),
			),
	});
}

function proposePush(locationOf: LocationOf) {
	return defineTool({
		name: "propose-push",
		description: `Proposes pushing one branch of a paired repository (main or agent/<name>-<task> only, fast-forward only). First commit your work, bundle that branch alone with bash (git bundle create <path> <branch>), and pass its path relative to the session's folder. Answers tip, remote tip, commits and files; nothing pushes until the push tool's proposal is approved (${FROM}). Never push with bash: it has no token.`,
		parameters: obj({
			credential: CredentialId,
			repo: RepoRef,
			branch: str({ min: 1, max: 80 }),
			bundlePath: str({ min: 1, max: 1000 }),
		}),
		structuredOutputSchema: PushProposal,
		execute: async ({ credential, repo, branch, bundlePath }, api, context) => {
			const location = await locationOf(api.conversationId, context);
			const folder = location?.folder;
			if (folder === undefined)
				throw invalid("args", "github: this conversation works nowhere, so there is no checkout to bundle");
			const path = isAbsolute(bundlePath) ? resolve(bundlePath) : resolve(join(folder, bundlePath));
			// Segment-aware containment: a `..foo` file inside the folder is inside; `..` only escapes as a
			// whole segment (or an absolute relative result on another drive).
			const rel = relative(resolve(folder), path);
			if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
				throw invalid("args", "github: the bundle must be inside the session's folder");
			}
			const noBundle = () =>
				invalid(
					"args",
					`github: no bundle at ${bundlePath} — make one with bash first (git bundle create ${bundlePath} ${branch})`,
				);
			// Stat before reading: an oversized bundle is refused without ever loading it whole.
			const info = await stat(path).catch(() => undefined);
			if (info === undefined) throw noBundle();
			if (info.size > BUNDLE_MAX) throw invalid("args", "github: that bundle is too large to propose (over 32 MB)");
			let bundle: Uint8Array;
			try {
				bundle = await readFile(path);
			} catch {
				throw noBundle();
			}
			if (bundle.length > BUNDLE_MAX)
				throw invalid("args", "github: that bundle is too large to propose (over 32 MB)");
			return answered(
				await chord(
					async (ctx) =>
						(await getThingWith(CredentialKind, credential, "use", ctx)).proposePush(
							{ repo, branch, bundle },
							ctx,
						),
					context,
				),
			);
		},
	});
}

function push() {
	return defineTool({
		name: "push",
		description: `Pushes a proposePush proposal to GitHub once a person approves its exact commits and files (the call waits for their answer). Bash cannot push: it has no token (${FROM}).`,
		parameters: obj({ credential: CredentialId, proposal: str({ min: 1 }) }),
		structuredOutputSchema: obj({ message: str() }),
		execute: async ({ credential, proposal }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(CredentialKind, credential, "use", ctx)).push({ proposal }, ctx),
					context,
				),
			),
	});
}

/** What the gate asked about in a call's task: the request, and the proposal it identified (revision included). */
type Asked = { readonly request: RequestId; readonly key: string };

/** The memo of a call's task holding its `Asked`. */
const ASKED = githubPlugin.id("push-asked");

/** The words a person approves: the repository and branch, both tips, and the commits and files being sent. */
function summaryText(summary: Static<typeof PushProposal>): string {
	const lines = [
		`Push ${summary.branch} to ${summary.repo}`,
		`tip ${summary.tip.slice(0, 12)}${
			summary.remoteTip === undefined
				? ` (first push${summary.base === undefined ? "" : `; changes since ${summary.base.slice(0, 12)}`})`
				: `, fast-forwarding ${summary.remoteTip.slice(0, 12)}`
		}`,
		"",
		...summary.commits.map((c) => `  ${c.sha.slice(0, 12)} ${c.message}`),
		"",
		...summary.files.map((f) => `  ${f.status} ${f.path}`),
	];
	return lines.join("\n");
}

/** Whether a settlement says push it: resolved with a yes. */
function approved({ status, result }: RequestSettledValue): boolean {
	return (
		status === "resolved" &&
		typeof result === "object" &&
		result !== null &&
		"allow" in result &&
		result.allow === true
	);
}

/** The gate on the push tool: it parks the call, raises PushApproval from it, and lets it run or refuses it once settled. */
const pushGate = hook(ToolTask, {
	beforeTool: async (call, api, context) => {
		if (call.name !== PUSH_TOOL) return undefined;
		const credentialId = typeof call.arguments.credential === "string" ? call.arguments.credential : "";
		const credential = credentialId as CredentialId;
		const proposalId = typeof call.arguments.proposal === "string" ? call.arguments.proposal : "";
		if (credentialId === "" || proposalId === "")
			return { block: "github push: name the credential and the proposal." };
		const asked = await api.memo<Asked>(ASKED, context);
		// The proposal is read and keyed whole on every pass, before any settled pass: another proposal is
		// another question, and an approval is for the proposal a person was shown — one that changed under
		// the same call (rewritten arguments, a re-proposed tip) blocks even if the old question was settled
		// yes. The settled check below then decides only this exact proposal.
		let summary: Static<typeof PushProposal>;
		try {
			summary = await chord(
				async (ctx) =>
					(await getThingWith(CredentialKind, credential, "use", ctx)).proposalSummary(
						{ proposal: proposalId },
						ctx,
					),
				context,
			);
		} catch (error) {
			return { block: `github push: ${error instanceof Error ? error.message : "the proposal could not be read."}` };
		}
		const key = `${summary.id}:${summary.tip}:${summary.remoteTip ?? ""}`;
		if (asked !== undefined && asked.key !== key) {
			return { block: "github push: the proposal changed after a person was asked about it. Propose it again." };
		}
		const settled = asked === undefined ? undefined : await api.readSignal(RequestSettled, asked.request, context);
		if (settled?.kind === "value")
			return approved(settled.value) ? undefined : { block: "github push: the push was not approved." };
		const text = summaryText(summary);
		if (text.length > SUMMARY_MAX) {
			return { block: "github push: this proposal is too long to show a person whole. Push a smaller branch." };
		}
		const gated = { conversationId: api.conversationId, callId: call.id, taskId: api.taskId };
		let receipt: Awaited<ReturnType<typeof raiseAsAgents>>;
		try {
			receipt = await raiseAsAgents(
				PushApproval,
				{ input: { summary: text }, why: "The agent wants to push these commits to GitHub." },
				withRequestInvocation(gated, context),
			);
		} catch (error) {
			if (asked === undefined) throw error;
			return { sleep: { signals: [RequestSettled.key(asked.request)] } };
		}
		if (asked === undefined) await api.memo<Asked>(ASKED, { request: receipt.request, key }, context);
		if (receipt.status !== "open" && receipt.status !== "resolved") {
			return { block: "github push: the approval closed without an answer, so nothing was pushed." };
		}
		return { sleep: { signals: [RequestSettled.key(receipt.request)] } };
	},
});
