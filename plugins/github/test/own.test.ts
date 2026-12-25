// The pure rules (own.ts): which repositories a credential may serve, which branches may be pushed, and how a
// token may travel with git — only to github.com over https, only in the environment, never in a URL or a log.
import assert from "node:assert/strict";
import { it } from "node:test";
import { isPushBranch, normalizeRepo, redact, repoKeysOf, tokenGitConfig } from "../own.ts";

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

it("offers the token only to github.com over https, in the environment", () => {
	const env = tokenGitConfig("https://github.com/octo/repo.git", "tok123");
	assert.deepEqual(env, {
		GIT_CONFIG_COUNT: "1",
		GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader",
		GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from("x-access-token:tok123").toString("base64")}`,
	});
	for (const remote of [
		"https://example.com/octo/repo.git",
		"http://github.com/octo/repo.git",
		"https://user@github.com/octo/repo.git",
		"git@github.com:octo/repo.git",
		"not a url",
	]) {
		assert.equal(tokenGitConfig(remote, "tok123"), undefined, remote);
	}
});

it("redacts a token and its encoded form from failures", () => {
	const encoded = Buffer.from("x-access-token:tok123").toString("base64");
	const out = redact(`failed with tok123 and ${encoded} inside`, "tok123");
	assert.equal(out.includes("tok123"), false);
	assert.equal(out.includes(encoded), false);
	assert.equal(redact("unchanged", ""), "unchanged");
});
