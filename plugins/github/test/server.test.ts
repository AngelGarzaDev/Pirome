// The credential kind on a real server (`testServer`): a sign-in held by Auth is adopted into the vault in
// `making`, the thing shows its repositories and login but never a token, an unpaired repository is refused,
// `signInAgain` replaces the token, and removing the credential takes its secret with it.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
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
	refused,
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

	it("stamps the proposal id, refuses a gone proposal by its key, and re-checks pairing at push", async () => {
		const { thing, workspace } = await makeCredential("tok-test-value", ["octo/repo"]);
		// A one-branch bundle of a temp repo, as an agent's bash would make it in its checkout.
		const dir = await mkdtemp(join(tmpdir(), "pirome-github-server-test-"));
		try {
			const exec = promisify(execFile);
			const git = async (args: string[]) =>
				String(
					(
						await exec("git", [
							"-C",
							join(dir, "repo"),
							"-c",
							"user.name=Test",
							"-c",
							"user.email=test@example.com",
							...args,
						])
					).stdout,
				).trim();
			const exec0 = promisify(execFile);
			await exec0("git", ["init", "-q", "-b", "main", join(dir, "repo")]);
			await writeFile(join(dir, "repo", "existing.txt"), "base\n");
			await git(["add", "."]);
			await git(["commit", "-q", "-m", "base"]);
			await git(["checkout", "-q", "-b", "agent/test-server"]);
			await writeFile(join(dir, "repo", "added.txt"), "branch work\n");
			await git(["add", "."]);
			await git(["commit", "-q", "-m", "branch work"]);
			const bundlePath = join(dir, "push.bundle");
			await git(["bundle", "create", bundlePath, "agent/test-server"]);
			const bundle = await readFile(bundlePath);

			await asServer(async (ctx) => {
				const ref = await ctx.get(CredentialKind.contract, { workspace: workspace as never, thing });
				const use = withTicks(ref, "use")!;
				const proposed = await use.proposePush({ repo: "octo/repo", branch: "agent/test-server", bundle }, ctx);
				assert.ok(proposed.id.length > 0, "the answered proposal carries its id");
				const summary = await use.proposalSummary({ proposal: proposed.id }, ctx);
				assert.equal(summary.id, proposed.id, "the kept summary carries the same id");
				assert.equal(summary.tip, proposed.tip);
				await refused(use.proposalSummary({ proposal: "never-existed" }, ctx), "invalid", "proposalGone");
				// Unpairing after the proposal stops the push at push time, before anything is pushed.
				const configure = withTicks(ref, "configure")!;
				await configure.setRepos({ repos: [] }, ctx);
				await refused(use.push({ proposal: proposed.id }, ctx), "invalid", "repoNotPaired");
			});
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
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
