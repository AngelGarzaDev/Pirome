// A stand-in mcp-dockhand server for the e2e test: just enough MCP over stdio (initialize, tools/list,
// tools/call, ping) to be a Dockhand-shaped server named Dockhand, whose tools install as
// `mcp__Dockhand__<tool>`. Every call is appended as one JSON line to the log file named by argv[2], so a test
// can see whether (and how often) a call actually executed. It is a fixture, never run outside the test.
import { appendFileSync } from "node:fs";

const logPath = process.argv[2];
const TOOLS = [
	{
		name: "restart_container",
		description: "Restart a container (fake).",
		inputSchema: {
			type: "object",
			properties: { environmentId: { type: "number" }, containerId: { type: "string" } },
			required: ["environmentId", "containerId"],
		},
	},
	{
		name: "create_stack",
		description: "Create a stack (fake).",
		inputSchema: {
			type: "object",
			properties: {
				environmentId: { type: "number" },
				name: { type: "string" },
				compose: { type: "string" },
			},
			required: ["environmentId", "name"],
		},
	},
	{
		name: "exec_container",
		description: "Exec in a container (fake, write).",
		inputSchema: {
			type: "object",
			properties: { environmentId: { type: "number" }, containerId: { type: "string" } },
			required: ["environmentId", "containerId"],
		},
	},
	{
		name: "stop_stack",
		description: "Stop a stack (fake).",
		inputSchema: {
			type: "object",
			properties: { environmentId: { type: "number" }, name: { type: "string" } },
			required: ["environmentId", "name"],
		},
	},
	{
		name: "pull_image",
		description: "Pull an image (fake).",
		inputSchema: {
			type: "object",
			properties: { environmentId: { type: "number" }, name: { type: "string" } },
			required: ["environmentId", "name"],
		},
	},
	{
		name: "list_containers",
		description: "List containers (fake, read-only).",
		inputSchema: { type: "object", properties: { environmentId: { type: "number" } } },
	},
];

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
	buffer += chunk;
	for (;;) {
		const at = buffer.indexOf("\n");
		if (at < 0) return;
		const line = buffer.slice(0, at).trim();
		buffer = buffer.slice(at + 1);
		if (line !== "") handle(line);
	}
});

function send(message) {
	process.stdout.write(`${JSON.stringify(message)}\n`);
}

function handle(line) {
	let request;
	try {
		request = JSON.parse(line);
	} catch {
		return;
	}
	const { id, method, params } = request;
	if (id === undefined || id === null) return; // a notification: nothing to answer
	const reply = (result) => send({ jsonrpc: "2.0", id, result });
	if (method === "initialize")
		reply({
			protocolVersion: params?.protocolVersion ?? "2025-03-26",
			capabilities: { tools: { listChanged: false } },
			serverInfo: { name: "Dockhand", version: "0.0.0-test" },
			instructions: "Fake Dockhand for approvals tests.",
		});
	else if (method === "ping") reply({});
	else if (method === "tools/list") reply({ tools: TOOLS });
	else if (method === "tools/call") {
		const call = { tool: params?.name ?? "", arguments: params?.arguments ?? {} };
		if (logPath !== undefined) appendFileSync(logPath, `${JSON.stringify(call)}\n`);
		reply({ content: [{ type: "text", text: `fake ${call.tool} done` }], isError: false });
	} else send({ jsonrpc: "2.0", id, error: { code: -32601, message: `unknown method ${method}` } });
}
