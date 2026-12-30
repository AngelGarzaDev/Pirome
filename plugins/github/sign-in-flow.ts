// The credential kind's sign-in flow (`CredentialFlows`, named as the kind): one method, a personal access
// token pasted at a secret prompt, verified against GitHub before it is held as a finished sign-in. Whoever
// adopts it (a make's `making`, `signInAgain`) checks its own tick, as Auth's attempts make nothing. Its
// failures are its own words: GitHub's answer never reaches the page.
import type { JsonValue } from "@earendil-works/pi-roam/v1";
import type { CredentialFlow } from "@earendil-works/pi-roam/v1/server/auth";
import { verifyToken } from "./github-api.ts";
import { messages } from "./messages.ts";
import { GITHUB_FLOW, Refusal, TOKEN_METHOD } from "./own.ts";

/** The credential sign-in: paste a token, prove it against GitHub, hold it as the finished credential. */
export const credentialFlow: CredentialFlow = {
	flow: GITHUB_FLOW,
	failures: "own",
	methods: [{ method: TOKEN_METHOD, label: messages.message("signInMethod") }],
	run: async (interaction) => {
		const token = (
			await interaction.prompt({
				type: "secret",
				message: "GitHub personal access token (kept in Pi's vault, never shown again)",
			})
		).trim();
		if (
			token === "" ||
			[...token].some((ch) => {
				const c = ch.codePointAt(0) ?? 0;
				return c <= 32 || c === 127;
			})
		) {
			throw new Refusal("That does not look like a token. Paste the token itself, with no spaces.");
		}
		interaction.signal.throwIfAborted();
		await verifyToken(token, fetch, interaction.signal);
		const credential = { type: "api_key", key: token };
		return credential as unknown as JsonValue;
	},
};
