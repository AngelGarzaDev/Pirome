// The job kind's worker tools, as the harness will install them: each tool's registered name is a
// kebab-case verb. The harness refuses snake_case verbs ("set_enabled is no kebab-case verb") and leaves
// the tool uninstalled in sessions — the names are string literals in worker.ts, so this reads them
// there and checks each one round-trips through the agent form, exactly as the harness checks.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { agentTool, toolOfAgent } from "@earendil-works/pi-roam/v1";
import { JobKind } from "../contract.ts";

it("registers every worker tool under a kebab-case verb", () => {
	const source = readFileSync(new URL("../worker.ts", import.meta.url), "utf8");
	const names = [...source.matchAll(/defineTool\(\{\s*name:\s*"([^"]+)"/g)].map((m) => m[1]);
	assert.deepEqual(names, ["make", "read", "configure", "set-enabled", "run-now", "history"]);
	for (const verb of names) {
		assert.equal(
			toolOfAgent(agentTool(JobKind.name, verb))?.verb,
			verb,
			`${verb} is no kebab-case verb for ${JobKind.name}`,
		);
	}
});
