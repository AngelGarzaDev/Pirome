// The pure rules (own.ts): which repositories a credential may serve, which branches may be pushed, and how a
// token may travel with git — only to github.com over https, only in the environment, never in a URL or a log.
import assert from "node:assert/strict";
import { it } from "node:test";
import { isPushBranch, normalizeRepo, repoKeysOf } from "../own.ts";

it("normalizes owner/repo and strict github.com addresses, nothing else", () => {
	assert.deepEqual(normalizeRepo("Octo/Repo"), {
		owner: "Octo",
		repo: "Repo",
		key: "octo/repo",
		remoteUrl: "https://github.com/Octo/Repo.git",
	});
	assert.equal(normalizeRepo("https://github.com/octo/repo.git")?.key, "octo/repo");
	assert.equal(normalizeRepo("https://github.com/octo/repo/")?.key, "octo/repo");
	for (const bad of [
		"repo",
		"a/b/c",
		"https://example.com/octo/repo.git",
		"http://github.com/octo/repo.git",
		"https://tok@github.com/octo/repo.git",
		"https://github.com/octo/repo.git?x=1",
		"ssh://git@github.com/octo/repo.git",
		"../repo",
		"",
		42,
		undefined,
	]) {
		assert.equal(normalizeRepo(bad), undefined, String(bad));
	}
});

it("keys pairings case-insensitively, as written otherwise", () => {
	assert.deepEqual(repoKeysOf(["Octo/Repo", "  other/Thing "]), ["octo/repo", "other/thing"]);
});

it("pushes only main and agent/<name>-<task> branches", () => {
	assert.equal(isPushBranch("main"), true);
	assert.equal(isPushBranch("agent/alice-fix-login"), true);
	for (const bad of ["master", "feature/x", "agent/alice", "agent/", "main ", "x".repeat(81)]) {
		assert.equal(isPushBranch(bad), false, bad);
	}
});
