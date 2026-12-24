// The mode helpers (Durable show-filter.js behavior): modes, per-chat keys, guarded storage.
import assert from "node:assert/strict";
import { it } from "node:test";
import { normalizeShowMode, readShowMode, showFilterKey, visibleInMode, writeShowMode } from "../show-modes.ts";

function memoryStorage(initial: Record<string, string> = {}) {
	const box = new Map(Object.entries(initial));
	return {
		getItem: (key: string) => box.get(key) ?? null,
		setItem: (key: string, value: string) => void box.set(key, value),
		box,
	};
}

it("normalizes unknown modes to Everything", () => {
	assert.equal(normalizeShowMode("problems"), "problems");
	assert.equal(normalizeShowMode("conversation"), "conversation");
	assert.equal(normalizeShowMode("everything"), "everything");
	assert.equal(normalizeShowMode("nope"), "everything");
	assert.equal(normalizeShowMode(null), "everything");
	assert.equal(normalizeShowMode(undefined), "everything");
});

it("remembers the choice per chat, and only there", () => {
	assert.equal(showFilterKey("c1"), "angel.show-filter:c1");
	const storage = memoryStorage();
	writeShowMode(storage, "c1", "problems");
	assert.equal(readShowMode(storage, "c1"), "problems");
	assert.equal(readShowMode(storage, "c2"), "everything");
	writeShowMode(storage, "c1", "conversation");
	assert.equal(readShowMode(storage, "c1"), "conversation");
});

it("survives blocked or missing storage", () => {
	const blocked = {
		getItem: () => {
			throw new Error("denied");
		},
		setItem: () => {
			throw new Error("denied");
		},
	};
	assert.equal(readShowMode(blocked, "c1"), "everything");
	writeShowMode(blocked, "c1", "problems"); // must not throw
	assert.equal(readShowMode(null, "c1"), "everything");
	assert.equal(readShowMode(undefined, "c1"), "everything");
});

it("shows each row class only in its modes", () => {
	for (const rowClass of ["conversation", "problem", "work"] as const) {
		assert.equal(visibleInMode(rowClass, "everything"), true, rowClass);
	}
	assert.equal(visibleInMode("conversation", "conversation"), true);
	assert.equal(visibleInMode("problem", "conversation"), false);
	assert.equal(visibleInMode("work", "conversation"), false);
	assert.equal(visibleInMode("problem", "problems"), true);
	assert.equal(visibleInMode("conversation", "problems"), false);
	assert.equal(visibleInMode("work", "problems"), false);
});
