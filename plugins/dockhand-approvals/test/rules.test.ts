// The rules: parsing a text, which Dockhand tools the gate is on, and the verdict for a call.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_RULES, decide, dockhandTool, isGated, parseRules, READ_TOOLS, WRITE_TOOLS } from "../rules.ts";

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

	it("names a second `otherwise` line as a problem, keeping the first", () => {
		const parsed = parseRules("otherwise allow\notherwise deny\n");
		assert.equal(parsed.otherwise, "allow");
		assert.deepEqual(
			parsed.problems.map(({ line }) => line),
			[2],
		);
	});

	it("asks for an unmatched gated tool without an `otherwise` line", () => {
		assert.equal(parseRules("allow pull_image").otherwise, "ask");
	});

	it("reads the default rules without a problem, asking about every gated tool", () => {
		const parsed = parseRules(DEFAULT_RULES);
		assert.deepEqual(parsed.problems, []);
		assert.equal(parsed.otherwise, "ask");
		for (const tool of [
			"start_container",
			"stop_container",
			"restart_container",
			"create_stack",
			"update_stack_compose",
			"exec_container",
			"run_container_exec",
			"delete_container",
			"deploy_stack",
			"deploy_git_stack",
		])
			assert.equal(decide([parsed], tool).verdict, "ask", tool);
		assert.equal(isGated([parsed], "list_containers"), false, "a known read under the default rules");
	});

	it("matches a many-star pattern against a long name without hanging", () => {
		const parsed = parseRules(`ask ${"a*".repeat(50)}b\n`);
		assert.equal(parsed.rules[0]!.matches("a".repeat(500)), false);
		assert.equal(parsed.rules[0]!.matches(`${"a".repeat(500)}b`), true);
	});
});

describe("the gate's scope", () => {
	it("is on every tool that isn't a known read, and on a read a rule names — nothing else", () => {
		assert.equal(isGated([rules], "restart_stack"), true, "a write tool, no rule of its own");
		assert.equal(isGated([rules], "create_stack"), true, "a write tool, no rule of its own");
		assert.equal(isGated([rules], "exec_container"), true, "exec is gated by default now");
		assert.equal(isGated([rules], "delete_container"), true, "a destructive write nobody listed");
		assert.equal(isGated([rules], "some_future_write_tool"), true, "unclassified counts as write");
		assert.equal(isGated([rules], "list_containers"), false, "a known read, unnamed by any rule");
		assert.equal(
			isGated([parseRules("ask list_containers\n")], "list_containers"),
			true,
			"a rule naming a read gates it",
		);
		assert.equal(isGated([parseRules("ask deploy_git_stack\n")], "deploy_git_stack"), true);
		assert.equal(
			isGated([parseRules("ask *_container\n")], "get_container"),
			true,
			"a pattern naming a read gates it",
		);
		assert.equal(isGated([parseRules("ask *\n")], "list_containers"), true, "ask * gates reads too, as written");
	});

	it("enumerates every upstream non-read tool by name, disjoint from the reads", () => {
		assert.equal(WRITE_TOOLS.length, 247);
		assert.equal(new Set(WRITE_TOOLS).size, WRITE_TOOLS.length, "no duplicates");
		assert.equal(READ_TOOLS.length + WRITE_TOOLS.length, 403, "the whole upstream table");
		for (const tool of WRITE_TOOLS) assert.equal(READ_TOOLS.includes(tool), false, tool);
		for (const write of [
			"exec_container",
			"run_container_exec",
			"delete_stack",
			"create_stack",
			"trigger_git_webhook",
			"activate_license",
		])
			assert.ok(WRITE_TOOLS.includes(write), write);
	});

	it("classifies the tools anyone would ask about the way upstream does", () => {
		for (const read of ["list_containers", "get_server_info", "get_stack_env_raw", "list_stacks"]) {
			assert.ok(READ_TOOLS.includes(read), `${read} is a known read`);
			assert.equal(isGated([parseRules(DEFAULT_RULES)], read), false, read);
		}
		for (const write of [
			"exec_container",
			"run_container_exec",
			"delete_stack",
			"create_stack",
			"trigger_git_webhook",
		]) {
			assert.equal(READ_TOOLS.includes(write), false, `${write} is not a known read`);
			assert.equal(isGated([parseRules(DEFAULT_RULES)], write), true, write);
		}
	});
});

describe("Dockhand tool names", () => {
	it("reads the bare tool out of an installed MCP name", () => {
		assert.equal(dockhandTool("mcp__Dockhand__restart_container"), "restart_container");
		assert.equal(dockhandTool("mcp__dockhand__list_containers"), "list_containers");
		assert.equal(dockhandTool("mcp__Dockhand_3fa9c1__restart_container"), "restart_container");
		assert.equal(dockhandTool("mcp__Dockhand2__restart_container"), "restart_container", "a numbered sibling server");
		assert.equal(dockhandTool("mcp__Dockhand-2__restart_container"), "restart_container");
		assert.equal(dockhandTool("mcp__Dockhand__create-stack"), "create_stack", "a hyphen reads as an underscore");
		assert.equal(dockhandTool("mcp__searxng__web_url_read"), undefined);
		assert.equal(dockhandTool("mcp__notdockhandstuff__x"), undefined);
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

	it("a broad allow cannot soften a specific ask or deny in the same tier", () => {
		const texts = [parseRules("allow *_stack\nask restart_stack\ndeny stop_stack\notherwise ask\n")];
		assert.equal(verdict("restart_stack", texts), "ask");
		assert.equal(verdict("stop_stack", texts), "deny");
		assert.equal(verdict("start_stack", texts), "allow");
	});

	it("a narrowed rule is an environment-scoped exception to an unnarrowed one", () => {
		const softensAsk = [parseRules("allow restart_container environment=3\nask restart_container\notherwise ask\n")];
		assert.equal(verdict("restart_container", softensAsk, "3"), "allow");
		assert.equal(verdict("restart_container", softensAsk, "1"), "ask");
		assert.equal(
			verdict("restart_container", softensAsk),
			"ask",
			"no environment carried: the narrowed rule can't match",
		);
		const softensDeny = [
			parseRules("deny restart_container\nallow restart_container environment=3\notherwise ask\n"),
		];
		assert.equal(verdict("restart_container", softensDeny, "3"), "allow", "the narrowed exception, as written");
		assert.equal(verdict("restart_container", softensDeny, "1"), "deny");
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
