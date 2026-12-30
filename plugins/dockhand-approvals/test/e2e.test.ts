// The gate on a real server with real session workers (`testServer`) and the test model, against a fake
// Dockhand MCP server over stdio (`fake-dockhand.mjs`, logging every executed call): a read tool and an
// allowed write run at once; a write the rules ask about waits until the owner answers on its card or in their
// Inbox (yes: it runs once; no or a decline: it never reaches the server), also across a server restart, and
// runs once the rules allow it while it waits, its question withdrawn; one they deny never runs and asks nobody.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	Request,
	RequestInbox,
	type SessionId,
	sessionOf,
	type ThingId,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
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
import { RulesKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const STUB = fileURLToPath(new URL("./fake-dockhand.mjs", import.meta.url));

// pull_image allowed, restart_container asked, stop_stack denied, any other gated tool asked.
const RULES = "allow pull_image\nask restart_container\ndeny stop_stack\notherwise ask\n";

let t: TestServer;
let folder: FolderPath;
let owner: PagePerson;
let home: WorkspaceId;
let rules: ThingId;
let dockhandServer: ThingId;
let stubLog: string;
let testedRoot = "";

beforeEach(async () => {
	folder = ids.folder(await mkdtemp(join(tmpdir(), "dockhand-approvals-e2e-")));
	// The tested root is a copy without node_modules: the server scans plugin folders for nested plugins,
	// and this folder's own node_modules holds Pi Roam's built-ins.
	testedRoot = await mkdtemp(join(tmpdir(), "pirome-dockhand-approvals-test-"));
	await cp(ROOT, testedRoot, { recursive: true, filter: (src) => !src.includes("node_modules") });
	stubLog = join(folder, "calls.jsonl");
	t = await testServer({ plugins: [testedRoot, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	home = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const pi = await things.pi({}, ctx);
		const { workspace } = await makeWorkspace(
			things,
			Project,
			{ workspace: pi, name: "Home", input: { folder }, by },
			ctx,
		);
		// The fake Dockhand server for every session in Home: its tools install as mcp__Dockhand__<tool>.
		const server = await makeThing(
			things,
			McpServerKind,
			{
				workspace,
				name: "Dockhand",
				input: { transport: { kind: "stdio", command: "node", args: [STUB, stubLog] } },
				by,
			},
			ctx,
		);
		dockhandServer = server.thing;
		// The rules for every session in Home.
		const made = await makeThing(
			things,
			RulesKind,
			{ workspace, name: "Dockhand rules", input: { rules: RULES }, by },
			ctx,
		);
		rules = made.thing;
		return workspace;
	});
	// Until the fake server is connected and its tools listed, a session's model cannot call them.
	await asServer(async (ctx) => {
		const ref = await ctx.get(McpServerKind.contract, { workspace: home, thing: dockhandServer });
		const read = withTicks(ref, "read")!;
		await until(read.tools, (now) => Array.isArray(now) && now.length > 0, within("the fake Dockhand's tools", ctx));
	});
});

afterEach(async () => {
	await t?.close(context);
	await rm(folder, { recursive: true, force: true });
	await rm(testedRoot, { recursive: true, force: true });
});

it("runs a read tool at once, asking nobody", async () => {
	const session = await sessionCalling("mcp__Dockhand__list_containers", { environmentId: 3 });
	const view = await send(session);
	assert.deepEqual(
		await executed(),
		[{ tool: "list_containers", arguments: { environmentId: 3 } }],
		lastToolResult(view),
	);
	assert.equal(await inboxCount(), 0);
});

it("runs a write tool the rules allow without asking", async () => {
	const session = await sessionCalling("mcp__Dockhand__pull_image", { environmentId: 3, name: "alpine:latest" });
	await send(session);
	assert.deepEqual(await executed(), [{ tool: "pull_image", arguments: { environmentId: 3, name: "alpine:latest" } }]);
	assert.equal(await inboxCount(), 0);
});

it("runs an asked-about write once the owner says yes", async () => {
	const session = await sessionCalling("mcp__Dockhand__restart_container", { environmentId: 3, containerId: "media" });
	const answered = send(session);
	const request = await asked();
	assert.deepEqual(await executed(), [], "parked until answered: the server has not seen the call");
	assert.equal(await cardIn(session), request, "its card in the conversation, under the parked call");
	await as(owner, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { allow: true } }, ctx));
	const view = await answered;
	assert.deepEqual(await executed(), [
		{ tool: "restart_container", arguments: { containerId: "media", environmentId: 3 } },
	]);
	// `notice: false`: the parked call learned the answer itself; no status entry starts another turn.
	assert.ok(!view.entries.some((entry) => entry.kind === "pi.things.request-status"), "no status entry");
});

