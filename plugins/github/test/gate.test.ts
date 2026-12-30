// The push tool's gate end-to-end (`testServer` + the test model, copy of the dockhand e2e plumbing): the
// agent proposes a push from a bundle in its folder and calls push; the gate parks the call and asks on its
// card. Declined, the push never executes; approved, the gate passes it and the execution is attempted (the
// fake token's git push to the real remote then fails on its own). The changed-proposal branch (same call,
// different proposal after the ask) has no cheap end-to-end shape — a parked call's arguments are fixed —
// and the oversized-summary branch needs a >20k-characters listing; both sit behind the same key check.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	Request,
	RequestInbox,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { type CredentialId, CredentialKind } from "../contract.ts";
import { GITHUB_FLOW } from "../own.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const exec = promisify(execFile);

let t: TestServer;
let owner: PagePerson;
let home: WorkspaceId;
let credential: CredentialId;
let folder = "";
let testedRoot = "";

beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "pirome-github-gate-folder-"));
	// The session folder is a checkout with one pushed-ready branch and its bundle, as bash would leave it.
	const git = async (args: string[]) =>
		String(
			(await exec("git", ["-C", folder, "-c", "user.name=Test", "-c", "user.email=test@example.com", ...args]))
				.stdout,
		).trim();
	await exec("git", ["init", "-q", "-b", "main", folder]);
	await writeFile(join(folder, "existing.txt"), "base\n");
	await git(["add", "."]);
	await git(["commit", "-q", "-m", "base"]);
	await git(["checkout", "-q", "-b", "agent/test-gate"]);
	await writeFile(join(folder, "added.txt"), "branch work\n");
	await git(["add", "."]);
	await git(["commit", "-q", "-m", "branch work"]);
	await git(["bundle", "create", join(folder, "push.bundle"), "agent/test-gate"]);

	testedRoot = await mkdtemp(join(tmpdir(), "pirome-github-gate-test-"));
	await cp(ROOT, testedRoot, { recursive: true, filter: (src) => !src.includes("node_modules") });
	t = await testServer({ plugins: [testedRoot, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const pi = await things.pi({}, ctx);
		const folderId = ids.folder(folder);
		const made = await makeWorkspace(
			things,
			Project,
			{ workspace: pi, name: "Home", input: { folder: folderId }, by },
			ctx,
		);
		home = made.workspace;
		const vault = (await ctx.get(OneThing, { kind: FileVaultKind.name })).thing;
		await until(vault, (id) => id !== "", within("the file vault", ctx));
		const signIns = await ctx.get(CredentialSignIns, { person: owner.person });
		const attempt: AttemptId = await signIns.hold(
			{ flow: GITHUB_FLOW, credential: { type: "api_key", key: "tok-test-value" } },
			ctx,
		);
		const madeCredential = await makeThing(
			things,
			CredentialKind,
			{ workspace: home, name: "GitHub", input: { repos: ["octo/repo"], attempt }, by },
			ctx,
		);
		credential = madeCredential.thing as CredentialId;
	});
});
afterEach(async () => {
	await t?.close(context);
	await rm(folder, { recursive: true, force: true });
	await rm(testedRoot, { recursive: true, force: true });
});

function asServer<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(fn, context);
}
function as<T>(who: PagePerson, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.client(who, context).then((client) => client.root(fn, context));
}

/** A session in Home whose model proposes the bundle and calls push from one codemode script, then answers. */
async function sessionProposingPush(): Promise<SessionId> {
	const code = [
		`const proposed = await tools.pirome__github__credential__propose_push({ credential: ${JSON.stringify(credential)}, repo: "octo/repo", branch: "agent/test-gate", bundlePath: "push.bundle" });`,
		`return await tools.pirome__github__credential__push({ credential: ${JSON.stringify(credential)}, proposal: proposed.id });`,
	].join("\n");
	const provider = await testModelProvider(
		t,
		{ workspace: home, by: owner, script: [callAnswer("codemode", { code }), "Done."] },
		context,
	);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	return asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const made = await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace: home, name: "Errands", input: { model }, by },
			ctx,
		);
		return sessionOf(made.workspace);
	});
}

async function send(session: SessionId): Promise<ConversationView> {
	await as(owner, async (ctx) => {
		const feed = await mainOf(session, ctx);
		await withTicks(feed, "send")!.submit({ parts: ["Go."], whenBusy: "steer", requestId: uuidv7() }, ctx);
	});
	return answerIn(session);
}

function answerIn(session: SessionId): Promise<ConversationView> {
	return as(owner, async (ctx) => {
		const read = withTicks(await mainOf(session, ctx), "read")!;
		return (await until(read.view, (view) => answered(view as ConversationView | null), within("the answer", ctx)))!;
	}) as Promise<ConversationView>;
}

async function mainOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}

/** Whether the view's window holds the model's final answer text. */
function answered(view: ConversationView | null): boolean {
	return view?.entries.some((entry) => entry.kind === "pi.assistant" && textOf(entry) === "Done.") ?? false;
}

/** An answer's text: its message's text parts, joined. */
function textOf(entry: EntryRecord): string | undefined {
	const message = entry.model?.[0];
	if (message?.role !== "assistant") return undefined;
	return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

/** The approval request the owner is asked to answer: waits for it in their Inbox. */
function asked() {
	return as(owner, async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		const watching = await inbox.revision.watch(ctx);
		try {
			for (;;) {
				const revision = inbox.revision.value;
				const [row] = (await inbox.actionablePage({ limit: 10 }, ctx)).rows;
				if (row !== undefined) return row.request;
				await until(inbox.revision, (now) => now !== revision, within("the approval request", ctx));
			}
		} finally {
			await watching.stop();
		}
	});
}

/** The last tool result's text in the view (the push call's outcome, block or error). */
function lastToolResult(view: ConversationView): string {
	const results = view.entries.filter((entry) => entry.kind === "pi.tool-result");
	const message = (results.at(-1) as EntryRecord | undefined)?.model?.[0];
	if (message?.role !== "toolResult") return "";
	return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

it("parks the push on the person's card and refuses it when declined", async () => {
	const session = await sessionProposingPush();
	const answeredTurn = send(session);
	const request = await asked();
	await as(owner, async (ctx) => (await ctx.get(Request, { request })).decline!({}, ctx));
	const view = await answeredTurn;
	assert.match(lastToolResult(view), /not approved/, "the declined push never executed");
});

it("lets an approved push through the gate to execution", async () => {
	const session = await sessionProposingPush();
	const answeredTurn = send(session);
	const request = await asked();
	await as(owner, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { allow: true } }, ctx));
	const view = await answeredTurn;
	const result = lastToolResult(view);
	assert.doesNotMatch(result, /not approved/, "the gate passed the approved push");
	assert.match(result, /git failed|failed|Pushed/, "execution was attempted past the gate");
});
