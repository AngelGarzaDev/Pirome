// GitHub API calls with a credential's token, on the server only: the one place a token from the vault is
// turned into an Authorization header. Answers are JSON; failures are `invalid` refusals carrying their
// catalogued message, with every trace of the token taken out (GitHub's own answer never reaches a page or
// a model verbatim beyond the redacted snippet the message names).
import { invalid, type JsonValue } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { redact } from "./own.server.ts";
import { GITHUB_API } from "./own.ts";

/** A fetch to test with, as the tests inject one (the real fetch by default). */
export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

/** An unreachable GitHub (or an aborted call): the refusal a person can retry. */
function unreachable(): ReturnType<typeof invalid> {
	return invalid("args", "github: GitHub could not be reached. Try again in a moment.", {
		message: messages.message("unreachable"),
	});
}

/** One GitHub API request with `token`; answers its JSON, refusing in plain words on any other outcome. */
export async function githubJson(
	token: string,
	method: string,
	path: string,
	body?: unknown,
	fetchImpl: FetchFn = fetch,
	signal?: AbortSignal,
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
		...(signal === undefined ? {} : { signal }),
	}).catch(() => {
		throw unreachable();
	});
	const text = await response.text();
	if (!response.ok) {
		const detail = redact(text.slice(0, 200), token);
		throw invalid(
			"args",
			`github: GitHub answered ${response.status} (${detail}). The token may lack access, or the repository may not exist.`,
			{ message: messages.message("answeredStatus", String(response.status), detail) },
		);
	}
	try {
		return JSON.parse(text) as JsonValue;
	} catch {
		throw invalid("args", "github: GitHub answered something that was not JSON.", {
			message: messages.message("notJson"),
		});
	}
}

/** Whether `token` reads `path` on GitHub, and its JSON when it may: a refusal to read is an answer, not an error. */
export async function githubTry(
	token: string,
	path: string,
	fetchImpl: FetchFn = fetch,
	signal?: AbortSignal,
): Promise<{ readonly ok: boolean; readonly value?: JsonValue }> {
	try {
		return { ok: true, value: await githubJson(token, "GET", path, undefined, fetchImpl, signal) };
	} catch {
		return { ok: false };
	}
}

/**
 * The GitHub login `token` belongs to, verified live: a token that GitHub refuses signs nothing in.
 * Its failures carry their catalogued message (the sign-in flow shows the refusal's own words).
 */
export async function verifyToken(token: string, fetchImpl: FetchFn = fetch, signal?: AbortSignal): Promise<string> {
	const login = await githubJson(token, "GET", "/user", undefined, fetchImpl, signal)
		.then((value) => (typeof value === "object" && value !== null && "login" in value ? value.login : undefined))
		.catch(() => {
			throw invalid(
				"args",
				"github: GitHub did not accept that token. Check it has access to the repositories (a fine-grained token names them), then try again.",
				{ message: messages.message("tokenRejected") },
			);
		});
	if (typeof login !== "string" || login === "") {
		throw invalid("args", "github: GitHub did not say whose token that is. Try again.", {
			message: messages.message("tokenUnknown"),
		});
	}
	return login;
}
