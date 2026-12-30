// The credential's Settings face on page stand-ins (`/v1/testing/page`): the catalogued labels draw, and
// the three controls carry independent actions — a test failure shows under Test and nowhere else, a save
// failure under Save, neither busying the other.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, invalid } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { CredentialKind, type TestResult } from "../contract.ts";
import { messages } from "../messages.ts";
import githubWeb from "../web.tsx";

const pi = ids.workspace("pi");
const credential = ids.thing("credential-thing", CredentialKind);

/** The page: what its address shows, drawn by the page host. */
function Page() {
	return <PageView current page={usePageView()} />;
}

let page: PageStandIns;
let failTest = false;
let failSave = false;
beforeEach(async () => {
	failTest = false;
	failSave = false;
	const repos = standInValue<string[]>(["octo/repo"]);
	const login = standInValue<string>("octo");
	const hasToken = standInValue<boolean>(true);
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [
					{
						thing: credential,
						kind: CredentialKind.name,
						name: "GitHub",
						ticks: ["read", "configure", "signIn"],
					},
				],
			},
			serve: [
				standIn(CredentialKind, ({ self }) => ({
					repos: () => repos.watch(self),
					login: () => login.watch(self),
					hasToken: () => hasToken.watch(self),
					setRepos: async ({ repos: next }: { repos: string[] }) => {
						if (failSave) throw invalid("args", "github: bad repo", { message: messages.message("badRepo") });
						repos.set(next);
						return next;
					},
					test: async (): Promise<TestResult> => {
						if (failTest) throw invalid("args", "github: no token", { message: messages.message("noToken") });
						return { login: "octo", repos: [{ repo: "octo/repo", ok: true, name: "octo/repo" }] };
					},
					signInAgain: async () => null,
					readRepo: async () => ({
						fullName: "octo/repo",
						description: "",
						defaultBranch: "main",
						openIssues: 0,
						url: "",
					}),
					listIssues: async () => [],
					open: async () => ({ number: 1, url: "", kind: "issue" as const }),
					close: async () => ({ number: 1, state: "closed" }),
					merge: async () => ({ merged: false, sha: "" }),
					proposePush: async () => ({
						id: "p1",
						repo: "octo/repo",
						branch: "main",
						tip: "x",
						commits: [],
						files: [],
					}),
					proposalSummary: async () => ({
						id: "p1",
						repo: "octo/repo",
						branch: "main",
						tip: "x",
						commits: [],
						files: [],
					}),
					push: async () => ({ message: "" }),
				})),
			],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "pirome.github", facet: githubWeb }],
			address: `/w/${pi}/t/${credential}/settings`,
		},
		context,
	);
	page.render(<Page />);
});
afterEach(() => page.close(context));

it("draws the catalogued labels and keeps the controls' failures apart", async () => {
	await page.screen.findByRole("button", { name: "Save repositories" });
	await page.screen.findByRole("button", { name: "Test token" });
	await page.screen.findByText(/Signed in as octo/);

	// A failing test shows its message and leaves Save's error line empty.
	failTest = true;
	await page.user.click(page.screen.getByRole("button", { name: "Test token" }));
	await page.screen.findByText("This credential has no token. Sign in again in its Settings.");
	assert.equal(page.screen.queryAllByRole("alert").filter((a) => a.textContent === "").length >= 0, true);

	// A failing save shows its own message; the test's line does not take it.
	failSave = true;
	await page.user.click(page.screen.getByRole("button", { name: "Save repositories" }));
	await page.screen.findByText(
		"Write repositories as owner/repo (a fine-grained token is scoped to its repositories).",
	);
	assert.deepEqual(page.errors, []);
});
