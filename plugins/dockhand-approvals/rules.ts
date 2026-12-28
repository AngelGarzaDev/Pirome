// Dockhand rules: which Dockhand MCP calls an agent runs at once, which wait for a person, and which it may
// not run. Pure, no Pi Roam import: the worker's gate decides with it, the page checks a text with it, the tests
// call it.
//
// A rules text is one rule per line:
//
//   allow|ask|deny <tool-pattern> [environment=<env-pattern>]
//   otherwise allow|ask|deny
//
// Blank lines and `#` comments are ignored. A second `otherwise` line is a problem line, as is any line that
// doesn't parse: the server refuses a text with problem lines, so a typo can't silently keep or drop a rule.
// A tool pattern matches the bare Dockhand tool name (`restart_container`); `*` matches any text, so
// `*_container` matches every container tool. An `environment=` narrowing (its alias is `env=`) matches the
// call's environment (its `environmentId` argument, as a string) only when both tool and environment patterns
// match; a call with no environment never matches a narrowed rule. `otherwise` is the verdict for a gated
// tool no pattern matches (`ask` without the line).
//
// Which calls the gate is on at all is separate from the verdict, and fails safe: a tool is gated unless it is
// a known read-only tool (`READ_TOOLS`, the read classification mcp-dockhand itself publishes), or unless a
// rule names it — a rule naming a read tool gates that read. Everything else is gated, including tools this
// plugin has never heard of: unclassified counts as write, the same rule mcp-dockhand's own read-only mode
// follows. Registering a new write tool server-side therefore gates it here with no rules edit and no code
// change, and a typo'd `ask` line for a write tool no longer ungates it (the default gate still holds; the
// typo only loses the explicit line). The strictest verdict wins across rules texts (deny over ask over
// allow). Within a text, an environment-narrowed rule beats an unnarrowed one (it is the more specific
// intent, and the way to make an exception: `allow restart_container environment=3` alongside the broad
// `ask restart_container` auto-allows env 3 and still asks elsewhere — a narrowed rule can likewise soften a
// broad `deny` for its environment only), and within each of those tiers deny wins over ask over allow.
//
// Rules are a convenience, not a sandbox: an `allow` is a standing yes for every matching call, in every
// session below the rules thing's place. Allow narrowly.

/** A rule's verdict; also what an unmatched gated tool gets (`otherwise`). */
export type Verdict = "allow" | "ask" | "deny";

/** One parsed rule: its verdict, its pattern as written, and their matchers. */
export type Rule = {
	readonly verdict: Verdict;
	readonly pattern: string;
	/** Whether `name` matches the tool pattern, whole-name. */
	readonly matches: (name: string) => boolean;
	/** The `environment=` narrowing's matcher, when the rule carries one. */
	readonly environment?: (name: string) => boolean;
};

/** A parsed rules text: its rules in order, the verdict for an unmatched gated tool, and the lines it couldn't read. */
export type Rules = {
	readonly rules: readonly Rule[];
	readonly otherwise: Verdict;
	readonly problems: readonly { readonly line: number; readonly text: string }[];
};

/** What `decide` answers: the verdict, and the rule that gave it (none: `otherwise`). */
export type Decision = { readonly verdict: Verdict; readonly because: string };

/** The Dockhand tools mcp-dockhand classifies as read-only (its published tool list: a GET with no side
 * effect, a local diagnostic, or one of the validate-only POSTs), snapshotted from
 * strausmann/mcp-dockhand@a205d30844d6a7abebae82d75f23aa0cef111106 (`docs/tools.md`); refresh with
 * `node plugins/dockhand-approvals/scripts/update-read-tools.mjs` when the deployed server is upgraded —
 * drift fails safe (below), so this is upkeep, not a race. Every other
 * Dockhand tool — each write tool, and any tool this list predates — is gated by default. A name upstream
 * later adds as read-only asks here until this list catches up: friction, never exposure. */