it("asks about a built-in write tool with no rule of its own (create_stack, otherwise ask)", async () => {
	const session = await sessionCalling("mcp__Dockhand__create_stack", { environmentId: 3, name: "scratch" });
	const answered = send(session);
	const request = await asked();
	assert.deepEqual(await executed(), [], "parked until answered");
	await as(owner, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { allow: true } }, ctx));
	await answered;
	assert.deepEqual(await executed(), [{ tool: "create_stack", arguments: { environmentId: 3, name: "scratch" } }]);
});

it("asks about exec_container, gated by default though no rule names it", async () => {
	const session = await sessionCalling("mcp__Dockhand__exec_container", { environmentId: 3, containerId: "media" });
	const answered = send(session);
	const request = await asked();
	assert.deepEqual(await executed(), [], "parked until answered");
	await as(owner, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { allow: true } }, ctx));
	await answered;
	assert.deepEqual(await executed(), [
		{ tool: "exec_container", arguments: { containerId: "media", environmentId: 3 } },
	]);
});

it("refuses a call too long to show a person whole, asking nobody", async () => {
	const session = await sessionCalling("mcp__Dockhand__create_stack", {
		environmentId: 3,
		name: "scratch",
		compose: "x".repeat(3_000),
	});
	const view = await send(session);
	assert.match(lastToolResult(view), /too long to show a person whole/);
	assert.deepEqual(await executed(), []);
	assert.equal(await inboxCount(), 0);
});

it("refuses a call nested too deeply to show a person whole, asking nobody", async () => {
	const deep = { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } };
	const session = await sessionCalling("mcp__Dockhand__restart_container", {
		environmentId: 3,
		containerId: "media",
		options: deep,
	});
	const view = await send(session);
	assert.match(lastToolResult(view), /nested too deeply to show a person whole/);
	assert.deepEqual(await executed(), []);
	assert.equal(await inboxCount(), 0);
});

it("refuses an asked-about write once the owner declines, so it never executes", async () => {
	const session = await sessionCalling("mcp__Dockhand__restart_container", { environmentId: 3, containerId: "media" });
	const answered = send(session);
	const request = await asked();
	await as(owner, async (ctx) => (await ctx.get(Request, { request })).decline!({}, ctx));
	const view = await answered;
	assert.deepEqual(await executed(), []);
	assert.match(lastToolResult(view), /declined this Dockhand action/);
});

it("refuses an asked-about write the owner answers no", async () => {
	const session = await sessionCalling("mcp__Dockhand__restart_container", { environmentId: 3, containerId: "media" });
	const answered = send(session);
	const request = await asked();
	await as(owner, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { allow: false } }, ctx));
	const view = await answered;
	assert.deepEqual(await executed(), []);
	assert.match(lastToolResult(view), /declined this Dockhand action/);
});

it("runs a parked write once the rules allow it, and withdraws the question it no longer needs", async () => {
	const session = await sessionCalling("mcp__Dockhand__restart_container", { environmentId: 3, containerId: "media" });
	const answered = send(session);
	await asked();
	await as(owner, async (ctx) => {
		const edit = withTicks(await ctx.get(RulesKind.contract, { workspace: home, thing: rules }), "edit")!;
		await edit.setRules({ rules: "allow restart_container\notherwise ask\n" }, ctx);
	});
	await answered;
	assert.equal((await executed()).length, 1);
	assert.equal(await inboxCount(), 0, "no one is asked about a call the rules decided");
});

it("refuses a parked write once the rules deny it, and withdraws the question", async () => {
	const session = await sessionCalling("mcp__Dockhand__restart_container", { environmentId: 3, containerId: "media" });
	const answered = send(session);
	await asked();
	await as(owner, async (ctx) => {
		const edit = withTicks(await ctx.get(RulesKind.contract, { workspace: home, thing: rules }), "edit")!;
		await edit.setRules({ rules: "deny restart_container\notherwise ask\n" }, ctx);
	});
	const view = await answered;
	assert.deepEqual(await executed(), []);
	assert.match(lastToolResult(view), /The Dockhand rules refuse this call/);
	assert.equal(await inboxCount(), 0, "no one is asked about a call the rules decided");
});

