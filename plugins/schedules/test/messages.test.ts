// The schedules plugin's texts: every key in the catalog renders a text (the built-in `checkCatalog`
// helper is not exported by 1.11.0's `/v1/testing`, so this replicates its check locally).
import assert from "node:assert/strict";
import { it } from "node:test";
import { messages } from "../messages.ts";

it("renders every key of every locale", () => {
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
