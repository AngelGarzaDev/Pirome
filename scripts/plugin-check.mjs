// Roam's plugin check, run from the repository root: with chord.plugins listing plugins/*,
// one root check validates every plugin we ship. Checking a single plugin folder fails
// ("no package.json at or above the plugin") because that form expects the folder itself
// to be a package root, as in Roam's one-plugin hello example. Root check verified
// against pi-roam 1.11.0. With no plugins yet this passes vacuously.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const pluginsDir = "plugins";
const names = existsSync(pluginsDir)
	? readdirSync(pluginsDir, { withFileTypes: true })
			.filter((d) => d.isDirectory() && existsSync(join(pluginsDir, d.name, "plugin.json")))
			.map((d) => d.name)
	: [];
if (names.length === 0) {
	console.log("pi-roam plugin check: no plugins yet (vacuous pass)");
	process.exit(0);
}
const bin = join("node_modules", ".bin", process.platform === "win32" ? "pi-roam.cmd" : "pi-roam");
const r = spawnSync(bin, ["plugin", "check", "."], { stdio: "inherit" });
process.exit(r.status ?? 1);