export const READ_TOOLS: readonly string[] = [
	"check_stack_env_collisions",
	"check_stack_path_change",
	"detect_docker_socket",
	"download_container_file",
	"export_audit_log",
	"export_environment_report",
	"export_image",
	"export_image_scan",
	"export_vulnerabilities",
	"get_activity_events",
	"get_activity_feed",
	"get_activity_stats",
	"get_audit_events",
	"get_audit_log",
	"get_audit_log_entries",
	"get_audit_log_usernames",
	"get_audit_users",
	"get_auth_providers",
	"get_auth_session",
	"get_auth_settings",
	"get_auto_update_settings",
	"get_backup_config",
	"get_backup_destination",
	"get_backup_instance_id",
	"get_changelog",
	"get_config_set",
	"get_container",
	"get_container_activity",
	"get_container_auto_update",
	"get_container_compose",
	"get_container_icon",
	"get_container_icon_overrides",
	"get_container_logs",
	"get_container_sizes",
	"get_container_start_stop_schedule",
	"get_container_stats",
	"get_container_tags",
	"get_container_update_check",
	"get_containers_stats",
	"get_dashboard_preferences",
	"get_dashboard_stats",
	"get_default_secret_provider",
	"get_dependencies",
	"get_environment",
	"get_environment_build_cache_prune",
	"get_environment_image_prune",
	"get_environment_notification",
	"get_environment_order",
	"get_environment_remote_stacks_dir",
	"get_environment_report_schedule",
	"get_environment_timezone",
	"get_environment_update_check",
	"get_exposure_status",
	"get_favorite_groups",
	"get_favorites",
	"get_general_settings",
	"get_git_credential",
	"get_git_repository",
	"get_git_stack",
	"get_git_stack_env_files",
	"get_grid_preferences",
	"get_host_info",
	"get_image_history",
	"get_job",
	"get_language_preference",
	"get_ldap_provider",
	"get_legal_license",
	"get_license",
	"get_merged_logs",
	"get_minimum_release_age",
	"get_navigation_settings",
	"get_network",
	"get_notification",
	"get_oidc_provider",
	"get_openapi_spec",
	"get_pending_updates",
	"get_pinned_digest_report",
	"get_privacy_policy",
	"get_profile",
	"get_profile_preferences",
	"get_prometheus_metrics",
	"get_registry",
	"get_role",
	"get_runtime_stats",
	"get_schedule_execution",
	"get_schedule_executions",
	"get_schedule_settings",
	"get_secret_provider",
	"get_semver_settings",
	"get_server_info",
	"get_sidebar_preferences",
	"get_stack_base_path",
	"get_stack_compose",
	"get_stack_default_path",
	"get_stack_delete_preview",
	"get_stack_deploy",
	"get_stack_deploy_log",
	"get_stack_env",
	"get_stack_env_raw",
	"get_stack_icon",
	"get_stack_path_hints",
	"get_stack_sources",
	"get_stack_stats",
	"get_stack_tags",
	"get_system_disk",
	"get_system_file_content",
	"get_system_info",
	"get_tag_order",
	"get_test_notification_payload",
	"get_theme_settings",
	"get_tool_manifest",
	"get_user",
	"get_user_roles",
	"get_volume",
	"get_vulnerability_count",
	"health_check",
	"health_check_database",
	"inspect_container",
	"inspect_network",
	"inspect_volume",
	"list_auth_tokens",
	"list_backup_configs",
	"list_backup_destinations",
	"list_config_sets",
	"list_container_tags",
	"list_containers",
	"list_environment_notifications",
	"list_environments",
	"list_git_credentials",
	"list_git_repositories",
	"list_git_stacks",
	"list_hawser_tokens",
	"list_image_scans",
	"list_images",
	"list_labels",
	"list_ldap_providers",
	"list_networks",
	"list_notifications",
	"list_oidc_providers",
	"list_registries",
	"list_roles",
	"list_schedules",
	"list_secret_providers",
	"list_stack_deploys",
	"list_stack_tags",
	"list_stacks",
	"list_system_files",
	"list_tags",
	"list_template_sources",
	"list_users",
	"list_volumes",
	"list_vulnerabilities",
	"preview_backup_stack_path",
	"self_check",
	"validate_stack_env",
	"validate_stack_path",
];

/** The rules a new rules thing starts with: every gated tool asked about, nothing auto-approved. Gated means
 * every tool that isn't a known read (above), so no per-tool lines are needed: registering a write tool
 * server-side gates it under this text as it stands. */
export const DEFAULT_RULES = `# One rule per line: allow, ask or deny a Dockhand tool, optionally
# narrowed with environment=<environmentId> (for example environment=3).
# Every Dockhand tool is gated except the known read-only tools, unless a rule names a read
# tool too. Within one text an environment-narrowed rule beats an unnarrowed one for its
# environment (deny, then ask, then allow in each tier); across rules things the strictest
# verdict wins.
# Example, once environments are known: allow restarts on one host, ask on the rest.
# allow restart_container environment=3
otherwise ask
`;

const VERDICTS: readonly Verdict[] = ["allow", "ask", "deny"];

/** Parses a rules text; a line it can't read (a second `otherwise` included) is listed in `problems`. */
export function parseRules(text: string): Rules {
	const rules: Rule[] = [];
	const problems: { line: number; text: string }[] = [];
	let otherwise: Verdict = "ask";
	let seenOtherwise = false;
	text.split("\n").forEach((raw, index) => {
		const line = raw.trim();
		if (line === "" || line.startsWith("#")) return;
		const [word = "", ...rest] = line.split(/\s+/);
		const verdict = VERDICTS.find((each) => each === rest[0]);
		if (word === "otherwise" && rest.length === 1 && verdict !== undefined && !seenOtherwise) {
			otherwise = verdict;
			seenOtherwise = true;
		} else if (isVerdict(word) && rest.length >= 1 && rest.length <= 2) {
			const [pattern = "", narrowing] = rest;
			const environment = narrowing?.startsWith("environment=")
				? narrowing.slice("environment=".length)
				: narrowing?.startsWith("env=")
					? narrowing.slice("env=".length)
					: undefined;
			if (pattern !== "" && (narrowing === undefined || (environment !== undefined && environment !== "")))
				rules.push({
					verdict: word,
					pattern,
					matches: matcher(pattern),
					...(environment === undefined ? {} : { environment: matcher(environment) }),
				});
			else problems.push({ line: index + 1, text: raw });
		} else problems.push({ line: index + 1, text: raw });
	});
	return { rules, otherwise, problems };
}

