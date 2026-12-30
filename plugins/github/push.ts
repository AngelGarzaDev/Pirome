// The server side of a push: a branch bundle (made in the session's checkout, where no token lives) is
// imported into a bare mirror here, checked whole — one branch, fast-forward only, its commits and files
// listed — and pushed only when its proposal is pushed, with the token traveling in the environment to
// github.com alone. The bundle crosses to the server; the token never crosses to the worker.
import { execFile } from "node:child_process";
import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { invalid } from "@earendil-works/pi-roam/v1";
import type { PushProposal } from "./contract.ts";
import { PROPOSAL_COMMITS_MAX, PROPOSAL_FILES_MAX } from "./contract.ts";
import { type FetchFn, githubTry } from "./github-api.ts";
import { messages } from "./messages.ts";
import { redact, tokenGitConfig } from "./own.server.ts";
import { type GithubRepo, isPushBranch } from "./own.ts";

/** How long a proposal (and its bundle on this server) waits to be pushed. */
export const PROPOSAL_MS = 24 * 60 * 60 * 1000;

/** Git's well-known empty tree: diffing against it lists every file of a first push into an empty repository. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

/** A proposal being kept: its summary for the person, and where its bundle waits on this server. */
export type KeptProposal = {
	readonly summary: PushProposal;
	readonly dir: string;
	readonly expiresAt: number;
};

/** Runs git (no shell, no prompts, output bounded) and answers its stdout; a failure refuses in redacted words. */
function git(
	args: readonly string[],
	options: { readonly cwd?: string; readonly env?: Record<string, string> } = {},
): Promise<string> {
	return new Promise((resolve, reject) => {
		execFile(
			"git",
			[...args],
			{
				...(options.cwd === undefined ? {} : { cwd: options.cwd }),
				env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...(options.env ?? {}) },
				timeout: 120_000,
				maxBuffer: 8 * 1024 * 1024,
			},
			(error, stdout, stderr) => {
				if (error !== null) reject(Object.assign(error, { stdout: String(stdout), stderr: String(stderr) }));
				else resolve(String(stdout));
			},
		);
	});
}

function refused(error: unknown, token: string): ReturnType<typeof invalid> {
	const stderr =
		typeof error === "object" && error !== null && "stderr" in error
			? String((error as { stderr: unknown }).stderr)
			: String(error);
	const detail = redact(stderr.trim().split("\n")[0] ?? "unknown error", token).slice(0, 400);
	return invalid("args", `github: git failed: ${detail}`, { message: messages.message("gitFailed", detail) });
}

/** A branch name safe to fetch and name in an API path, or `undefined` (the caller falls back to `main`). */
function branchName(value: unknown): string | undefined {
	return typeof value === "string" &&
		/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(value) &&
		!value.includes("..") &&
		!value.endsWith("/") &&
		!value.endsWith(".lock")
		? value
		: undefined;
}

/**
 * The merge-base a first push is scoped at: the shared history of the bundle's tip and the repository's default
 * branch (fetched into the mirror with the token in the environment, to github.com alone). `undefined` only when
 * the repository has no default branch to scope against yet — a first push into an empty repository. A default
 * branch that exists but cannot be read, or shares no history with the tip, refuses the proposal: listing the
 * whole tree against the empty tree would ask a person to approve commits and files already on GitHub.
 */
async function firstPushBaseOf(
	repo: GithubRepo,
	branch: string,
	mirror: string,
	tip: string,
	token: string,
	fetchImpl: FetchFn,
	signal?: AbortSignal,
): Promise<string | undefined> {
	const info = await githubTry(token, `/repos/${repo.owner}/${repo.repo}`, fetchImpl, signal);
	const named =
		info.ok && typeof info.value === "object" && info.value !== null && "default_branch" in info.value
			? branchName(info.value.default_branch)
			: undefined;
	const defaultBranch = named ?? "main";
	if (defaultBranch === branch) return undefined;
	const existing = await githubTry(
		token,
		`/repos/${repo.owner}/${repo.repo}/commits/${defaultBranch}`,
		fetchImpl,
		signal,
	);
	if (!existing.ok) return undefined;
	const baseRef = "refs/pirome-base/default";
	const env = tokenGitConfig(repo.remoteUrl, token);
	try {
		await git(
			["-C", mirror, "fetch", "-q", "--no-tags", repo.remoteUrl, `refs/heads/${defaultBranch}:${baseRef}`],
			env === undefined ? {} : { env },
		);
	} catch (error) {
		const detail = refused(error, token).message.replace(/^github: git failed: /, "");
		throw invalid(
			"args",
			`github: ${repo.key}: could not read ${defaultBranch} to scope this first push (${detail}). Nothing was pushed.`,
			{ message: messages.message("scopeFailed", repo.key, defaultBranch, detail) },
		);
	}
	const base = (
		await git(["-C", mirror, "merge-base", baseRef, tip]).catch(() => {
			throw invalid(
				"args",
				`github: ${repo.key} (${branch}) shares no history with ${defaultBranch} that this proposal can read. Start the branch from ${defaultBranch} (or make a full-branch bundle) and propose again. Nothing was pushed.`,
				{ message: messages.message("noHistory", repo.key, branch, defaultBranch) },
			);
		})
	).trim();
	return base === "" ? undefined : base;
}

