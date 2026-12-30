// The GitHub credential kind on the server: its token in Pi's vault (adopted from Auth's finished sign-in in
// `making`, as a model provider's is), its paired repositories as its state, and its GitHub operations —
// reads, issue and pull request writes, and the bundle push — in its store, the only place a token is ever
// resolved, and then only inside one request's callback. Workers and pages hold opaque vault tokens at most;
// neither they nor the model ever see a value. The kind's factory (per credential) checks pairing against its
// repositories value and delegates here; the store checks nothing about callers.
import {
	arr,
	bool,
	bytes,
	type Ctx,
	defineFacet,
	int,
	invalid,
	type JsonValue,
	method,
	obj,
	oneOf,
	opt,
	PersonId,
	type PiRoamPrincipal,
	query,
	type Static,
	str,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import { CredentialFlows, saveSignInCredential } from "@earendil-works/pi-roam/v1/server/auth";
import { Secrets, valueUnavailable, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import {
	Closed,
	type CredentialId,
	CredentialId as CredentialIdSchema,
	CredentialKind,
	IssueInfo,
	Merged,
	Opened,
	PushApproval,
	PushProposal,
	RepoInfo,
	RepoRef,
	TestResult,
} from "./contract.ts";
import { githubJson, githubTry, verifyToken } from "./github-api.ts";
import { messages } from "./messages.ts";
import { GITHUB_FLOW, type GithubRepo, isPushBranch, normalizeRepo, repoKeysOf } from "./own.ts";
import { githubPlugin } from "./plugin.ts";
import { dropProposal, type KeptProposal, proposePush, pushProposal, sweepStaleProposals } from "./push.ts";
import { credentialFlow } from "./sign-in-flow.ts";

/** Each credential's stored secret: its vault token and its token's GitHub login. The value itself never rests here. */
const Credentials = githubPlugin.table("credentials", {
	version: 1,
	columns: {
		credential: CredentialIdSchema,
		token: str(),
		login: str(),
	},
	key: ["credential"],
});

/** The repositories this credential serves (`owner/repo` each, as written; pairing keys decide). */
const Repos = githubPlugin.thingValue(CredentialKind, "repos", {
	version: 1,
	schema: arr(RepoRef),
	empty: [] as string[],
});
/** The stored token's GitHub login (`""` until a sign-in or a test names it). */
const Login = githubPlugin.thingValue(CredentialKind, "login", { version: 1, schema: str(), empty: "" });
/** Whether a token is stored. */
const HasToken = githubPlugin.thingValue(CredentialKind, "has-token", { version: 1, schema: bool(), empty: false });

/** The refusal for a proposal that is gone, expired, or another credential's. */
function proposalGone(): ReturnType<typeof invalid> {
	return invalid("args", "github: That proposal is gone or has expired. Propose the push again.", {
		message: messages.message("proposalGone"),
	});
}

/** Who makes or signs in again: a person (a credential is a person's decision), by their id. */
type By = { readonly kind: string; readonly person?: PersonId };

function personOf(by: By): PersonId {
	if (by.kind !== "person" || by.person === undefined) {
		throw invalid("args", `github: a person signs in to ${GITHUB_FLOW}`, { message: messages.message("needToken") });
	}
	return by.person;
}

function textOf(value: JsonValue | undefined): string {
	return typeof value === "string" ? value : "";
}
function numberOf(value: JsonValue | undefined): number {
	return typeof value === "number" ? value : 0;
}

/** The repository `input` names if this credential serves it (its paired keys), or a refusal naming the fix. */
function pairedRepo(repos: readonly string[], input: string): GithubRepo {
	const repo = normalizeRepo(input);
	if (repo === undefined) {
		throw invalid("args", "github: bad repo", { message: messages.message("badRepo") });
	}
	if (!repoKeysOf(repos).includes(repo.key)) {
		throw invalid("args", "github: not paired", { message: messages.message("repoNotPaired", repo.key) });
	}
	return repo;
}

/** Every repository written must normalize, or the whole write refuses. */
function checkedRepos(repos: readonly string[]): string[] {
	for (const repo of repos) {
		if (normalizeRepo(repo) === undefined) {
			throw invalid("args", "github: bad repo", { message: messages.message("badRepo") });
		}
	}
	return [...repos];
}

/**
 * The credentials' store: each credential's vault token and login, and every GitHub operation that needs one
 * (resolved only inside the call). Server code of this plugin is its only caller — no page or worker holds it.
 * Callers pass a repository already paired by the kind factory; the store re-normalizes it and trusts nothing else.
 */
export const CredentialStore = githubPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** Adopts a finished sign-in's token into the vault under `thing`, replacing any it held; answers its GitHub login. */
		adopt: method(obj({ thing: CredentialIdSchema, person: PersonId, attempt: AttemptId }), str()),
		/** Drops `thing`'s token and secret. Safe to repeat. */
		forget: method(obj({ thing: CredentialIdSchema })),
		/** Checks `thing`'s token against GitHub over `repos` (as written): its login, and whether each can be read. */
		test: method(obj({ thing: CredentialIdSchema, repos: arr(RepoRef) }), TestResult),
		readRepo: method(obj({ thing: CredentialIdSchema, repo: RepoRef }), RepoInfo),
		listIssues: method(
			obj({ thing: CredentialIdSchema, repo: RepoRef, state: oneOf("open", "closed", "all") }),
			arr(IssueInfo),
		),
		open: method(
			obj({
				thing: CredentialIdSchema,
				repo: RepoRef,
				kind: oneOf("issue", "pr"),
				title: str({ min: 1, max: 256 }),
				body: str({ max: 65_536 }),
				head: opt(str({ min: 1, max: 255 })),
				base: opt(str({ min: 1, max: 255 })),
			}),
			Opened,
		),
		close: method(
			obj({ thing: CredentialIdSchema, repo: RepoRef, kind: oneOf("issue", "pr"), number: int({ min: 1 }) }),
			Closed,
		),
		merge: method(
			obj({
				thing: CredentialIdSchema,
				repo: RepoRef,
				number: int({ min: 1 }),
				mergeMethod: oneOf("merge", "squash", "rebase"),
				sha: opt(str({ min: 7, max: 64 })),
			}),
			Merged,
		),
		proposePush: method(
			obj({
				thing: CredentialIdSchema,
				repo: RepoRef,
				branch: str({ min: 1, max: 80 }),
				bundle: bytes({ max: 32 * 1024 * 1024 }),
			}),
			PushProposal,
		),
		proposalSummary: method(obj({ thing: CredentialIdSchema, proposal: str({ min: 1 }) }), PushProposal),
		push: method(obj({ thing: CredentialIdSchema, proposal: str({ min: 1 }) }), obj({ message: str() })),
	},
});

