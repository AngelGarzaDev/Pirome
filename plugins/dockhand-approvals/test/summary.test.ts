// The argument summary a person is asked about: stable between identical calls (the gate compares it to spot
// changed arguments), sorted, secret-naming values redacted, and the environment read out of the one key
// mcp-dockhand's tools carry.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assessArguments, environmentOf, SUMMARY_MAX, summarizeArguments } from "../summary.ts";

describe("summarizeArguments", () => {
	it("renders ids and names readably, keys sorted at every depth", () => {
		assert.equal(summarizeArguments({ name: "media", environmentId: 3 }), `{"environmentId": 3, "name": "media"}`);
		assert.equal(summarizeArguments({ b: { d: 1, c: [2, 1] }, a: true }), `{"a": true, "b": {"c": [2, 1], "d": 1}}`);
	});

	it("is identical for identical arguments in any key order", () => {
		assert.equal(summarizeArguments({ a: 1, b: 2 }), summarizeArguments({ b: 2, a: 1 }));
		assert.notEqual(summarizeArguments({ a: 1 }), summarizeArguments({ a: 2 }));
	});

	it("redacts values under secret-naming keys, at any depth, including the wider spellings", () => {
		const shown = summarizeArguments({
			password: "hunter2",
			nested: { apiToken: "dh_x", keep: "yes" },
			privateKey: "priv_numeric",
			signing_key: "sign_numeric",
			bearer: "bear_numeric",
			jwt: "jwt_numeric",
		});
		for (const secret of ["hunter2", "dh_x", "priv_numeric", "sign_numeric", "bear_numeric", "jwt_numeric"])
			assert.equal(shown.includes(secret), false, secret);
		assert.match(shown, /"password": "\[redacted\]"/);
		assert.match(shown, /"keep": "yes"/);
	});

	it("redacts env-var pair values by their name, by SCREAMING_SNAKE, and by upstream's isSecret", () => {
		const shown = summarizeArguments({
			envVars: [
				{ key: "DB_PASSWORD", value: "pair_secret_1" },
				{ key: "DATABASE_URL", value: "pair_secret_2" },
				{ key: "PLAIN", value: "pair_secret_3", isSecret: true },
				{ key: "REGION", value: "eu-central" },
			],
		});
		for (const secret of ["pair_secret_1", "pair_secret_2", "pair_secret_3"])
			assert.equal(shown.includes(secret), false, secret);
		assert.match(shown, /"eu-central"/, "an innocuous pair value still shows");
		assert.match(shown, /"DB_PASSWORD"/, "the variable's name stays readable");
	});

	it("redacts credential assignments inside string payloads and passwords in URLs", () => {
		const shown = summarizeArguments({
			compose: "services:\n  app:\n    environment:\n      - PASSWORD=hunter2\n      - LOG_LEVEL=debug\n",
			rawEnvContent: "API_TOKEN=tok_asdf\n SERVICE_NAME=web\n",
			image: "postgres://user:url_secret@db.internal:5432/app",
		});
		for (const secret of ["hunter2", "tok_asdf", "url_secret"]) assert.equal(shown.includes(secret), false, secret);
		assert.match(shown, /LOG_LEVEL=debug/, "non-credential assignments still show");
		assert.match(shown, /SERVICE_NAME=web/);
	});

	it("redacts PEM blocks, JWTs, dh_ tokens and long credential-shaped strings, but keeps hex ids", () => {
		// Innocuous key names throughout: only the string scrubbing can catch these.
		const shown = summarizeArguments({
			content: "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBg-secret\n-----END PRIVATE KEY-----",
			note: "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signaturepart",
			remark: "dh_abcdefghijklmnopqrstuvwxyz0123456789",
			blob: "payload AbCxyzGHIJ0123456789AbCxyzGHIJ0123456789 tail",
			containerId: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
		});
		for (const secret of [
			"MIIEvQIBADANBg-secret",
			"eyJhbGciOiJIUzI1NiJ9",
			"dh_abcdefghijklmnopqrstuvwxyz0123456789",
			"AbCxyzGHIJ0123456789AbCxyzGHIJ0123456789",
		])
			assert.equal(shown.includes(secret), false, secret);
		assert.match(shown, /0123456789abcdef0123456789abcdef/, "a pure-hex container id still shows");
	});

	it("renders what JSON can't say without throwing", () => {
		assert.equal(summarizeArguments({ fn: () => 1 }), `{"fn": function}`);
		const circular: Record<string, unknown> = {};
		circular.self = circular;
		assert.match(summarizeArguments(circular), /\[circular\]/);
		assert.equal(summarizeArguments(undefined), "undefined");
	});
});

describe("assessArguments", () => {
	it("shows nothing hidden for ordinary arguments", () => {
		assert.deepEqual(assessArguments({ environmentId: 3, name: "media" }), {
			summary: `{"environmentId": 3, "name": "media"}`,
			hidden: false,
			tooLong: false,
		});
	});

	it("flags a container nested past the depth limit instead of collapsing it silently", () => {
		const deep = (x: number) => ({ a: { b: { c: { d: { e: { f: { x } } } } } } });
		assert.equal(assessArguments(deep(1)).summary, assessArguments(deep(2)).summary, "the rendering collides…");
		assert.equal(assessArguments(deep(1)).hidden, true, "…so the gate refuses rather than compares or asks");
	});

	it("flags values JSON cannot tell apart", () => {
		assert.equal(assessArguments({ v: Number.NaN }).hidden, true);
		assert.equal(assessArguments({ v: 10n }).hidden, true);
		const circular: Record<string, unknown> = {};
		circular.self = circular;
		assert.equal(assessArguments(circular).hidden, true);
	});

	it("caps a huge rendering instead of building it whole", () => {
		const assessed = assessArguments({ compose: "x".repeat(SUMMARY_MAX * 10) });
		assert.equal(assessed.tooLong, true);
		assert.ok(assessed.summary.length <= SUMMARY_MAX + 1, `summary bounded at ${assessed.summary.length}`);
		assert.match(assessed.summary, /…$/);
	});
});

describe("environmentOf", () => {
	it("reads the environmentId upstream tools carry, as a string", () => {
		assert.equal(environmentOf({ environmentId: 1, containerId: "abc" }), "1");
		assert.equal(environmentOf({ environmentId: "HTPC" }), "HTPC");
		assert.equal(environmentOf({ environmentId: 0 }), "0");
	});

	it("ignores every other spelling, so a decoy key can't steer the answer", () => {
		assert.equal(environmentOf({ env_id: 3 }), undefined);
		assert.equal(environmentOf({ environmentId: 3, env_id: 99 }), "3", "the canonical key, alone");
		assert.equal(environmentOf({ environment: { id: 7 } }), undefined);
		assert.equal(environmentOf({ environmentId: "" }), undefined);
		assert.equal(environmentOf({ name: "media" }), undefined);
		assert.equal(environmentOf(undefined), undefined);
		assert.equal(environmentOf([1, 2]), undefined);
	});
});
