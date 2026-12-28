// The argument summary a person is asked about: stable between identical calls (the gate compares it to spot
// changed arguments), sorted, secret-named values redacted, and the environment read out of the usual keys.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { environmentOf, summarizeArguments } from "../summary.ts";

describe("summarizeArguments", () => {
	it("renders ids and names readably, keys sorted at every depth", () => {
		assert.equal(summarizeArguments({ name: "media", environmentId: 3 }), `{"environmentId": 3, "name": "media"}`);
		assert.equal(summarizeArguments({ b: { d: 1, c: [2, 1] }, a: true }), `{"a": true, "b": {"c": [2, 1], "d": 1}}`);
	});

	it("is identical for identical arguments in any key order", () => {
		assert.equal(summarizeArguments({ a: 1, b: 2 }), summarizeArguments({ b: 2, a: 1 }));
		assert.notEqual(summarizeArguments({ a: 1 }), summarizeArguments({ a: 2 }));
	});

	it("redacts values under secret-naming keys, at any depth", () => {
		const shown = summarizeArguments({ password: "hunter2", nested: { apiToken: "dh_x", keep: "yes" } });
		assert.equal(shown.includes("hunter2"), false);
		assert.equal(shown.includes("dh_x"), false);
		assert.match(shown, /"password": "\[redacted\]"/);
		assert.match(shown, /"keep": "yes"/);
	});

	it("renders what JSON can't say without throwing", () => {
		assert.equal(summarizeArguments({ fn: () => 1 }), `{"fn": function}`);
		const circular: Record<string, unknown> = {};
		circular.self = circular;
		assert.match(summarizeArguments(circular), /\[circular\]/);
		assert.equal(summarizeArguments(undefined), "undefined");
	});
});

describe("environmentOf", () => {
	it("reads the environment id upstream tools carry", () => {
		assert.equal(environmentOf({ environmentId: 1, containerId: "abc" }), "1");
		assert.equal(environmentOf({ environmentId: "HTPC" }), "HTPC");
		assert.equal(environmentOf({ env_id: 3 }), "3");
		assert.equal(environmentOf({ environment: { id: 7 } }), "7");
	});

	it("is undefined when no environment is carried", () => {
		assert.equal(environmentOf({ name: "media" }), undefined);
		assert.equal(environmentOf({ environmentId: "" }), undefined);
		assert.equal(environmentOf(undefined), undefined);
		assert.equal(environmentOf([1, 2]), undefined);
	});
});
