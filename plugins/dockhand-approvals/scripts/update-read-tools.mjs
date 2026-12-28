// Refreshes `READ_TOOLS` in `../rules.ts` from upstream mcp-dockhand's published read/write
// classification (`docs/tools.md` lists every tool with its mode). Run by hand when the deployed
// mcp-dockhand is upgraded (and periodically otherwise):
//
//   node plugins/dockhand-approvals/scripts/update-read-tools.mjs [ref]
//
// `ref` defaults to upstream `main`; pass a tag or commit to snapshot that revision. The script
// rewrites only the `READ_TOOLS` array, then prints what changed — review the diff, update the
// pinned commit in the array's comment if the ref moved, and run `npm run verify`. Drift in the
// snapshot fails safe in the meantime (a tool upstream reclassifies as read asks here until the
// list catches up), so this is upkeep, not a race. Never run as part of `npm run verify`: it
// needs the network, and the snapshot under test must be the committed one.
import { readFileSync, writeFileSync } from "node:fs";

const ref = process.argv[2] ?? "main";
const url = `https://raw.githubusercontent.com/strausmann/mcp-dockhand/${ref}/docs/tools.md`;
const response = await fetch(url, { headers: { "user-agent": "pirome-read-tools-update" } });
if (!response.ok) throw new Error(`update-read-tools: ${url} answered ${response.status}`);
const doc = await response.text();

const reads = [...new Set([...doc.matchAll(/^\| `([a-z0-9_]+)` \| read \|/gm)].map((match) => match[1]))].sort();
if (reads.length === 0)
	throw new Error("update-read-tools: no read tools parsed — upstream docs/tools.md changed shape?");

const rulesUrl = new URL("../rules.ts", import.meta.url);
const text = readFileSync(rulesUrl, "utf8");
const block = text.match(/export const READ_TOOLS: readonly string\[\] = \[[\s\S]*?\];/);
if (block === null) throw new Error("update-read-tools: READ_TOOLS block not found in rules.ts");
const current = [...block[0].matchAll(/"([a-z0-9_]+)"/g)].map((match) => match[1]);

const before = new Set(current);
const after = new Set(reads);
const added = reads.filter((name) => !before.has(name));
const removed = current.filter((name) => !after.has(name));

const replacement = `export const READ_TOOLS: readonly string[] = [\n${reads.map((name) => `\t${JSON.stringify(name)},`).join("\n")}\n];`;
writeFileSync(rulesUrl, text.replace(block[0], replacement));

console.log(`upstream ${ref}: ${reads.length} read tools (was ${current.length})`);
console.log(`newly read (now pass unless a rule names them): ${added.join(", ") || "none"}`);
console.log(`no longer read (now gated by default): ${removed.join(", ") || "none"}`);
console.log("next: review the diff, pin the upstream commit in rules.ts, run npm run format + npm run verify");