/**
 * Imports `bundle` (one branch's history) into a fresh bare mirror and answers what pushing it would send:
 * whether it fast-forwards the remote tip GitHub names, and its commits and files. The branch rule and the
 * bundle's single head are checked before anything is listed; the mirror waits in `dir` for the push.
 */
export async function proposePush(
	input: { readonly repo: GithubRepo; readonly branch: string; readonly bundle: Uint8Array; readonly token: string },
	fetchImpl: FetchFn = fetch,
	signal?: AbortSignal,
): Promise<KeptProposal> {
	const { repo, branch, token } = input;
	if (!isPushBranch(branch)) {
		throw invalid(
			"args",
			"github: Only main and agent/<name>-<task> branches can be pushed, and only as fast-forwards.",
			{ message: messages.message("badBranch") },
		);
	}
	const dir = await mkdtemp(join(tmpdir(), "pirome-github-push-"));
	try {
		const bundlePath = join(dir, "push.bundle");
		await writeFile(bundlePath, input.bundle);
		const heads = await git(["bundle", "list-heads", bundlePath]).catch((e: unknown) => {
			throw refused(e, token);
		});
		const ref = `refs/heads/${branch}`;
		const listed = heads
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line !== "" && !line.startsWith("HEAD"))
			.map((line) => {
				const [sha, ...rest] = line.split(/\s+/);
				return { sha: sha ?? "", ref: rest.join(" ") };
			});
		if (listed.length !== 1 || listed[0]?.ref !== ref) {
			const list = listed.map((h) => h.ref).join(", ") || "nothing";
			throw invalid(
				"args",
				`github: The bundle must contain only ${ref}; it contains: ${list}. Make a fresh bundle of ${branch} alone.`,
				{ message: messages.message("bundleHeads", ref, list, branch) },
			);
		}
		const mirror = join(dir, "mirror.git");
		await git(["init", "--bare", "-q", mirror]).catch((e: unknown) => {
			throw refused(e, token);
		});
		await git(["-C", mirror, "fetch", "-q", bundlePath, `${ref}:${ref}`]).catch((e: unknown) => {
			throw refused(e, token);
		});
		const tip = (await git(["-C", mirror, "rev-parse", ref])).trim();
		// The remote tip as GitHub names it (absent on a first push of a new branch).
		const remote = await githubTry(token, `/repos/${repo.owner}/${repo.repo}/commits/${branch}`, fetchImpl, signal);
		const remoteTip =
			remote.ok &&
			typeof remote.value === "object" &&
			remote.value !== null &&
			"sha" in remote.value &&
			typeof remote.value.sha === "string"
				? remote.value.sha
				: undefined;
		if (remoteTip !== undefined) {
			const ancestor = await git(["-C", mirror, "merge-base", "--is-ancestor", remoteTip, tip]).then(
				() => true,
				() => false,
			);
			if (!ancestor) {
				throw invalid(
					"args",
					`github: ${repo.key} (${branch}) has moved on GitHub since this branch left it. Fetch and rebase in the checkout, make a fresh bundle, and propose again. Nothing was pushed.`,
					{ message: messages.message("movedOn", repo.key, branch) },
				);
			}
		}
		// A first push has no remote branch to diff against. Diffing the empty tree would list the branch's whole
		// ancestry and tree — including everything already on the default branch — so scope a first push at its
		// merge-base with the repository's default branch instead, and refuse one that shares no history with it.
		// The empty tree remains only for a first push into a repository with no default branch yet.
		let from = remoteTip;
		let firstPushBase: string | undefined;
		if (from === undefined) {
			firstPushBase = await firstPushBaseOf(repo, branch, mirror, tip, token, fetchImpl, signal).catch(
				(e: unknown) => {
					// Already a coded refusal (no-history, scope): it stands; anything else is a git failure.
					if (typeof e === "object" && e !== null && "code" in e && e.code === "invalid") throw e;
					throw refused(e, token);
				},
			);
			from = firstPushBase;
		}
		const fromCommit = from ?? EMPTY_TREE;
		const countText = await git(["-C", mirror, "rev-list", "--count", `${fromCommit}..${tip}`]);
		const count = Number.parseInt(countText.trim(), 10);
		const logText = await git(["-C", mirror, "log", "--format=%H%x00%s", `${fromCommit}..${tip}`]);
		const commits = logText
			.split("\n")
			.filter((line) => line !== "")
			.slice(0, PROPOSAL_COMMITS_MAX)
			.map((line) => {
				const [sha, ...rest] = line.split("\u0000");
				return { sha: sha ?? "", message: rest.join("\u0000") };
			});
		const diffText = await git(["-C", mirror, "diff", "--name-status", fromCommit, tip]);
		const allFiles = diffText
			.split("\n")
			.filter((line) => line !== "")
			.map((line) => {
				const [status, ...path] = line.split("\t");
				return { status: status ?? "", path: path.join("\t") };
			});
		const files =
			allFiles.length > PROPOSAL_FILES_MAX
				? [
						...allFiles.slice(0, PROPOSAL_FILES_MAX),
						{ status: "", path: `…and ${allFiles.length - PROPOSAL_FILES_MAX} more` },
					]
				: allFiles;
		return {
			dir,
			expiresAt: Date.now() + PROPOSAL_MS,
			summary: {
				id: "",
				repo: repo.key,
				branch,
				tip,
				...(remoteTip === undefined ? {} : { remoteTip }),
				...(firstPushBase === undefined ? {} : { base: firstPushBase }),
				commits:
					count > PROPOSAL_COMMITS_MAX
						? [...commits, { sha: "", message: `…and ${count - PROPOSAL_COMMITS_MAX} more` }]
						: commits,
				files,
			},
		};
	} catch (error) {
		await rm(dir, { recursive: true, force: true }).catch(() => undefined);
		throw error;
	}
}

