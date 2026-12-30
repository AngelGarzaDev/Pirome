// The server-only rules (own.server.ts): how a token may travel with git — only to github.com over https,
// only in the environment — and how failures are scrubbed of it. (Split from own.test.ts when the functions
// moved out of the page-imported own.ts.)
import assert from "node:assert/strict";
import { it } from "node:test";
import { redact, tokenGitConfig } from "../own.server.ts";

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
