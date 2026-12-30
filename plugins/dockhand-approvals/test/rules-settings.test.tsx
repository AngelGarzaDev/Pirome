// The rules thing's Settings part in a real page (`componentPage`): a text with lines that are no
// rules names them and disables Save; a refused save keeps the draft and shows the server's message; a
// reader (no Edit tick) sees the text plainly.
import assert from "node:assert/strict";
import { it } from "node:test";
import { invalid } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { navigate, PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { RulesKind } from "../contract.ts";
import { messages } from "../messages.ts";

/** The page: what its address shows, drawn by the page host. */
function Page() {
	return <PageView current page={usePageView()} />;
}

/** A page showing an Admin-made rules thing's Settings, its text as made. */
async function shownRules(rules: string): Promise<ComponentPage> {
	const page = await componentPage({ as: "admin" });
	const thing = await page.make(RulesKind, { name: "Dockhand rules", input: { rules } });
	navigate(`/w/${page.pi}/${page.team}/t/${thing}/settings`);
	page.render(<Page />);
	return page;
}

/** The Rules field as it stands now (typing remounts it, so never hold one across a press). */
function field(page: ComponentPage): HTMLTextAreaElement {
	return page.screen.getByLabelText("Rules") as HTMLTextAreaElement;
}

/**
 * Sets the field's text as a change would: CDP keystrokes land a character at a time and the field's
 * controlled value is reset between them (only the first character sticks), so set it through the
 * native setter with an input event, as `fireEvent.change` does. The Save press stays a real one.
 */
function setRulesText(page: ComponentPage, text: string): void {
	const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
	setter.call(field(page), text);
	field(page).dispatchEvent(new Event("input", { bubbles: true }));
}

it("names lines that are no rules and disables Save while they stand", async () => {
	const page = await shownRules("otherwise ask\n");
	await page.screen.findByLabelText("Rules");
	setRulesText(page, "allow pull_image\nnonsense here\n");
	assert.equal(field(page).value, "allow pull_image\nnonsense here\n");
	await page.screen.findByText(/Not a rule, skipped: line 2/);
	const save = page.screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
	assert.equal(save.disabled, true);
	assert.equal(
		page.calls.log.some((call) => call.method === "setRules"),
		false,
		"a disabled Save sends nothing",
	);
	assert.deepEqual(page.errors, []);
});

it("keeps the draft when the server refuses the save, showing its message", async () => {
	const page = await shownRules("otherwise ask\n");
	await page.screen.findByLabelText("Rules");
	setRulesText(page, "deny blocked_tool\notherwise ask\n");
	// The server's backstop, as it refuses a text its parse rejects (the draft-survival path is what is
	// under test, not the parser, which here accepts the line): refuse the next setRules with its message.
	page.calls.refuse(
		RulesKind,
		"setRules",
		invalid("args", "dockhand-approvals: not rules — line 1", { message: messages.message("problems", "1") }),
	);
	await page.user.click(page.screen.getByRole("button", { name: "Save" }));
	await page.screen.findByText(/Not a rule, skipped: line 1/);
	assert.equal(field(page).value, "deny blocked_tool\notherwise ask\n", "the draft stays to correct");

	setRulesText(page, "deny stop_container\notherwise ask\n");
	await page.user.click(page.screen.getByRole("button", { name: "Save" }));
	await page.loaded();
	assert.ok(
		page.calls.log.some(
			(call) =>
				call.method === "setRules" &&
				(call.args[0] as { rules?: unknown } | undefined)?.rules === "deny stop_container\notherwise ask\n",
		),
		"the clean text was saved",
	);
	assert.equal(page.screen.queryByText(/Not a rule, skipped/), null, "the refusal's line cleared");
	assert.deepEqual(page.errors, []);
});

it("shows a reader the rules text plainly, with no field", async () => {
	const page = await shownRules("deny stop_container\notherwise ask\n");
	await page.screen.findByLabelText("Rules");
	await page.setRole("viewer");
	await waitFor(() => assert.equal(page.screen.queryByLabelText("Rules"), null, "no editor for a reader"));
	await page.screen.findByText(/deny stop_container/);
	assert.deepEqual(page.errors, []);
});
