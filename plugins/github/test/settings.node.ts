// What the settings component test's page cannot do itself, in the test process (`caseServer()`): hold a
// finished sign-in for its person and make the credential with it, as a person's first sign-in would —
// the attempt adopted into the vault in `making`, the thing showing its repositories and token state but
// never a token. Called from `settings.test.tsx` over the node bridge; plain data both ways.
import { BACKGROUND_CONTEXT as context, type PersonId, until } from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { caseServer, within } from "@earendil-works/pi-roam/v1/testing";
import { CredentialKind } from "../contract.ts";
import { GITHUB_FLOW } from "../own.ts";

/** Holds a finished sign-in of `person`'s and makes their credential at Pi, serving `octo/repo`. */
export async function makeCredential(person: string): Promise<{ thing: string; workspace: string }> {
	const server = caseServer();
	return server.host.root(async (ctx) => {
		const signIns = await ctx.get(CredentialSignIns, { person: person as PersonId });
		const attempt: AttemptId = await signIns.hold(
			{ flow: GITHUB_FLOW, credential: { type: "api_key", key: "tok-test-value" } },
			ctx,
		);
		// The file vault is made when its kind registers; a put before it is provisioned is refused.
		const vault = (await ctx.get(OneThing, { kind: FileVaultKind.name })).thing;
		await until(vault, (id) => id !== "", within("the file vault", ctx));
		const things = await ctx.get(Things, {});
		const workspace = await things.pi({}, ctx);
		const { thing } = await makeThing(
			things,
			CredentialKind,
			{
				workspace,
				name: "GitHub",
				input: { repos: ["octo/repo"], attempt },
				by: { kind: "person", person: person as PersonId },
			},
			ctx,
		);
		return { thing: thing as string, workspace: workspace as string };
	}, context);
}
