// The credential's Settings face in a real page (`componentPage`): the catalogued labels draw, and
// the three controls carry independent actions — a test failure shows under Test and nowhere else, a save
// failure under Save, neither busying the other. The credential itself is made for real by
// `settings.node.ts` (a held sign-in adopted at making); the two failures are the server's own refusals,
// held back at the page's calls as a server at its limit would answer them.
import assert from "node:assert/strict";
import { it } from "node:test";
import { invalid } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { navigate, PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { CredentialKind } from "../contract.ts";
import { messages } from "../messages.ts";
import { makeCredential } from "./settings.node.ts";

/** The page: what its address shows, drawn by the page host. */
function Page() {
	return <PageView current page={usePageView()} />;
}

it("draws the catalogued labels and keeps the controls' failures apart", async () => {
	const page = await componentPage({ as: "owner" });
	const { thing, workspace } = await makeCredential(page.person);
	navigate(`/w/${workspace}/t/${thing}/settings`);
	page.render(<Page />);

	await page.screen.findByRole("button", { name: "Save repositories" });
	await page.screen.findByRole("button", { name: "Test token" });
	await page.loaded();
	// A token is stored (its login is read back only by a test against GitHub).
	await page.screen.findByText(/Signed in as/);

	// A failing test shows its message under Test and nowhere else.
	page.calls.refuse(
		CredentialKind,
		"test",
		invalid("args", "github: no token", { message: messages.message("noToken") }),
	);
	await page.user.click(page.screen.getByRole("button", { name: "Test token" }));
	await page.screen.findByText("This credential has no token. Sign in again in its Settings.");
	assert.equal(
		page.screen.queryByText("Write repositories as owner/repo (a fine-grained token is scoped to its repositories)."),
		null,
		"Save's line stays empty",
	);

	// A failing save shows its own message; the test's line does not take it.
	page.calls.refuse(
		CredentialKind,
		"setRepos",
		invalid("args", "github: bad repo", { message: messages.message("badRepo") }),
	);
	await page.user.click(page.screen.getByRole("button", { name: "Save repositories" }));
	await page.screen.findByText(
		"Write repositories as owner/repo (a fine-grained token is scoped to its repositories).",
	);
	assert.equal(
		page.screen.getAllByText("This credential has no token. Sign in again in its Settings.").length,
		1,
		"Test's line keeps its own message",
	);
	assert.ok(
		page.calls.log.some((call) => call.method === "test"),
		"Test sent test",
	);
	assert.ok(
		page.calls.log.some((call) => call.method === "setRepos"),
		"Save sent setRepos",
	);
	assert.deepEqual(page.errors, []);
});