/**
 * Removes proposal dirs left by an earlier generation (a restart drops the in-memory map, not the dirs):
 * any `pirome-github-push-` dir older than the proposal window is expired under any generation. Run at
 * store serve-open; safe to repeat, and a fresh dir is never touched.
 */
export async function sweepStaleProposals(now: number = Date.now()): Promise<void> {
	const cutoff = now - PROPOSAL_MS;
	let entries: string[];
	try {
		entries = await readdir(tmpdir());
	} catch {
		return;
	}
	for (const entry of entries) {
		if (!entry.startsWith("pirome-github-push-")) continue;
		const dir = join(tmpdir(), entry);
		const info = await stat(dir).catch(() => undefined);
		if (info === undefined || !info.isDirectory() || info.mtimeMs >= cutoff) continue;
		await rm(dir, { recursive: true, force: true }).catch(() => undefined);
	}
}

/** Pushes a kept proposal's tip to its repository, the token in the environment to github.com alone. */
export async function pushProposal(kept: KeptProposal, repo: GithubRepo, token: string): Promise<void> {
	const env = tokenGitConfig(repo.remoteUrl, token);
	if (env === undefined)
		throw invalid("args", "github: This repository's address would not take the token safely. Nothing was pushed.", {
			message: messages.message("unsafeRemote"),
		});
	const ref = `refs/heads/${kept.summary.branch}`;
	await git(["-C", join(kept.dir, "mirror.git"), "push", "-q", repo.remoteUrl, `${kept.summary.tip}:${ref}`], {
		env,
	}).catch((e: unknown) => {
		throw refused(e, token);
	});
}

/** Removes a proposal's waiting bundle and mirror. Safe to repeat. */
export async function dropProposal(kept: KeptProposal): Promise<void> {
	await rm(kept.dir, { recursive: true, force: true }).catch(() => undefined);
}