export default defineFacet((host, self) => {
	self.contribute(CredentialFlows, [credentialFlow]);
	serveRequestTypes(self, [PushApproval]);

	host.serve(CredentialStore, (_params, storeSelf) => {
		const credentials = storeSelf.table(Credentials);
		// Proposals waiting to be pushed, per credential: their summaries for the approval, their bundles on
		// this server. In memory only (a restart drops them, as a sign-in's finished credential is dropped):
		// pushing again starts from a fresh bundle.
		const proposals = new Map<string, KeptProposal & { readonly thing: CredentialId }>();

		// At serve-open every credential's vault holds only the secret its row names (one a cancelled
		// sign-in meanwhile put goes too), and proposal dirs from an earlier generation older than the
		// proposal window are removed (a restart drops the in-memory map, not the dirs).
		const secretsHandle = storeSelf.get(Secrets, {});
		storeSelf.open(
			async (context) => {
				const ctx = context as Ctx<PiRoamPrincipal>;
				for await (const row of credentials.rows(query(Credentials), context)) {
					if (row.token !== "") await secretsHandle.keepOnly({ thing: row.credential, tokens: [row.token] }, ctx);
					else await secretsHandle.keepOnly({ thing: row.credential }, ctx);
				}
				await sweepStaleProposals();
			},
			() => {},
		);

		const sweep = async () => {
			const now = Date.now();
			for (const [id, kept] of proposals) {
				if (kept.expiresAt > now) continue;
				proposals.delete(id);
				await dropProposal(kept);
			}
		};

		const rowOf = (thing: CredentialId, ctx: Ctx<PiRoamPrincipal>) =>
			storeSelf.tx((tx) => tx.get(credentials, { credential: thing }), ctx);

		/**
		 * The stored token's value, decoded for `run` alone and dropped with the call (the vault zeroes its
		 * own stored bytes; the decoded string here is per-call only). `run` also gets the call's abort
		 * signal, so a cancelled call stops its GitHub request.
		 */
		async function withToken<T>(
			thing: CredentialId,
			run: (token: string, signal: AbortSignal | undefined) => Promise<T>,
			ctx: Ctx<PiRoamPrincipal>,
		): Promise<T> {
			const doc = await rowOf(thing, ctx);
			if (doc === undefined || doc.token === "") {
				throw invalid("args", "github: no token", { message: messages.message("noToken") });
			}
			const secrets = await ctx.get(Secrets, {});
			try {
				return await withSecret(
					secrets,
					{ thing, token: doc.token },
					async (bytes) => {
						const value = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
						if (typeof value !== "string" || value === "")
							throw invalid("args", "github: The stored token could not be read. Sign in again.", {
								message: messages.message("tokenUnreadable"),
							});
						return run(value, ctx.abortSignal);
					},
					ctx,
				);
			} catch (error) {
				if (valueUnavailable(error))
					throw invalid("args", "github: vault", { message: messages.message("noToken") });
				throw error;
			}
		}

		/** The normalized repository a store call names (its caller paired it; anything else refuses here too). */
		function repoOf(input: string): GithubRepo {
			const repo = normalizeRepo(input);
			if (repo === undefined) throw invalid("args", "github: bad repo", { message: messages.message("badRepo") });
			return repo;
		}

		return {
			adopt: async (
				{ thing, person, attempt }: { thing: CredentialId; person: PersonId; attempt: Static<typeof AttemptId> },
				ctx: Ctx<PiRoamPrincipal>,
			) => {
				let keyText = "";
				const { token: stored } = await saveSignInCredential(
					{ person, attempt, flow: GITHUB_FLOW, thing, binding: "unbound" },
					(credential) => {
						const key =
							typeof credential === "object" && credential !== null && "key" in credential
								? (credential as { key: unknown }).key
								: undefined;
						if (typeof key !== "string" || key === "")
							throw invalid("args", "github: The sign-in did not hold a token. Sign in again.", {
								message: messages.message("tokenNotHeld"),
							});
						keyText = key;
						return { value: key, metadata: {} };
					},
					ctx,
				);
				const login = await verifyToken(keyText, fetch, ctx.abortSignal).catch(() => "");
				keyText = "";
				const secrets = await ctx.get(Secrets, {});
				// The row commits first, naming the displaced token as the one this transaction saw; only then
				// does the old secret leave the vault (an interrupted call that committed is reconciled at
				// serve-open against the row, above).
				const previous = await storeSelf.tx(async (tx) => {
					const row = await tx.get(credentials, { credential: thing });
					tx.put(credentials, { credential: thing, token: stored, login });
					return row?.token ?? "";
				}, ctx);
				if (previous !== "" && previous !== stored) {
					await secrets.remove({ thing, token: previous }, ctx).catch(() => undefined);
				}
				return login;
			},
			forget: async ({ thing }: { thing: CredentialId }, ctx: Ctx<PiRoamPrincipal>) => {
				// The row goes first (no live credential points at the secret), then every secret of this
				// credential leaves the vault: a vault failure cannot leave a half-forgotten credential.
				await storeSelf.tx((tx) => {
					tx.delete(credentials, { credential: thing });
				}, ctx);
				await (await ctx.get(Secrets, {})).keepOnly({ thing }, ctx).catch(() => undefined);
				for (const [id, kept] of proposals) {
					if (kept.thing !== thing) continue;
					proposals.delete(id);
					await dropProposal(kept);
				}
				return null;
			},
			test: async ({ thing, repos }: { thing: CredentialId; repos: string[] }, ctx: Ctx<PiRoamPrincipal>) =>
				withToken(
					thing,
					async (token, signal) => {
						const login = await verifyToken(token, fetch, signal).catch(() => "");
						const checked: TestResult["repos"] = [];
						for (const written of repos) {
							const repo = normalizeRepo(written);
							if (repo === undefined) {
								checked.push({ repo: written, ok: false, name: "" });
								continue;
							}
							const read = await githubTry(token, `/repos/${repo.owner}/${repo.repo}`, fetch, signal);
							const name =
								read.ok &&
								typeof read.value === "object" &&
								read.value !== null &&
								"full_name" in read.value &&
								typeof read.value.full_name === "string"
									? read.value.full_name
									: "";
							checked.push({ repo: repo.key, ok: read.ok, name });
						}
						return { login, repos: checked };
					},
					ctx,
				),
			readRepo: async ({ thing, repo: input }: { thing: CredentialId; repo: string }, ctx: Ctx<PiRoamPrincipal>) => {
				const repo = repoOf(input);
				return withToken(
					thing,
					async (token, signal) => {
						const value = (await githubJson(
							token,
							"GET",
							`/repos/${repo.owner}/${repo.repo}`,
							undefined,
							fetch,
							signal,
						)) as Record<string, JsonValue>;
						return {
							fullName: textOf(value.full_name),
							description: textOf(value.description),
							defaultBranch: textOf(value.default_branch),
							openIssues: numberOf(value.open_issues_count),
							url: textOf(value.html_url),
						};
					},
					ctx,
				);
			},
			listIssues: async (
				{ thing, repo: input, state }: { thing: CredentialId; repo: string; state: "open" | "closed" | "all" },
				ctx: Ctx<PiRoamPrincipal>,
			) => {
				const repo = repoOf(input);
				return withToken(
					thing,
					async (token, signal) => {
						const value = await githubJson(
							token,
							"GET",
							`/repos/${repo.owner}/${repo.repo}/issues?state=${state}&per_page=30`,
							undefined,
							fetch,
							signal,
						);
						if (!Array.isArray(value)) return [];
						return value.map((item) => {
							const record = item as Record<string, JsonValue>;
							return {
								number: numberOf(record.number),
								title: textOf(record.title),
								kind: "pull_request" in record ? ("pr" as const) : ("issue" as const),
								state: textOf(record.state),
								url: textOf(record.html_url),
							};
						});
					},
					ctx,
				);
			},
			open: async (
				{
					thing,
					repo: input,
					kind,
					title,
					body,
					head,
					base,
				}: {
					thing: CredentialId;
					repo: string;
					kind: "issue" | "pr";
					title: string;
					body: string;
					head?: string;
					base?: string;
				},
				ctx: Ctx<PiRoamPrincipal>,
			) => {
				const repo = repoOf(input);
				return withToken(
					thing,
					async (token, signal) => {
						if (kind === "pr") {
							if (head === undefined)
								throw invalid("args", "github: Opening a pull request needs its head branch.", {
									message: messages.message("prNeedsHead"),
								});
							const value = (await githubJson(
								token,
								"POST",
								`/repos/${repo.owner}/${repo.repo}/pulls`,
								{ title, body, head, ...(base === undefined ? {} : { base }) },
								fetch,
								signal,
							)) as Record<string, JsonValue>;
							return { number: numberOf(value.number), url: textOf(value.html_url), kind };
						}
						const value = (await githubJson(
							token,
							"POST",
							`/repos/${repo.owner}/${repo.repo}/issues`,
							{ title, body },
							fetch,
							signal,
						)) as Record<string, JsonValue>;
						return { number: numberOf(value.number), url: textOf(value.html_url), kind };
					},
					ctx,
				);
			},
			close: async (
				{ thing, repo: input, number }: { thing: CredentialId; repo: string; number: number },
				ctx: Ctx<PiRoamPrincipal>,
			) => {
				const repo = repoOf(input);
				return withToken(
					thing,
					async (token, signal) => {
						const value = (await githubJson(
							token,
							"PATCH",
							`/repos/${repo.owner}/${repo.repo}/issues/${number}`,
							{ state: "closed" },
							fetch,
							signal,
						)) as Record<string, JsonValue>;
						return { number: numberOf(value.number) || number, state: textOf(value.state) || "closed" };
					},
					ctx,
				);
			},
			merge: async (
				{
					thing,
					repo: input,
					number,
					mergeMethod,
					sha,
				}: {
					thing: CredentialId;
					repo: string;
					number: number;
					mergeMethod: "merge" | "squash" | "rebase";
					sha?: string;
				},
				ctx: Ctx<PiRoamPrincipal>,
			) => {
				const repo = repoOf(input);
				return withToken(
					thing,
					async (token, signal) => {
						const value = (await githubJson(
							token,
							"PUT",
							`/repos/${repo.owner}/${repo.repo}/pulls/${number}/merge`,
							{ merge_method: mergeMethod, ...(sha === undefined ? {} : { sha }) },
							fetch,
							signal,
						)) as Record<string, JsonValue>;
						return { merged: value.merged === true, sha: textOf(value.sha) };
					},
					ctx,
				);
			},
			proposePush: async (
				{
					thing,
					repo: input,
					branch,
					bundle,
				}: { thing: CredentialId; repo: string; branch: string; bundle: Uint8Array },
				ctx: Ctx<PiRoamPrincipal>,
			) => {
				const repo = repoOf(input);
				if (!isPushBranch(branch))
					throw invalid(
						"args",
						"github: Only main and agent/<name>-<task> branches can be pushed, and only as fast-forwards.",
						{ message: messages.message("badBranch") },
					);
				await sweep();
				return withToken(
					thing,
					async (token, signal) => {
						const kept = await proposePush(
							{ repo, branch, bundle: Uint8Array.from(bundle), token },
							fetch,
							signal,
						);
						const id = uuidv7().toString();
						// The kept summary carries its own id (its schema requires one): `proposalSummary` and the
						// gate's key read the same words `proposePush` answered.
						const stamped = { ...kept, summary: { ...kept.summary, id } };
						proposals.set(id, { ...stamped, thing });
						return stamped.summary;
					},
					ctx,
				);
			},
			proposalSummary: async ({ thing, proposal }: { thing: CredentialId; proposal: string }) => {
				await sweep();
				const kept = proposals.get(proposal);
				if (kept === undefined || kept.thing !== thing) throw proposalGone();
				return kept.summary;
			},
			push: async ({ thing, proposal }: { thing: CredentialId; proposal: string }, ctx: Ctx<PiRoamPrincipal>) => {
				await sweep();
				const kept = proposals.get(proposal);
				if (kept === undefined || kept.thing !== thing) throw proposalGone();
				const repo = repoOf(kept.summary.repo);
				await withToken(
					thing,
					async (token) => {
						await pushProposal(kept, repo, token);
					},
					ctx,
				);
				proposals.delete(proposal);
				await dropProposal(kept);
				return { message: `Pushed ${kept.summary.branch} to ${repo.key} (${kept.summary.tip.slice(0, 12)}).` };
			},
		};
	});

	thingServer(host, CredentialKind, {
		values: [Repos, Login, HasToken],
		policy: { restrict: {} },
		implement: ({ thing, caller, self: kindSelf }) => {
			const store = kindSelf.get(CredentialStore, {});
			// This credential's values, pinned in the factory.
			const reposValue = Repos.at(kindSelf, thing);
			const loginValue = Login.at(kindSelf, thing);
			const hasTokenValue = HasToken.at(kindSelf, thing);
			const paired = (input: string) => pairedRepo(reposValue.value.value, input);
			return {
				repos: () => reposValue.value,
				login: () => loginValue.value,
				hasToken: () => hasTokenValue.value,
				setRepos: async ({ repos }, ctx) => {
					const checked = checkedRepos(repos);
					await reposValue.update(() => checked, ctx);
					return checked;
				},
				test: async (_args, ctx) => {
					const result = await store.test({ thing, repos: reposValue.value.value }, ctx);
					if (result.login !== "") await loginValue.update(() => result.login, ctx);
					return result;
				},
				signInAgain: async ({ attempt }, ctx) => {
					const login = await store.adopt(
						{
							thing,
							person: personOf({
								kind: caller.kind,
								person: caller.kind === "person" ? caller.person : undefined,
							}),
							attempt,
						},
						ctx,
					);
					await loginValue.update(() => login, ctx);
					await hasTokenValue.update(() => true, ctx);
					return null;
				},
				readRepo: ({ repo }, ctx) => store.readRepo({ thing, repo: paired(repo).key }, ctx),
				listIssues: ({ repo, state }, ctx) => store.listIssues({ thing, repo: paired(repo).key, state }, ctx),
				open: ({ repo, ...rest }, ctx) => store.open({ thing, repo: paired(repo).key, ...rest }, ctx),
				close: ({ repo, ...rest }, ctx) => store.close({ thing, repo: paired(repo).key, ...rest }, ctx),
				merge: ({ repo, ...rest }, ctx) => store.merge({ thing, repo: paired(repo).key, ...rest }, ctx),
				proposePush: ({ repo, branch, bundle }, ctx) =>
					store.proposePush({ thing, repo: paired(repo).key, branch, bundle }, ctx),
				proposalSummary: ({ proposal }, ctx) => store.proposalSummary({ thing, proposal }, ctx),
				push: async ({ proposal }, ctx) => {
					// Pairing is re-checked at push time: unpairing after the proposal was made (and approved)
					// stops the push here, fail-closed, before the store touches the bundle.
					const summary = await store.proposalSummary({ thing, proposal }, ctx);
					paired(summary.repo);
					return store.push({ thing, proposal }, ctx);
				},
			};
		},
		making: async ({ thing, input, by }, ctx) => {
			const repos = checkedRepos(input.repos);
			const login = await (await ctx.get(CredentialStore, {})).adopt(
				{ thing: thing as CredentialId, person: personOf(by as By), attempt: input.attempt },
				ctx,
			);
			await Repos.start(thing as CredentialId, repos, ctx);
			await Login.start(thing as CredentialId, login, ctx);
			await HasToken.start(thing as CredentialId, true, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(CredentialStore, {})).forget({ thing: thing as CredentialId }, ctx);
		},
	});
});
