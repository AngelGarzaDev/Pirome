// The GitHub plugin's texts: every key renders in both locales (the built-in `checkCatalog` helper is not
// exported by 1.11.0's `/v1/testing`, so this replicates its check locally).
import assert from "node:assert/strict";
import { it } from "node:test";
import { messages } from "../messages.ts";

it("renders every key of every locale", () => {
	const locales = messages.translations.map((entry) => entry.locale);
	assert.deepEqual(locales.sort(), ["de", "en"]);
	for (const entry of messages.translations) {
		for (const [key, text] of Object.entries(entry.messages)) {
			const params = typeof text === "function" ? Array.from({ length: text.length }, () => "x") : [];
			const rendered = messages.render({ key, namespace: messages.namespace, params });
			assert.equal(typeof rendered, "string", `${entry.locale}:${key} renders`);
			assert.ok(rendered.length > 0, `${entry.locale}:${key} is not empty`);
			assert.ok(!rendered.includes("{"), `${entry.locale}:${key} has no unfilled placeholder`);
		}
	}
});

it("carries the refusal keys the kind surfaces throw with", () => {
	for (const key of [
		"badBranch",
		"proposalGone",
		"repoNotPaired",
		"badRepo",
		"noToken",
		"needToken",
		"tokenNotHeld",
		"tokenUnreadable",
		"prNeedsHead",
		"unreachable",
		"answeredStatus",
		"notJson",
		"tokenRejected",
		"tokenUnknown",
		"bundleHeads",
		"movedOn",
		"noHistory",
		"scopeFailed",
		"gitFailed",
		"unsafeRemote",
		"approvePush",
		"deny",
	]) {
		for (const entry of messages.translations) {
			assert.ok(key in entry.messages, `${entry.locale}:${key} exists`);
		}
	}
});