/** The bare Dockhand tool of an installed MCP tool name (`mcp__Dockhand__restart_container` →
 * `restart_container`), or `undefined` for any other tool. The server segment is any alias starting with
 * `dockhand` (case-insensitively): the plain name, a `_hash` suffix on a second server of the same alias
 * (`Dockhand_3fa9c1`), or a numbered sibling (`Dockhand2`, `Dockhand-2`) — accepting the whole prefix family
 * errs toward gating a look-alike server rather than missing the real one's second instance. A `-` in the
 * tool segment is read as `_`, the spelling codemode scripts (and rules) use for a hyphenated tool name. */
export function dockhandTool(name: string): string | undefined {
	const parts = name.split("__");
	if (parts[0] !== "mcp" || parts.length < 3) return undefined;
	const server = parts[1] ?? "";
	if (!/^dockhand[a-z0-9_-]*$/i.test(server)) return undefined;
	const tool = parts.slice(2).join("__").replace(/-/g, "_");
	return tool === "" ? undefined : tool;
}

/** Whether the gate is on `tool` under any of `rules` (one parsed text per rules thing held): every tool
 * that isn't a known read passes the gate's scope, and a known read is gated when a rule names it. A tool
 * this plugin has never heard of is gated: unclassified counts as write. */
export function isGated(rules: readonly Rules[], tool: string): boolean {
	if (!READ_TOOLS.includes(tool)) return true;
	return rules.some((each) => each.rules.some((rule) => rule.matches(tool)));
}

/** The verdict for `tool` (on `environment`, when the call carries one) under every one of `rules` (a parsed text
 * per rules thing held): the strictest. Only meaningful for a gated tool (`isGated`); the gate asks first. */
export function decide(rules: readonly Rules[], tool: string, environment?: string): Decision {
	const [first, ...rest] = rules.map((each) => decideOne(each, tool, environment));
	if (first === undefined) return { verdict: "ask", because: "no rules" };
	return rest.reduce((strictest, each) => (rank(each.verdict) > rank(strictest.verdict) ? each : strictest), first);
}

function isVerdict(word: string): word is Verdict {
	return VERDICTS.some((each) => each === word);
}

function rank(verdict: Verdict): number {
	return VERDICTS.indexOf(verdict);
}

/** One rules text's verdict for `tool`: the environment-narrowed matches first, then the unnarrowed ones (deny
 * over ask over allow within each tier — a narrowed rule is the more specific intent), then `otherwise`. */
function decideOne(rules: Rules, tool: string, environment: string | undefined): Decision {
	for (const narrowed of [true, false]) {
		for (const verdict of ["deny", "ask", "allow"] as const) {
			const rule = rules.rules.find(
				(each) =>
					each.verdict === verdict &&
					each.matches(tool) &&
					(narrowed
						? each.environment !== undefined && environment !== undefined && each.environment(environment)
						: each.environment === undefined),
			);
			if (rule !== undefined)
				return {
					verdict,
					because:
						rule.environment === undefined
							? `${verdict} ${rule.pattern}`
							: `${verdict} ${rule.pattern} (environment)`,
				};
		}
	}
	return { verdict: rules.otherwise, because: `otherwise ${rules.otherwise}` };
}

/** A pattern's matcher over a whole name: `*` matches any text (including none), everything else is literal.
 * The classic greedy scan with one-star backtracking — linear in the name for the patterns rules carry, so
 * no pattern a text can hold makes a call check hang the way a compiled `.*.*…` regex could. */
function matcher(pattern: string): (name: string) => boolean {
	return (name) => wildcard(pattern, name);
}

function wildcard(pattern: string, name: string): boolean {
	let p = 0;
	let t = 0;
	let star = -1;
	let retry = 0;
	while (t < name.length) {
		if (p < pattern.length && pattern[p] === name[t]) {
			p += 1;
			t += 1;
		} else if (p < pattern.length && pattern[p] === "*") {
			star = p;
			p += 1;
			retry = t;
		} else if (star >= 0) {
			p = star + 1;
			retry += 1;
			t = retry;
		} else return false;
	}
	while (p < pattern.length && pattern[p] === "*") p += 1;
	return p === pattern.length;
}
