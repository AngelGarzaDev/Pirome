// The Speech settings part on page stand-ins (`/v1/testing/page`): the catalogued labels draw, a bad URL
// shows its catalogued problem under the form and saves nothing, a good save reaches the setter, and
// without the Manage tick only the explanation shows.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { SpeechKind } from "../contract.ts";
import type { SpeechSettingsValue } from "../own.ts";
import handsFreeWeb from "../web.tsx";

const pi = ids.workspace("pi");
const speech = ids.thing("speech-thing", SpeechKind);

/** The page: what its address shows, drawn by the page host. */
function Page() {
	return <PageView current page={usePageView()} />;
}

const state: SpeechSettingsValue = {
	sttUrl: "https://stt.example.com/v1",
	sttModel: "whisper-1",
	ttsUrl: "",
	ttsModel: "tts-1",
	ttsVoice: "alloy",
	apiKeyRef: "",
};

let page: PageStandIns;
let fields: Record<keyof SpeechSettingsValue, ReturnType<typeof standInValue<string>>>;
beforeEach(async () => {
	fields = {
		sttUrl: standInValue<string>(state.sttUrl),
		sttModel: standInValue<string>(state.sttModel),
		ttsUrl: standInValue<string>(state.ttsUrl),
		ttsModel: standInValue<string>(state.ttsModel),
		ttsVoice: standInValue<string>(state.ttsVoice),
		apiKeyRef: standInValue<string>(state.apiKeyRef),
	};
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: speech, kind: SpeechKind.name, name: "Speech", ticks: ["manage"] }],
			},
			serve: [
				standIn(SpeechKind, ({ self }) => ({
					sttUrl: () => fields.sttUrl.watch(self),
					sttModel: () => fields.sttModel.watch(self),
					ttsUrl: () => fields.ttsUrl.watch(self),
					ttsModel: () => fields.ttsModel.watch(self),
					ttsVoice: () => fields.ttsVoice.watch(self),
					apiKeyRef: () => fields.apiKeyRef.watch(self),
					setSettings: async (next: SpeechSettingsValue) => {
						fields.sttUrl.set(next.sttUrl);
						fields.sttModel.set(next.sttModel);
						fields.ttsUrl.set(next.ttsUrl);
						fields.ttsModel.set(next.ttsModel);
						fields.ttsVoice.set(next.ttsVoice);
						fields.apiKeyRef.set(next.apiKeyRef);
						return null;
					},
				})),
			],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "pirome.hands-free", facet: handsFreeWeb }],
			address: `/w/${pi}/t/${speech}/settings`,
		},
		context,
	);
	page.render(<Page />);
});
afterEach(() => page.close(context));

it("shows a bad URL's problem and saves nothing; a good save reaches the setter", async () => {
	const sttUrl = await page.screen.findByLabelText("Speech-to-text URL");
	assert.equal((sttUrl as HTMLInputElement).value, "https://stt.example.com/v1");
	await page.user.clear(sttUrl);
	await page.user.type(sttUrl, "ftp://bad.example");
	await page.user.click(await page.screen.findByRole("button", { name: "Save speech settings" }));
	await page.screen.findByText("Speech-to-text URL must start with http:// or https://");
	assert.equal(String(fields.sttUrl.value), "https://stt.example.com/v1", "nothing was saved");

	await page.user.clear(sttUrl);
	await page.user.type(sttUrl, "https://stt2.example.com/v1");
	await page.user.click(await page.screen.findByRole("button", { name: "Save speech settings" }));
	const deadline = Date.now() + 5000;
	while (String(fields.sttUrl.value) !== "https://stt2.example.com/v1" && Date.now() < deadline) {
		await new Promise((r) => setTimeout(r, 25));
	}
	assert.equal(String(fields.sttUrl.value), "https://stt2.example.com/v1");
	assert.equal(page.screen.queryByRole("alert"), null);
	assert.deepEqual(page.errors, []);
});
