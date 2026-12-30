// The rules kind on the server (`kindServer`): a rules thing made without a text starts with the default rules
// (every built-in write tool asked about), one made with a text starts with it, a Viewer reads it, and only an Admin of
// the place holds Edit and can replace it.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { DockhandApproval, RulesKind } from "../contract.ts";
import { dockhandApprovalsPlugin } from "../plugin.ts";
import { DEFAULT_RULES, parseRules } from "../rules.ts";
import DEFAULT_SERVER from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof RulesKind>;
beforeEach(async () => {
	k = await kindServer({ name: dockhandApprovalsPlugin.name, root: ROOT, server: DEFAULT_SERVER }, RulesKind, context);
});
afterEach(() => k.close());

it("lets only an Editor or above in the session answer an approval, within a day", () => {
	assert.equal(DockhandApproval.atLeast, "editor");
	assert.equal(DockhandApproval.lasts, 86_400_000);
});

it("starts a made rules thing from the default rules, and reads for a Viewer", async () => {
	const ann = await k.person("Ann");
	const made = await k.thingIn(k.pi, "Dockhand rules", {});
	await k.role(k.pi, made, { kind: "person", person: ann.person }, "viewer");
	await k.holding(ann, k.pi, made, async (ref, ctx) => {
		const read = withTicks(ref, "read")!;
		const text = await until(
			read.rules,
			(now) => typeof now === "string" && now !== "",
			within("the rules text", ctx),
		);
		assert.equal(text, DEFAULT_RULES);
		assert.deepEqual(parseRules(text).problems, []);
		assert.equal(withTicks(ref, "edit"), undefined, "a Viewer holds no Edit");
	});
});

it("starts a made rules thing from the text it was made with", async () => {
	const made = await k.thingIn(k.pi, "Dockhand rules", { rules: "allow pull_image\notherwise ask\n" });
	const owner = await k.person("Owner");
	await k.holding(owner, k.pi, made, async (ref, ctx) => {
		const read = withTicks(ref, "read")!;
		const text = await until(
			read.rules,
			(now) => typeof now === "string" && now !== "",
			within("the rules text", ctx),
		);
		assert.equal(text, "allow pull_image\notherwise ask\n");
	});
});

it("refuses a rules text with lines that aren't rules, at making and at setRules", async () => {
	await refused(
		k.thingIn(k.pi, "Dockhand rules", { rules: "allow pull_image\nnonsense here\n" }),
		"invalid",
		"problems",
	);
	const made = await k.thingIn(k.pi, "Dockhand rules", {});
	const owner = await k.person("Owner");
	await k.role(k.pi, made, { kind: "person", person: owner.person }, "admin");
	await k.holding(owner, k.pi, made, async (ref, ctx) => {
		const edit = withTicks(ref, "edit")!;
		await refused(edit.setRules({ rules: "deny stop_container\nallow\n" }, ctx), "invalid", "problems");
		await refused(edit.setRules({ rules: "otherwise allow\notherwise deny\n" }, ctx), "invalid", "problems");
		const read = withTicks(ref, "read")!;
		const text = await until(
			read.rules,
			(now) => typeof now === "string" && now !== "",
			within("the untouched rules text", ctx),
		);
		assert.equal(text, DEFAULT_RULES, "a refused save changed nothing");
	});
});

it("lets an Admin replace the rules, and no Editor", async () => {
	const ann = await k.person("Ann");
	const made = await k.thingIn(k.pi, "Dockhand rules", {});
	await k.role(k.pi, made, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, k.pi, made, async (ref) => {
		assert.equal(
			withTicks(ref, "edit"),
			undefined,
			"Edit is Admin's here: an Editor cannot choose what bypasses an ask",
		);
	});
	const owner = await k.person("Owner");
	await k.role(k.pi, made, { kind: "person", person: owner.person }, "admin");
	await k.holding(owner, k.pi, made, async (ref, ctx) => {
		await withTicks(ref, "edit")!.setRules({ rules: "deny stop_container\notherwise ask\n" }, ctx);
		const read = withTicks(ref, "read")!;
		const text = await until(
			read.rules,
			(now) => typeof now === "string" && now.startsWith("deny"),
			within("the new rules", ctx),
		);
		assert.match(text, /deny stop_container/);
	});
});

it("keeps its rules across a reload while held", async () => {
	const ann = await k.person("Ann");
	const made = await k.thingIn(k.pi, "Dockhand rules", {});
	await k.role(k.pi, made, { kind: "person", person: ann.person }, "admin");
	await k.holding(ann, k.pi, made, async (ref, ctx) => {
		await withTicks(ref, "edit")!.setRules({ rules: "deny stop_container\notherwise ask\n" }, ctx);
	});
	await k.reload();
	await k.holding(ann, k.pi, made, async (ref, ctx) => {
		const read = withTicks(ref, "read")!;
		const text = await until(
			read.rules,
			(now) => typeof now === "string" && now.startsWith("deny"),
			within("the rules after reload", ctx),
		);
		assert.match(text, /deny stop_container/);
		await withTicks(ref, "edit")!.setRules({ rules: "allow pull_image\notherwise ask\n" }, ctx);
		const changed = await until(
			read.rules,
			(now) => typeof now === "string" && now.startsWith("allow"),
			within("the rules after reload and a save", ctx),
		);
		assert.match(changed, /allow pull_image/);
	});
});
