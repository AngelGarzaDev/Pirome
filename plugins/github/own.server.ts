// The server-only parts of the plugin's own rules: how a token may travel with git, and how failures are
// scrubbed of it. Kept out of `own.ts` because they use Node's `Buffer`, and `own.ts` is imported by the
// page facet (which imports `GITHUB_FLOW` from it) — a page bundle must never carry Node built-ins.
import { GITHUB_HOST } from "./own.ts";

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
