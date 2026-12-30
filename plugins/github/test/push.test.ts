// A first-push proposal (`proposePush`): the branch does not exist on GitHub yet, so there is no remote tip to
// diff against. The summary must be scoped at the merge-base with the default branch — listing only the commits
// and files the branch adds — never against the empty tree, which would ask a person to approve the whole
// ancestry and tree already on GitHub. A tip sharing no history with the default branch is refused instead.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { promisify } from "node:util";
import type { GithubRepo } from "../own.ts";
import { dropProposal, PROPOSAL_MS, proposePush, sweepStaleProposals } from "../push.ts";

const exec = promisify(execFile);

let dir = "";
let source = "";

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "pirome-github-push-test-"));
	source = join(dir, "repo");
	await exec("git", ["init", "-q", "-b", "main", source]);
	await writeFile(join(source, "existing.txt"), "already on main\n");
	await git(["add", "."]);
	await git(["commit", "-q", "-m", "base"]);
});

afterEach(async () => {
	await rm(dir, { recursive: true, force: true });
});

/** Runs git in the source repo, as the author of its commits. */
async function git(args: readonly string[]): Promise<string> {
	const { stdout } = await exec("git", [
		"-C",
		source,
		"-c",
		"user.name=Test",
		"-c",
		"user.email=test@example.com",
		...args,
	]);
	return String(stdout).trim();
}

/** The repository as the server rebuilt it from its pairing — here the local source stands in for GitHub. */
const repo: GithubRepo = { owner: "Octo", repo: "Repo", key: "octo/repo", remoteUrl: "" };

/** GitHub as the proposal reads it: the default branch is `main`; the proposed branch answers 404 (not pushed yet). */
function fakeGitHub(baseSha: string): typeof fetch {
	return (async (url: string | URL | Request) => {
		const href = String(url);
		if (href.endsWith("/repos/Octo/Repo"))
			return new Response(JSON.stringify({ default_branch: "main" }), { status: 200 });
		if (href.endsWith("/commits/main")) return new Response(JSON.stringify({ sha: baseSha }), { status: 200 });
		return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
	}) as typeof fetch;
}

it("scopes a first push at its merge-base with the default branch", async () => {
	const baseSha = await git(["rev-parse", "HEAD"]);
	await git(["checkout", "-q", "-b", "agent/test-push"]);
	await writeFile(join(source, "added.txt"), "new on the branch\n");
	await git(["add", "."]);
	await git(["commit", "-q", "-m", "branch work"]);
	const tip = await git(["rev-parse", "HEAD"]);
	// Main moves on after the branch left it: its later commit must not appear in (or pollute) the branch's diff.
	await git(["checkout", "-q", "main"]);
	await writeFile(join(source, "main-only.txt"), "main moved on\n");
	await git(["add", "."]);
	await git(["commit", "-q", "-m", "main work"]);
	await git(["checkout", "-q", "agent/test-push"]);
	const bundlePath = join(dir, "push.bundle");
	await git(["bundle", "create", bundlePath, "agent/test-push"]);

	const kept = await proposePush(
		{
			repo: { ...repo, remoteUrl: source },
			branch: "agent/test-push",
			bundle: await readFile(bundlePath),
			token: "test-token",
		},
		fakeGitHub(baseSha),
	);
	try {
		assert.equal(kept.summary.remoteTip, undefined, "a first push");
		assert.equal(kept.summary.base, baseSha, "scoped at the merge-base, not the empty tree and not main's later tip");
		assert.equal(kept.summary.tip, tip);
		assert.deepEqual(
			kept.summary.commits.map(({ message }) => message),
			["branch work"],
		);
		assert.deepEqual(kept.summary.files, [{ status: "A", path: "added.txt" }]);
	} finally {
		await dropProposal(kept);
	}
});

it("refuses a first push that shares no history with the default branch", async () => {
	const baseSha = await git(["rev-parse", "HEAD"]);
	await git(["checkout", "-q", "--orphan", "agent/test-orphan"]);
	await git(["rm", "-q", "-rf", "."]);
	await writeFile(join(source, "orphan.txt"), "unrelated history\n");
	await git(["add", "."]);
	await git(["commit", "-q", "-m", "orphan work"]);
	const bundlePath = join(dir, "push.bundle");
	await git(["bundle", "create", bundlePath, "agent/test-orphan"]);

	await assert.rejects(
		proposePush(
			{
				repo: { ...repo, remoteUrl: source },
				branch: "agent/test-orphan",
				bundle: await readFile(bundlePath),
				token: "test-token",
			},
			fakeGitHub(baseSha),
		),
		/shares no history with main/,
	);
});

it("counts the files beyond the listing cap instead of truncating silently", async () => {
	const baseSha = await git(["rev-parse", "HEAD"]);
	await git(["checkout", "-q", "-b", "agent/test-many-files"]);
	for (let i = 0; i < 305; i++) await writeFile(join(source, `file-${i}.txt`), "x\n");
	await git(["add", "."]);
	await git(["commit", "-q", "-m", "many files"]);
	const bundlePath = join(dir, "push.bundle");
	await git(["bundle", "create", bundlePath, "agent/test-many-files"]);

	const kept = await proposePush(
		{
			repo: { ...repo, remoteUrl: source },
			branch: "agent/test-many-files",
			bundle: await readFile(bundlePath),
			token: "test-token",
		},
		fakeGitHub(baseSha),
	);
	try {
		assert.equal(kept.summary.files.length, 301);
		assert.deepEqual(kept.summary.files.at(-1), { status: "", path: "…and 5 more" });
	} finally {
		await dropProposal(kept);
	}
});

it("sweeps proposal dirs older than the proposal window, keeping fresh ones", async () => {
	const stale = await mkdtemp(join(tmpdir(), "pirome-github-push-"));
	const fresh = await mkdtemp(join(tmpdir(), "pirome-github-push-"));
	const other = await mkdtemp(join(tmpdir(), "pirome-other-"));
	try {
		const longAgo = new Date(Date.now() - PROPOSAL_MS - 60_000);
		await utimes(stale, longAgo, longAgo);
		await utimes(other, longAgo, longAgo);
		await sweepStaleProposals();
		await assert.rejects(stat(stale), "the stale proposal dir is gone");
		await stat(fresh);
		await stat(other);
	} finally {
		await rm(stale, { recursive: true, force: true });
		await rm(fresh, { recursive: true, force: true });
		await rm(other, { recursive: true, force: true });
	}
});
