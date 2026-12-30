// The GitHub credential kind (`pirome.github.credential`): a personal access token kept in Pi's vault, paired
// with the repositories it serves. Its token is stored through Auth's sign-in (the model providers' pattern):
// never a make input's text, never in state a page or a worker reads — the server resolves it only to build one
// GitHub or git request. Tokens flow one way: sessions reach GitHub through this kind's methods (the `use` tick)
// or the push tool's approval gate; bash and the agents never hold a token. Data only: every facet imports it.
import {
	agentTool,
	arr,
	bool,
	bytes,
	editor,
	type IdOf,
	int,
	method,
	obj,
	oneOf,
	opt,
	participant,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { messages } from "./messages.ts";
import { githubPlugin } from "./plugin.ts";

/** The most a push bundle may carry over the link to the server (a branch's new history, not a repository). */
export const BUNDLE_MAX = 32 * 1024 * 1024;

/** The longest push summary a person is asked about (commits and files beyond it are counted, not listed). */
export const SUMMARY_MAX = 20_000;

/** One repository a credential serves, as `owner/repo` (its pairing key decides, case aside). */
export const RepoRef = str({ min: 3, max: 300 });

/** What testing a credential answers: the token's GitHub login, and per paired repository whether it can be read. */
export const TestResult = obj({
	login: str(),
	repos: arr(obj({ repo: str(), ok: bool(), name: str() })),
});

/** What testing a credential answers (`TestResult`). */
export type TestResult = Static<typeof TestResult>;

/** A repository as GitHub answers it for `readRepo`. */
export const RepoInfo = obj({
	fullName: str(),
	description: str(),
	defaultBranch: str(),
	openIssues: int(),
	url: str(),
});

/** A repository as GitHub answers it for `readRepo` (`RepoInfo`). */
export type RepoInfo = Static<typeof RepoInfo>;

/** An issue or pull request as `listIssues` answers it. */
export const IssueInfo = obj({
	number: int(),
	title: str(),
	kind: oneOf("issue", "pr"),
	state: str(),
	url: str(),
});

/** An issue or pull request as `listIssues` answers it (`IssueInfo`). */
export type IssueInfo = Static<typeof IssueInfo>;

/** What opening an issue or pull request answers. */
export const Opened = obj({ number: int(), url: str(), kind: oneOf("issue", "pr") });

/** What closing an issue or pull request answers. */
export const Closed = obj({ number: int(), state: str() });

/** What merging a pull request answers (`sha` empty when nothing was merged). */
export const Merged = obj({ merged: bool(), sha: str() });

/** One commit of a push summary. */
export const CommitLine = obj({ sha: str(), message: str() });

/** One changed file of a push summary. */
export const FileLine = obj({ status: str(), path: str() });

/**
 * What `proposePush` answers and the approval asks about: the branch's tip, the remote tip it fast-forwards
 * (absent on a first push), the merge-base a first push was scoped at (absent when there is no remote branch or
 * default branch to scope against), and the commits and files it would send. The server keeps the proposal (and
 * its bundle) until it is pushed or it expires (24 hours).
 */
export const PushProposal = obj({
	id: str({ min: 1 }),
	repo: str(),
	branch: str(),
	tip: str(),
	remoteTip: opt(str()),
	base: opt(str()),
	commits: arr(CommitLine),
	files: arr(FileLine),
});

/** What `proposePush` answers (`PushProposal`). */
export type PushProposal = Static<typeof PushProposal>;

/** The most commits a proposal lists (the rest are counted in its summary). */
export const PROPOSAL_COMMITS_MAX = 200;

/** The most files a proposal lists. */
export const PROPOSAL_FILES_MAX = 300;

/**
 * A GitHub credential: its paired repositories, its token's GitHub login, and whether a token is stored.
 * Made by signing in (its input's `attempt`, adopted into the vault in `making`, as a model provider's is);
 * `signInAgain` replaces the token the same way. Its methods are the only way sessions reach GitHub with it:
 * reads, issue and pull request writes, and the bundle push `proposePush`/`push` (the push tool's gate asks a
 * person first, over `PushApproval`).
 */
export const CredentialKind = githubPlugin.thing("credential", {
	version: 1,
	make: { atLeast: editor, for: "people" },
	input: obj({
		repos: arr(RepoRef),
		attempt: AttemptId,
	}),
	state: {
		repos: arr(RepoRef),
		login: str(),
		hasToken: bool(),
	},
	methods: {
		/** Replaces the repositories this credential serves (`owner/repo` each). */
		setRepos: method(obj({ repos: arr(RepoRef) }), arr(RepoRef)),
		/** Checks the stored token against GitHub: its login, and whether each paired repository can be read. */
		test: method(obj({}), TestResult),
		/** Replaces the token with the caller's finished sign-in (its flow's). For people, through Sign in. */
		signInAgain: method(obj({ attempt: AttemptId })),
		/** Reads one paired repository: its full name, description, default branch and open issue count. */
		readRepo: method(obj({ repo: RepoRef }), RepoInfo),
		/** Lists a paired repository's issues and pull requests (`state`: open, closed or all; at most 30). */
		listIssues: method(obj({ repo: RepoRef, state: oneOf("open", "closed", "all") }), arr(IssueInfo)),
		/** Opens an issue, or a pull request (`head` into `base`, defaulting to the repository's default branch). */
		open: method(
			obj({
				repo: RepoRef,
				kind: oneOf("issue", "pr"),
				title: str({ min: 1, max: 256 }),
				body: str({ max: 65_536 }),
				head: opt(str({ min: 1, max: 255 })),
				base: opt(str({ min: 1, max: 255 })),
			}),
			Opened,
		),
		/** Closes an issue or pull request of a paired repository. */
		close: method(obj({ repo: RepoRef, kind: oneOf("issue", "pr"), number: int({ min: 1 }) }), Closed),
		/** Merges a pull request of a paired repository into its default branch. */
		merge: method(
			obj({
				repo: RepoRef,
				number: int({ min: 1 }),
				mergeMethod: oneOf("merge", "squash", "rebase"),
				sha: opt(str({ min: 7, max: 64 })),
			}),
			Merged,
		),
		/**
		 * Proposes pushing `branch` (`main` or `agent/<name>-<task>` only) of `repo` from `bundle` (a `git
		 * bundle` of that one branch, made in the session's checkout): answers what it would send.
		 * Fast-forwards only; nothing is pushed here.
		 */
		proposePush: method(
			obj({ repo: RepoRef, branch: str({ min: 1, max: 80 }), bundle: bytes({ max: BUNDLE_MAX }) }),
			PushProposal,
		),
		/** The summary of a kept proposal (the push tool's gate shows it to the person it asks). */
		proposalSummary: method(obj({ proposal: str({ min: 1 }) }), PushProposal),
		/** Pushes a proposal `proposePush` answered, still unexpired. The push tool asks a person first. */
		push: method(obj({ proposal: str({ min: 1 }) }), obj({ message: str() })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["repos", "login", "hasToken"], atLeast: viewer },
		configure: { label: messages.message("tickConfigure"), gives: ["setRepos", "test"] },
		signIn: { label: messages.message("tickSignIn"), gives: ["signInAgain"], for: "people" },
		use: {
			label: messages.message("tickUse"),
			gives: ["readRepo", "listIssues", "open", "close", "merge", "proposePush", "proposalSummary", "push"],
			atLeast: participant,
		},
	},
});

/** A GitHub credential (`pirome.github.credential`). */
export type CredentialId = IdOf<typeof CredentialKind>;

/** A credential thing's id, as a schema (a store's key and a tool's argument). */
export const CredentialId = str<CredentialId>();

/**
 * Push this proposal? A person at the credential (Participant or above) answers; the first answer settles it.
 * Raised by the session's agents from the push tool's gate: its card shows the proposal's summary — the exact
 * tip, commits and files — under the call and in the Inbox. `notice: false`: the settlement wakes the parked
 * call (`RequestSettled`) instead of placing a status entry that would start a turn of its own.
 */
export const PushApproval = githubPlugin.request("push-approval", {
	version: 1,
	input: obj({ summary: str({ max: SUMMARY_MAX }) }),
	answer: obj({ allow: bool() }),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("pushTitle"),
	describe: ({ summary }) => summary,
	waiting: "Waiting for a person to approve the push",
});

/** The push tool's installed name (`pirome__github__credential__push`): its gate's key. */
export const PUSH_TOOL = agentTool(CredentialKind.name, "push");
