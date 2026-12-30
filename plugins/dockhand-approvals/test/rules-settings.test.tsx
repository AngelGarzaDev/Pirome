// The rules thing's Settings part on page stand-ins (`/v1/testing/page`): a text with lines that are no
// rules names them and disables Save; a refused save keeps the draft and shows the server's message; a
// reader (no Edit tick) sees the text plainly.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, invalid } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { RulesKind } from "../contract.ts";
import { messages } from "../messages.ts";
import { parseRules } from "../rules.ts";
import dockhandWeb from "../web.tsx";

const pi = ids.workspace("pi");
const rulesThing = ids.thing("rules-thing", RulesKind);

/** The page: what its address shows, drawn by the page host. */
function Page() {
	return <PageView current page={usePageView()} />;
}

let page: PageStandIns;
let rulesField: ReturnType<typeof standInValue<string>>;
let ticks: readonly string[] = ["read", "edit"];
let saves: string[] = [];
beforeEach(async () => {
	rulesField = standInValue<string>("otherwise ask\n");
	saves = [];
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: rulesThing, kind: RulesKind.name, name: "Dockhand rules", ticks }],
			},
			serve: [
				standIn(RulesKind, ({ self }) => ({
					rules: () => rulesField.watch(self),
					setRules: async ({ rules: text }: { rules: string }) => {
						// The server's backstop, mirrored: refuse lines that aren't rules, with the message.
						// (`blocked_tool` stands in for a text the server's parse rejects but the page's accepts
						// at typing time — the draft-survival path is what is under test, not the parser.)
						const { problems } = parseRules(text);
						const refused = text.includes("blocked_tool")
							? [...problems, { line: 1, text: "deny blocked_tool" }]
							: problems;
						if (refused.length > 0) {
							const lines = refused.map(({ line }) => line).join(", ");
							throw invalid("args", `dockhand-approvals: not rules — line ${lines}`, {
								message: messages.message("problems", lines),
							});
						}
						saves.push(text);
						rulesField.set(text);
						return null;
					},
				})),
			],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "pirome.dockhand-approvals", facet: dockhandWeb }],
			address: `/w/${pi}/t/${rulesThing}/settings`,
		},
		context,
	);
	page.render(<Page />);
});
afterEach(() => page.close(context));

it("names lines that are no rules and disables Save while they stand", async () => {
	const field = await page.screen.findByLabelText("Rules");
	await page.user.clear(field);
	await page.user.type(field, "allow pull_image\nnonsense here\n");
	assert.equal((field as HTMLTextAreaElement).value, "allow pull_image\nnonsense here\n");
	await page.screen.findByText(/Not a rule, skipped: line 2/);
	const save = page.screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
	assert.equal(save.disabled, true);
	assert.deepEqual(saves, []);
	await page.user.click(save);
	assert.deepEqual(saves, [], "a disabled Save sends nothing");
});

it("keeps the draft when the server refuses the save, showing its message", async () => {
	const field = (await page.screen.findByLabelText("Rules")) as HTMLTextAreaElement;
	await page.user.clear(field);
	await page.user.type(field, "deny blocked_tool\notherwise ask\n");
	await page.user.click(page.screen.getByRole("button", { name: "Save" }));
	await page.screen.findByText(/Not a rule, skipped: line 1/);
	assert.equal(field.value, "deny blocked_tool\notherwise ask\n", "the draft stays to correct");
	assert.deepEqual(saves, []);

	const clean = await page.screen.findByLabelText("Rules");
	await page.user.clear(clean);
	await page.user.type(clean, "deny stop_container\notherwise ask\n");
	await page.user.click(page.screen.getByRole("button", { name: "Save" }));
	const deadline = Date.now() + 5000;
	while (saves.length === 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 25));
	assert.deepEqual(saves, ["deny stop_container\notherwise ask\n"]);
});

it("shows a reader the rules text plainly, with no field", async () => {
	ticks = ["read"];
	// Rebuild the stand-ins with only the read tick: the part renders the text, not the editor.
	page.close(context);
	rulesField = standInValue<string>("deny stop_container\notherwise ask\n");
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: rulesThing, kind: RulesKind.name, name: "Dockhand rules", ticks }],
			},
			serve: [
				standIn(RulesKind, ({ self }) => ({
					rules: () => rulesField.watch(self),
					setRules: async () => null,
				})),
			],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "pirome.dockhand-approvals", facet: dockhandWeb }],
			address: `/w/${pi}/t/${rulesThing}/settings`,
		},
		context,
	);
	page.render(<Page />);
	const shown = await page.screen.findByText(/deny stop_container/);
	assert.ok(shown !== undefined);
	assert.equal(page.screen.queryByLabelText("Rules"), null, "no editor for a reader");
});