it("runs a parked write answered after the server restarted, exactly once", async () => {
	const session = await sessionCalling("mcp__Dockhand__restart_container", { environmentId: 3, containerId: "media" });
	// The answer is awaited after the restart: the server it waited on stops.
	send(session).catch(() => {});
	const request = await asked();
	t = await t.restart(context);
	await as(owner, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { allow: true } }, ctx));
	await answerIn(session);
	assert.equal((await executed()).length, 1);
});

it("refuses a write the rules deny, asking nobody", async () => {
	const session = await sessionCalling("mcp__Dockhand__stop_stack", { environmentId: 1, name: "media" });
	const view = await send(session);
	assert.match(lastToolResult(view), /The Dockhand rules refuse this call \(deny stop_stack\)/);
	assert.deepEqual(await executed(), []);
	assert.equal(await inboxCount(), 0);
});

/** The calls the fake Dockhand server actually executed, in order. */
async function executed(): Promise<unknown[]> {
	if (!existsSync(stubLog)) return [];
	const text = await readFile(stubLog, "utf8");
	return text
		.split("\n")
		.filter((line) => line.trim() !== "")
		.map((line) => JSON.parse(line) as unknown);
}

/** A session in Home whose model calls `tool` with `args` from a codemode script (MCP tools are only callable
 * there), then answers "Done.". */
async function sessionCalling(tool: string, args: Record<string, unknown>): Promise<SessionId> {
	const provider = await testModelProvider(
		t,
		{
			workspace: home,
			by: owner,
			script: [callAnswer("codemode", { code: `return await tools.${tool}(${JSON.stringify(args)})` }), "Done."],
		},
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

/** Sends the owner's input to `session` and waits for the agent's answer; the conversation's window then. */
async function send(session: SessionId): Promise<ConversationView> {
	await as(owner, async (ctx) => {
		const feed = await mainOf(session, ctx);
		await withTicks(feed, "send")!.submit({ parts: ["Go."], whenBusy: "steer", requestId: uuidv7() }, ctx);
	});
	return answerIn(session);
}

/** Waits for the agent's answer in `session`'s main conversation; the conversation's window then. */
function answerIn(session: SessionId): Promise<ConversationView> {
	return as(owner, async (ctx) => {
		const read = withTicks(await mainOf(session, ctx), "read")!;
		return (await until(read.view, (view) => answered(view as ConversationView | null), within("the answer", ctx)))!;
	}) as Promise<ConversationView>;
}

/** `session`'s main conversation, as the caller of `ctx` holds it. */
async function mainOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}

/** The request of the card placed in `session`'s main conversation: waits for it. */
function cardIn(session: SessionId) {
	return as(owner, async (ctx) => {
		const read = withTicks(await mainOf(session, ctx), "read")!;
		const card = (view: unknown) =>
			(view as ConversationView | null)?.entries.find((entry) => entry.kind === "pi.things.request");
		const view = await until(read.view, (now) => card(now) !== undefined, within("the request's card", ctx));
		return (card(view)?.data as { request: string }).request;
	});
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

/** How many requests the owner may answer now. */
function inboxCount() {
	return as(owner, async (ctx) => (await ctx.get(RequestInbox, {})).count({}, ctx));
}

/** Whether a conversation's window holds the agent's final answer. */
function answered(view: ConversationView | null): boolean {
	return view?.entries.some((entry) => entry.kind === "pi.assistant" && textOf(entry) === "Done.") ?? false;
}

/** The text of the window's last tool result. */
function lastToolResult(view: ConversationView): string {
	const results = view.entries.filter((entry) => entry.kind === "pi.tool-result");
	const message = (results.at(-1) as EntryRecord | undefined)?.model?.[0];
	if (message?.role !== "toolResult") return "";
	return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

/** An answer's text: its message's text parts, joined. */
function textOf(entry: EntryRecord): string | undefined {
	const message = entry.model?.[0];
	if (message?.role !== "assistant") return undefined;
	return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

function asServer<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(fn, context);
}

async function as<T>(who: PagePerson, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(who, context)).root(fn, context);
}
