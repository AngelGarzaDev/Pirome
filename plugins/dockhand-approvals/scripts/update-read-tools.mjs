// Refreshes `READ_TOOLS` and `WRITE_TOOLS` in `../rules.ts` from upstream mcp-dockhand's published
// read/write classification (`docs/tools.md` lists every tool with its mode). Run by hand when the
// deployed mcp-dockhand is upgraded (and periodically otherwise):
//
//   node plugins/dockhand-approvals/scripts/update-read-tools.mjs [ref]
//
// `ref` defaults to upstream `main`; pass a tag or commit to snapshot that revision. The script
// rewrites only the two arrays, then prints what changed on each side — review the diff, update
// the pinned commit in the arrays' comments if the ref moved, and run `npm run verify`. Drift in
// the snapshot fails safe in the meantime (a tool upstream reclassifies as read asks here until
// the list catches up; a tool upstream reclassifies as write to a name neither list has is gated
// by the inversion), so this is upkeep, not a race. Never run as part of `npm run verify`: it
// needs the network, and the snapshot under test must be the committed one.
import { readFileSync, writeFileSync } from "node:fs";

const ref = process.argv[2] ?? "main";
const url = `https://raw.githubusercontent.com/strausmann/mcp-dockhand/${ref}/docs/tools.md`;
const response = await fetch(url, { headers: { "user-agent": "pirome-read-tools-update" } });
if (!response.ok) throw new Error(`update-read-tools: ${url} answered ${response.status}`);
const doc = await response.text();

const classified = (mode) =>
	[
		...new Set([...doc.matchAll(new RegExp(`^\\| \`([a-z0-9_]+)\` \\| ${mode} \\|`, "gm"))].map((match) => match[1])),
	].sort();
const reads = classified("read");
const writes = classified("write");
if (reads.length === 0 || writes.length === 0)
	throw new Error("update-read-tools: no tools parsed — upstream docs/tools.md changed shape?");

const rulesUrl = new URL("../rules.ts", import.meta.url);
let text = readFileSync(rulesUrl, "utf8");

/** Replaces one exported string array in `rules.ts`; answers what changed, added first. */
function refresh(name, next) {
	const block = new RegExp(`export const ${name}: readonly string\\[\\] = \\[[\\s\\S]*?\\];`).exec(text);
	if (block === null) throw new Error(`update-read-tools: ${name} block not found in rules.ts`);
	const current = [...block[0].matchAll(/"([a-z0-9_]+)"/g)].map((match) => match[1]);
	const before = new Set(current);
	const after = new Set(next);
	const replacement = `export const ${name}: readonly string[] = [\n${next.map((each) => `\t${JSON.stringify(each)},`).join("\n")}\n];`;
	text = text.replace(block[0], replacement);
	return {
		count: [current.length, next.length],
		added: next.filter((each) => !before.has(each)),
		removed: current.filter((each) => !after.has(each)),
	};
}

const readChange = refresh("READ_TOOLS", reads);
const writeChange = refresh("WRITE_TOOLS", writes);
writeFileSync(rulesUrl, text);

console.log(`upstream ${ref}: ${reads.length} read + ${writes.length} write tools`);
console.log(
	`read list: was ${readChange.count[0]}, now ${readChange.count[1]}; newly read: ${readChange.added.join(", ") || "none"}; no longer read: ${readChange.removed.join(", ") || "none"}`,
);
console.log(
	`write list: was ${writeChange.count[0]}, now ${writeChange.count[1]}; newly write: ${writeChange.added.join(", ") || "none"}; no longer write: ${writeChange.removed.join(", ") || "none"}`,
);
console.log("next: review the diff, pin the upstream commit in rules.ts, run npm run format + npm run verify");
