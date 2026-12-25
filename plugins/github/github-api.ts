// GitHub API calls with a credential's token, on the server only: the one place a token from the vault is
// turned into an Authorization header. Answers are JSON; failures are refusals in this plugin's own words with
// every trace of the token taken out (GitHub's own answer never reaches a page or a model verbatim).
import type { JsonValue } from "@earendil-works/pi-roam/v1";
import { GITHUB_API, Refusal, redact } from "./own.ts";

/** A fetch to test with, as the tests inject one (the real fetch by default). */
export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

/** One GitHub API request with `token`; answers its JSON, refusing in plain words on any other outcome. */
export async function githubJson(
	token: string,
	method: string,
	path: string,
	body?: unknown,
	fetchImpl: FetchFn = fetch,
): Promise<JsonValue> {
	const response = await fetchImpl(`${GITHUB_API}${path}`, {
		method,
		headers: {
			Authorization: `Bearer ${token}`,
			Accept: "application/vnd.github+json",
			"X-GitHub-Api-Version": "2022-11-28",
			"User-Agent": "pirome-github (Pi Roam)",
			...(body === undefined ? {} : { "Content-Type": "application/json" }),
		},
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
	}).catch(() => {
		throw new Refusal("GitHub could not be reached. Try again in a moment.");
	});
	const text = await response.text();
	if (!response.ok) {
		throw new Refusal(
			redact(
				`GitHub answered ${response.status} (${text.slice(0, 200)}). The token may lack access, or the repository may not exist.`,
				token,
			),
		);
	}
	try {
		return JSON.parse(text) as JsonValue;
	} catch {
		throw new Refusal("GitHub answered something that was not JSON.");
	}
}

/** Whether `token` reads `path` on GitHub, and its JSON when it may: a refusal to read is an answer, not an error. */
export async function githubTry(
	token: string,
	path: string,
	fetchImpl: FetchFn = fetch,
): Promise<{ readonly ok: boolean; readonly value?: JsonValue }> {
	try {
		return { ok: true, value: await githubJson(token, "GET", path, undefined, fetchImpl) };
	} catch {
		return { ok: false };
	}
}

/**
 * The GitHub login `token` belongs to, verified live: a token that GitHub refuses signs nothing in.
 * Its failures are this plugin's own words (`failures: "own"` on the flow).
 */
export async function verifyToken(token: string, fetchImpl: FetchFn = fetch): Promise<string> {
	const login = await githubJson(token, "GET", "/user", undefined, fetchImpl)
		.then((value) => (typeof value === "object" && value !== null && "login" in value ? value.login : undefined))
		.catch(() => {
			throw new Refusal(
				"GitHub did not accept that token. Check it has access to the repositories (a fine-grained token names them), then try again.",
			);
		});
	if (typeof login !== "string" || login === "") {
		throw new Refusal("GitHub did not say whose token that is. Try again.");
	}
	return login;
}
