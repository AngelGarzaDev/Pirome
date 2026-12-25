// The credential kind on a real server (`testServer`): a sign-in held by Auth is adopted into the vault in
// `making`, the thing shows its repositories and login but never a token, an unpaired repository is refused,
// `signInAgain` replaces the token, and removing the credential takes its secret with it.
import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import {
	owner as machineOwner,
	type PagePerson,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type CredentialId, CredentialKind } from "../contract.ts";
import { GITHUB_FLOW } from "../own.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let owner: PagePerson;

let testedRoot = "";
beforeEach(async () => {
	// The tested root is a copy without node_modules: the server scans plugin folders for nested plugins,
	// and this folder's own node_modules holds Pi Roam's built-ins.
	testedRoot = await mkdtemp(join(tmpdir(), "pirome-github-test-"));
	await cp(ROOT, testedRoot, { recursive: true, filter: (src) => !src.includes("node_modules") });
	t = await testServer({ plugins: [testedRoot] }, context);
	owner = await machineOwner(t, context);
});
afterEach(async () => {
	await t.close(context);
	await rm(testedRoot, { recursive: true, force: true });
});

function asServer<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(fn, context);
}
function as<T>(who: PagePerson, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.client(who, context).then((client) => client.root(fn, context));
}

/** Holds a finished sign-in of the owner's (as Auth's own make does), answering its attempt id. */
async function heldAttempt(token: string): Promise<AttemptId> {
	return asServer(async (ctx) => {
		const signIns = await ctx.get(CredentialSignIns, { person: owner.person });
		return signIns.hold({ flow: GITHUB_FLOW, credential: { type: "api_key", key: token } }, ctx);
	});
}

/** Makes the credential at Global for the owner, signed in with `token`, serving `repos`. */
async function makeCredential(token: string, repos: string[]): Promise<{ thing: CredentialId; workspace: string }> {
	const attempt = await heldAttempt(token);
	return asServer(async (ctx) => {
		// The file vault is made when its kind registers; a put before it is provisioned is refused.
		const vault = (await ctx.get(OneThing, { kind: FileVaultKind.name })).thing;
		await until(vault, (id) => id !== "", within("the file vault", ctx));
		const things = await ctx.get(Things, {});
		const workspace = await things.pi({}, ctx);
		const { thing } = await makeThing(
			things,
			CredentialKind,
			{ workspace, name: "GitHub", input: { repos, attempt }, by: { kind: "person", person: owner.person } },
			ctx,
		);
		return { thing: thing as CredentialId, workspace };
	});
}

describe("a GitHub credential", () => {
	it("is made by adopting the sign-in, and shows no token", async () => {
		const { thing, workspace } = await makeCredential("tok-test-value", ["Octo/Repo"]);
		await asServer(async (ctx) => {
			const ref = await ctx.get(CredentialKind.contract, { workspace: workspace as never, thing });
			await until(ref.hasToken!, (v) => v === true, within("the stored token", ctx));
			assert.deepEqual(ref.repos!.value, ["Octo/Repo"]);
			assert.equal("token" in ref, false);
			// The attempt was spent by the make: a second make with it is refused.
			await assert.rejects(
				makeThing(
					await ctx.get(Things, {}),
					CredentialKind,
					{
						workspace: workspace as never,
						name: "Again",
						input: { repos: [], attempt: "never-held" as AttemptId },
						by: { kind: "person", person: owner.person },
					},
					ctx,
				),
			);
		});
	});

	it("refuses a repository it is not paired with, and tests a refused token without leaking it", async () => {
		const { thing, workspace } = await makeCredential("tok-test-value", ["octo/repo"]);
		await asServer(async (ctx) => {
			const ref = await ctx.get(CredentialKind.contract, { workspace: workspace as never, thing });
			await assert.rejects(ref.readRepo!({ repo: "octo/other" }, ctx));
			const tested = await ref.test!({}, ctx);
			assert.equal(tested.login, "");
			assert.deepEqual(tested.repos, [{ repo: "octo/repo", ok: false, name: "" }]);
			assert.equal(JSON.stringify(tested).includes("tok-test-value"), false);
		});
	});

	it("replaces its repositories and its token, for whoever may configure and sign in", async () => {
		const { thing, workspace } = await makeCredential("tok-one", ["octo/repo"]);
		const attempt = await heldAttempt("tok-two");
		await as(owner, async (ctx) => {
			const ref = await ctx.get(CredentialKind.contract, { workspace: workspace as never, thing });
			const configure = withTicks(ref, "configure")!;
			assert.deepEqual(await configure.setRepos({ repos: ["octo/repo", "octo/other"] }, ctx), [
				"octo/repo",
				"octo/other",
			]);
			const signIn = withTicks(ref, "signIn")!;
			await signIn.signInAgain({ attempt }, ctx);
		});
		await asServer(async (ctx) => {
			const ref = await ctx.get(CredentialKind.contract, { workspace: workspace as never, thing });
			await until(ref.repos!, (v) => Array.isArray(v) && v.length === 2, within("the paired repositories", ctx));
		});
	});

	it("takes its secret with it when removed", async () => {
		const { thing, workspace } = await makeCredential("tok-test-value", ["octo/repo"]);
		await asServer(async (ctx) => {
			const things = await ctx.get(Things, {});
			await things.remove({ thing }, ctx);
			await assert.rejects(ctx.get(CredentialKind.contract, { workspace: workspace as never, thing }));
		});
	});
});
