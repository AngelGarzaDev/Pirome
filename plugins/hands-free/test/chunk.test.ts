import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chunkText, speechChunks, stripMarkdownForSpeech } from "../speech-client.ts";

describe("speech text preparation", () => {
	it("keeps link text and drops the URL", () => {
		const out = speechChunks("Hello **world**, see [the docs](https://example.com/secret-path) now.");
		assert.deepEqual(out, ["Hello world, see the docs now."]);
	});

	it("replaces code fences with the word code", () => {
		const out = speechChunks("Before.\n\n```js\nconst hiddenCode = 1;\n```\n\nAfter.").join(" ");
		assert.ok(out.includes("code"));
		assert.ok(!out.includes("hiddenCode"));
		assert.ok(out.includes("After."));
	});

	it("keeps snake_case inside inline code", () => {
		assert.deepEqual(speechChunks("Use `my_function` here."), ["Use my_function here."]);
	});

	it("strips markdown markers for speech", () => {
		assert.equal(stripMarkdownForSpeech("# Title\n\nSome *emphasis* text."), "Title Some emphasis text.");
	});

	it("splits long text at sentence boundaries", () => {
		const chunks = chunkText("One sentence here. Another sentence here. Third one follows.", 20);
		assert.ok(chunks.length >= 2);
		assert.ok(chunks.every((c) => c.length <= 20));
	});

	it("hard-splits a single over-long word", () => {
		const chunks = chunkText("a".repeat(50), 20);
		assert.deepEqual(
			chunks.map((c) => c.length),
			[20, 20, 10],
		);
	});

	it("returns no chunks for empty text", () => {
		assert.deepEqual(chunkText("   "), []);
		assert.deepEqual(speechChunks(""), []);
	});
});

describe("decimal numbers in chunks", () => {
	it("keeps 3.14 together instead of splitting at the decimal point", () => {
		const chunks = chunkText("Pi is 3.14 metres long today ok.", 10);
		assert.ok(
			chunks.some((c) => c.includes("3.14")),
			chunks.join("|"),
		);
	});

	it("preserves sentence text when chunks are joined", () => {
		const text = "First sentence here. Second one follows! Is this the third?";
		assert.equal(speechChunks(text, 20).join(" "), text);
	});
});
