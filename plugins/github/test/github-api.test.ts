// GitHub API calls with a fake fetch: a refused answer is a coded refusal whose words carry no trace of
// the token, `verifyToken` extracts the login, and the caller's abort signal reaches the fetch.
import assert from "node:assert/strict";
import { it } from "node:test";
import { refused } from "@earendil-works/pi-roam/v1/testing";
import { githubJson, verifyToken } from "../github-api.ts";

const TOKEN = "tok-live-secret-value";

it("refuses a non-OK answer with the token redacted out of it", async () => {
	const fetchImpl = (async () =>
		new Response(JSON.stringify({ message: `bad credentials ${TOKEN}` }), { status: 401 })) as typeof fetch;
	await refused(githubJson(TOKEN, "GET", "/repos/octo/repo", undefined, fetchImpl), "invalid", "answeredStatus");
});

it("extracts the login a token belongs to", async () => {
	const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
		assert.equal((init?.headers as Record<string, string>).Authorization, `Bearer ${TOKEN}`);
		return new Response(JSON.stringify({ login: "octo" }), { status: 200 });
	}) as typeof fetch;
	assert.equal(await verifyToken(TOKEN, fetchImpl), "octo");
});

it("refuses a token GitHub will not name, with the rejected key", async () => {
	const fetchImpl = (async () => new Response(JSON.stringify({}), { status: 200 })) as typeof fetch;
	await refused(verifyToken(TOKEN, fetchImpl), "invalid", "tokenUnknown");
});

it("threads the caller's abort signal into the fetch", async () => {
	let seen: AbortSignal | undefined;
	const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
		seen = init?.signal ?? undefined;
		return new Response(JSON.stringify({ login: "octo" }), { status: 200 });
	}) as typeof fetch;
	const controller = new AbortController();
	await verifyToken(TOKEN, fetchImpl, controller.signal);
	assert.equal(seen, controller.signal);
});
