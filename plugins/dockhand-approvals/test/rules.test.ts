// The rules: parsing a text, which Dockhand tools the gate is on, and the verdict for a call.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_RULES, decide, dockhandTool, isGated, parseRules, WRITE_TOOLS } from "../rules.ts";

const rules = parseRules(`
# a comment
allow pull_image
ask restart_container
deny stop_stack
otherwise ask
`);

const verdict = (tool: string, texts = [rules], environment?: string) => decide(texts, tool, environment).verdict;

describe("parsing", () => {
	it("reads the rules in order, `otherwise`, and names the lines it can't read", () => {
		const parsed = parseRules(
			"allow pull_image\nnonsense here\nallow\nask restart_container extra words\notherwise deny\n",
		);
		assert.deepEqual(
			parsed.rules.map(({ verdict: v, pattern }) => [v, pattern]),
			[["allow", "pull_image"]],
		);
		assert.equal(parsed.otherwise, "deny");
		assert.deepEqual(
			parsed.problems.map(({ line }) => line),
			[2, 3, 4],
		);
	});

	it("asks for an unmatched gated tool without an `otherwise` line", () => {
		assert.equal(parseRules("allow pull_image").otherwise, "ask");
	});

	it("reads the default rules without a problem, asking about every built-in write tool", () => {
		const parsed = parseRules(DEFAULT_RULES);
		assert.deepEqual(parsed.problems, []);
		for (const tool of WRITE_TOOLS) assert.equal(decide([parsed], tool).verdict, "ask", tool);
		assert.deepEqual([...WRITE_TOOLS].sort(), [
			"create_stack",
			"pull_image",
			"restart_container",
			"restart_stack",
			"scan_image",
			"start_container",
			"start_stack",
			"stop_container",
			"stop_stack",
			"update_container",
			"update_stack_compose",
		]);
	});
});

describe("the gate's scope", () => {
	it("is on the built-in write tools and on tools a rule names, and nothing else", () => {
		assert.equal(isGated([rules], "restart_stack"), true, "built-in write tool, no rule of its own");
		assert.equal(isGated([rules], "create_stack"), true, "built-in write tool, no rule of its own");
		assert.equal(isGated([rules], "update_stack_compose"), true, "built-in write tool, no rule of its own");
		assert.equal(isGated([rules], "deploy_git_stack"), false, "a write tool nobody gated yet");
		assert.equal(isGated([rules], "list_containers"), false, "a read tool");
		assert.equal(
			isGated([parseRules("ask deploy_git_stack\n")], "deploy_git_stack"),
			true,
			"a rule gates a new tool, no code change",
		);
		assert.equal(isGated([parseRules("ask *_container\n")], "stop_container"), true);
		assert.equal(
			isGated([parseRules("ask *_container\n")], "list_containers"),
			false,
			"the pattern doesn't match reads here",
		);
	});

	it("does not gate exec_container until a rule does", () => {
		assert.equal(isGated([parseRules(DEFAULT_RULES)], "exec_container"), false);
		assert.equal(isGated([parseRules("ask exec_container\n")], "exec_container"), true);
	});
});

describe("Dockhand tool names", () => {
	it("reads the bare tool out of an installed MCP name", () => {
		assert.equal(dockhandTool("mcp__Dockhand__restart_container"), "restart_container");
		assert.equal(dockhandTool("mcp__dockhand__list_containers"), "list_containers");
		assert.equal(dockhandTool("mcp__Dockhand_3fa9c1__restart_container"), "restart_container");
		assert.equal(dockhandTool("mcp__searxng__web_url_read"), undefined);
		assert.equal(dockhandTool("bash"), undefined);
		assert.equal(dockhandTool("pi__mcp__server__make"), undefined);
		assert.equal(dockhandTool("mcp__Dockhand"), undefined);
	});
});

describe("the verdict", () => {
	it("prefers deny over ask over allow", () => {
		assert.equal(verdict("pull_image"), "allow");
		assert.equal(verdict("restart_container"), "ask");
		assert.equal(verdict("stop_stack"), "deny");
		assert.equal(verdict("update_container"), "ask", "no rule: otherwise");
	});

	it("a broad allow cannot soften a specific ask or deny", () => {
		const texts = [parseRules("allow *_stack\nask restart_stack\ndeny stop_stack\notherwise ask\n")];
		assert.equal(verdict("restart_stack", texts), "ask");
		assert.equal(verdict("stop_stack", texts), "deny");
		assert.equal(verdict("start_stack", texts), "allow");
	});

	it("narrows by environment only when the call carries one", () => {
		const texts = [parseRules("allow restart_container environment=3\nask restart_container\notherwise ask\n")];
		assert.equal(verdict("restart_container", texts, "3"), "allow");
		assert.equal(verdict("restart_container", texts, "1"), "ask");
		assert.equal(verdict("restart_container", texts), "ask", "no environment carried: the narrowed rule can't match");
	});

	it("matches environment patterns with `*`", () => {
		const texts = [parseRules("allow restart_container environment=*\nask restart_container\notherwise ask\n")];
		assert.equal(verdict("restart_container", texts, "anywhere"), "allow");
	});

	it("is the strictest of several rules texts", () => {
		const lenient = parseRules("allow restart_container\notherwise allow\n");
		assert.equal(verdict("restart_container", [lenient, rules]), "ask");
		assert.equal(verdict("restart_container", [rules, lenient]), "ask");
	});

	it("names the rule that decided", () => {
		assert.deepEqual(decide([rules], "restart_container"), { verdict: "ask", because: "ask restart_container" });
		assert.deepEqual(decide([rules], "update_container"), { verdict: "ask", because: "otherwise ask" });
	});
});
