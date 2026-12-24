import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const pluginsDir = "plugins";
const bin = join(process.cwd(), "node_modules", ".bin", "pi-roam");
let dirs = [];
try {
	dirs = readdirSync(pluginsDir, { withFileTypes: true })
		.filter((d) => d.isDirectory())
		.map((d) => d.name)
		.sort();
} catch {
	dirs = [];
}
const targets = dirs.filter((name) => existsSync(join(pluginsDir, name, "plugin.json")));
if (targets.length === 0) {
	console.log("pi-roam plugin check: no plugins yet, nothing to check");
	process.exit(0);
}
let failed = false;
for (const name of targets) {
	const dir = join(pluginsDir, name);
	console.log(`pi-roam plugin check ${dir}`);
	const r = spawnSync(bin, ["plugin", "check", dir], { stdio: "inherit" });
	if (r.status !== 0) failed = true;
}
process.exit(failed ? 1 : 0);
