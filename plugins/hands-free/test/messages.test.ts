// Hands-free's texts: every locale carries the same keys and every key renders (the built-in
// `checkCatalog` helper is not exported by 1.11.0's `/v1/testing`, so this replicates its check locally).
import assert from "node:assert/strict";
import { it } from "node:test";
import { messages } from "../messages.ts";

it("carries the same keys in every locale and renders every key", () => {
	const locales = messages.translations;
	assert.ok(locales.length >= 2, "English and German catalogs ship");
	const keys = new Set(Object.keys(locales[0]!.messages));
	for (const entry of locales) {
		assert.deepEqual(new Set(Object.keys(entry.messages)), keys, `${entry.locale} carries every key`);
		for (const [key, text] of Object.entries(entry.messages)) {
			const params = typeof text === "function" ? Array.from({ length: text.length }, () => "x") : [];
			const rendered = messages.render({ key, namespace: messages.namespace, params });
			assert.equal(typeof rendered, "string", `${entry.locale}:${key} renders`);
			assert.ok(rendered.length > 0, `${entry.locale}:${key} is not empty`);
			assert.ok(!rendered.includes("{"), `${entry.locale}:${key} has no unfilled placeholder`);
		}
	}
});
