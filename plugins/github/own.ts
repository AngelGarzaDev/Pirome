// The plugin's own pure rules (no I/O, no facet imports, so every facet may import them): which repositories a
// credential serves, which branches may be pushed, and how a token may travel with git. Ported from Pi Durable
// Harness's git policy (`src/git/git-policy.ts`, `src/git/github-repos.ts`, audit H1): the token is offered only
// to github.com over https, only as an authorization header carried in the environment — never in a URL, on a
// command line, in a file, or in a log.
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import { CredentialKind } from "./contract.ts";

/** The one host a GitHub token may ever be sent to. */
export const GITHUB_HOST = "github.com";

/** GitHub's API address, where every API call of this plugin goes. */
export const GITHUB_API = "https://api.github.com";

/** A repository as its owner and name, its pairing key, and the https address it is reached at. */
export type GithubRepo = {
	readonly owner: string;
	readonly repo: string;
	/** `owner/repo`, lowercased: the pairing key (GitHub names are case-insensitive). */
	readonly key: string;
	/** `https://github.com/<owner>/<repo>.git`, rebuilt from the parts so nothing rides along. */
	readonly remoteUrl: string;
};

function segmentOk(segment: string): boolean {
	return /^[A-Za-z0-9_.-]+$/.test(segment) && segment !== "." && segment !== "..";
}

function build(owner: string, repoRaw: string): GithubRepo | undefined {
	const repo = repoRaw.endsWith(".git") ? repoRaw.slice(0, -4) : repoRaw;
	if (!segmentOk(owner) || !segmentOk(repo)) return undefined;
	return {
		owner,
		repo,
		key: `${owner}/${repo}`.toLowerCase(),
		remoteUrl: `https://${GITHUB_HOST}/${owner}/${repo}.git`,
	};
}

/**
 * One repository, from `owner/repo` or a strict `https://github.com/owner/repo(.git)` address: the only two
 * shapes anything here accepts. Any other host, credentials in the address, extra path segments or a query
 * answer `undefined` — the token must never be able to ride to a host it was not meant for.
 */
export function normalizeRepo(input: unknown): GithubRepo | undefined {
	if (typeof input !== "string") return undefined;
	const text = input.trim();
	if (text.length === 0 || text.length > 300) return undefined;
	if (text.includes("://")) {
		let parsed: URL;
		try {
			parsed = new URL(text);
		} catch {
			return undefined;
		}
		if (
			parsed.protocol !== "https:" ||
			parsed.hostname !== GITHUB_HOST ||
			parsed.username !== "" ||
			parsed.password !== "" ||
			parsed.search !== "" ||
			parsed.hash !== ""
		)
			return undefined;
		const parts = parsed.pathname.split("/").filter((part) => part !== "");
		if (parts.length !== 2) return undefined;
		return build(parts[0] as string, parts[1] as string);
	}
	const match = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(text);
	return match === null ? undefined : build(match[1] as string, match[2] as string);
}

/** The pairing keys of a credential's repositories (its `repos` are stored as written; keys decide). */
export function repoKeysOf(repos: readonly string[]): readonly string[] {
	return repos.map((repo) => normalizeRepo(repo)?.key ?? repo.trim().toLowerCase());
}

/** Only `main` and `agent/<name>-<task>` branches (at most 80 characters) may be pushed. */
export const AGENT_BRANCH = /^agent\/[a-z0-9]+(-[a-z0-9]+)+$/;
export function isPushBranch(name: unknown): boolean {
	return typeof name === "string" && name.length <= 80 && (name === "main" || AGENT_BRANCH.test(name));
}

/**
 * The git settings that send `token` to `remote`'s host, riding in the environment (`GIT_CONFIG_*`) so the
 * value is never on a command line or in a file. Only https to github.com gets the token; any other host —
 * including one saved before this rule — gets no credentials at all.
 */
export function tokenGitConfig(remote: string, token: string): Record<string, string> | undefined {
	let parsed: URL;
	try {
		parsed = new URL(remote);
	} catch {
		return undefined;
	}
	if (
		parsed.protocol !== "https:" ||
		parsed.hostname !== GITHUB_HOST ||
		parsed.username !== "" ||
		parsed.password !== ""
	)
		return undefined;
	return {
		GIT_CONFIG_COUNT: "1",
		GIT_CONFIG_KEY_0: `http.${parsed.origin}/.extraheader`,
		GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`,
	};
}

/** A failure's words with every trace of `token` (and its base64 form) taken out, for any place a person or the model reads. */
export function redact(text: string, token: string): string {
	if (token === "") return text;
	const encoded = Buffer.from(`x-access-token:${token}`).toString("base64");
	return text.split(token).join("…").split(encoded).join("…");
}

/** A refusal in this plugin's own words, shown as it is where a person or the model reads it. */
export class Refusal extends Error {}

/** The sign-in flow of the credential kind (`CredentialFlows`, named as the kind is). */
export const GITHUB_FLOW = flowOf(CredentialKind);

/** The flow's one method: pasting a personal access token. */
export const TOKEN_METHOD = "api_key";
