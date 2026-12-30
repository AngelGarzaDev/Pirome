// The Speech settings part in a real page (`componentPage`): the catalogued labels draw, a bad URL
// shows its catalogued problem under the form and saves nothing, and a good save reaches the setter.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { navigate, PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { SpeechKind } from "../contract.ts";

/** The page: what its address shows, drawn by the page host. */
function Page() {
	return <PageView current page={usePageView()} />;
}

/**
 * Sets a field's text as a change would: CDP keystrokes land a character at a time and a controlled
 * field's value is reset between them (only the first character sticks), so set it through the native
 * setter with an input event, as `fireEvent.change` does. The Save press stays a real one.
 */
function setField(page: ComponentPage, label: string, text: string): void {
	const input = page.screen.getByLabelText(label) as HTMLInputElement;
	const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
	setter.call(input, text);
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

it("shows a bad URL's problem and saves nothing; a good save reaches the setter", async () => {
	const page = await componentPage({ as: "admin" });
	const speech = await page.make(SpeechKind, { name: "Speech", input: {} });
	navigate(`/w/${page.pi}/${page.team}/t/${speech}/settings`);
	page.render(<Page />);

	const sttUrl = await page.screen.findByLabelText("Speech-to-text URL");
	assert.equal((sttUrl as HTMLInputElement).value, "", "the defaults show first");
	setField(page, "Speech-to-text URL", "ftp://bad.example");
	await page.user.click(await page.screen.findByRole("button", { name: "Save speech settings" }));
	await page.screen.findByText("Speech-to-text URL must start with http:// or https://");
	assert.equal(
		page.calls.log.some((call) => call.method === "setSettings"),
		false,
		"nothing was saved",
	);

	setField(page, "Speech-to-text URL", "https://stt2.example.com/v1");
	await page.user.click(await page.screen.findByRole("button", { name: "Save speech settings" }));
	await page.loaded();
	assert.ok(
		page.calls.log.some(
			(call) =>
				call.method === "setSettings" &&
				(call.args[0] as { sttUrl?: unknown } | undefined)?.sttUrl === "https://stt2.example.com/v1",
		),
		"the good save reached setSettings",
	);
	assert.equal(page.screen.queryByRole("alert"), null);
	assert.deepEqual(page.errors, []);
});
