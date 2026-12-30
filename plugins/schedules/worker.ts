// The job kind on a session's worker: an acting kind (nothing is held for it), its tools in its kind's code-mode
// namespace `pirome__schedules__job`: `make` a job in the session or a place with a role, `read` one, `configure`
// and enable or pause it, `run-now` it. Each opens its job for the call and checks its tick then (`getThingWith`).
// A job fires in the place it lives in — the session it is made in — so no target is asked for.
// The model finds jobs with `pi__things__workspace__things({ kind: "pirome__schedules__job" })`.
import {
	agentTool,
	arr,
	bool,
	defineFacet,
	EpochMs,
	epochOf,
	int,
	invalid,
	lit,
	obj,
	opt,
	type Static,
	str,
	union,
	Workspace,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { JobId, JobKind, JobRun, JobState, Missed, type ScheduleInput } from "./contract.ts";

/** A schedule as the tools take it: a one-shot by ISO time (converted to epoch ms for the store). */
const ToolSchedule = union([
	obj({ kind: lit("once"), at: str({ min: 1, max: 100 }) }),
	obj({ kind: lit("every"), everyMs: int({ min: 1_000, max: 31_536_000_000 }) }),
	obj({ kind: lit("cron"), expr: str({ min: 1, max: 200 }), tz: opt(str({ min: 1, max: 100 })) }),
]);

/** A tool schedule (see `ToolSchedule`). */
type ToolSchedule = Static<typeof ToolSchedule>;

/** An ISO time as stored epoch milliseconds (a bad time is refused here). */
function parseTime(value: string): EpochMs {
	const at = Date.parse(value);
	if (Number.isNaN(at)) throw invalid("args", `schedules: not a time: ${value}`);
	return epochOf(at);
}

/** An end time as the tools take it: epoch milliseconds, or an ISO time like a one-shot's. */
function expiresAtTime(value: EpochMs | string): EpochMs {
	return typeof value === "string" ? parseTime(value) : value;
}

/** A tool schedule as the kind stores it: the one-shot's ISO time parsed. */
function toStored(schedule: ToolSchedule): ScheduleInput {
	if (schedule.kind !== "once") return schedule;
	return { kind: "once", at: parseTime(schedule.at) };
}

/** Where a job's id comes from, as the tools' descriptions say it. */
const JOB_FROM = `\`job\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** How schedules and times are written, as the on-demand `api(kind)` text (`instructions`). */
const INSTRUCTIONS =
	'`schedule`: `{kind:"once", at:<ISO time>}`, `{kind:"every", everyMs:<ms>}` or ' +
	'`{kind:"cron", expr:"0 9 * * *", tz?:<IANA zone>}` (5-field cron, or 6 with seconds first). ' +
	"Translate “in 30 minutes” to a once at the ISO time 30 minutes from now, “every hour” to every 3600000. " +
	"`expiresAt` (the end time) takes epoch milliseconds or an ISO time, as a one-shot's `at` does.";

export default defineFacet((_host, self) => {
	thingTools(self, JobKind, {
		description:
			"Schedules: prompts that fire into the session the job lives in — once, every interval, or on a cron — even when nobody has the session open.",
		instructions: INSTRUCTIONS,
		tools: ({ here }) => [make(here), read(), configure(), setEnabled(), runNow(), history()],
	});
});

/** pirome__schedules__job__make: a job in the session, or in `workspace`. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes a scheduled prompt in your session, or in a place (${WORKSPACE_FROM}). ` +
			"Answers `{ job }`, the job made. The prompt must stand alone: it runs unattended, in a later turn. " +
			`${MAKER_NOTE}`,
		parameters: obj({
			workspace: opt(WorkspaceId),
			name: str({ min: 1, max: 200 }),
			prompt: str({ min: 1, max: 100_000 }),
			schedule: ToolSchedule,
			missed: opt(Missed),
			maxRuns: opt(int({ min: 1, max: 100_000 })),
			expiresAt: opt(union([EpochMs, str({ min: 1, max: 100 })])),
		}),
		structuredOutputSchema: obj({ job: JobId }),
		execute: async ({ workspace, name, schedule, expiresAt, ...input }, _api, context) =>
			answered({
				job: await chord(
					(ctx) =>
						makeAsAgents(
							here,
							workspace,
							JobKind,
							{
								name,
								input: {
									...input,
									schedule: toStored(schedule),
									...(expiresAt === undefined ? {} : { expiresAt: expiresAtTime(expiresAt) }),
								},
							},
							ctx,
						),
					context,
				),
			}),
	});
}

/** pirome__schedules__job__read: a job's prompt, schedule and run standing. */
function read() {
	return defineTool({
		name: "read",
		description: `Reads a job's prompt, schedule, next and last runs, count and standing (${JOB_FROM}).`,
		parameters: obj({ job: JobId }),
		structuredOutputSchema: JobState,
		replay: "safe",
		execute: async ({ job }, _api, context) =>
			answered(await chord(async (ctx) => (await getThingWith(JobKind, job, "read", ctx)).job.value, context)),
	});
}

/** pirome__schedules__job__configure: replaces the fields given on a job. */
function configure() {
	return defineTool({
		name: "configure",
		description:
			`Changes the fields given on a job (${JOB_FROM}); the next run is recomputed from now. ` +
			"Answers the job after. Fields left out keep theirs.",
		parameters: obj({
			job: JobId,
			prompt: opt(str({ min: 1, max: 100_000 })),
			schedule: opt(ToolSchedule),
			missed: opt(Missed),
			maxRuns: opt(int({ min: 1, max: 100_000 })),
			expiresAt: opt(union([EpochMs, str({ min: 1, max: 100 })])),
		}),
		structuredOutputSchema: JobState,
		execute: async ({ job, schedule, expiresAt, ...fields }, _api, context) =>
			answered(
				await chord(
					async (ctx) =>
						(await getThingWith(JobKind, job, "edit", ctx)).configure(
							{
								...fields,
								...(schedule === undefined ? {} : { schedule: toStored(schedule) }),
								...(expiresAt === undefined ? {} : { expiresAt: expiresAtTime(expiresAt) }),
							},
							ctx,
						),
					context,
				),
			),
	});
}

/**
 * pirome__schedules__job__set_enabled: pauses or resumes a job. Tool names here are kebab-case verbs
 * (`set-enabled`, `run-now`): the harness refuses snake_case verbs and leaves the tool uninstalled.
 */
function setEnabled() {
	return defineTool({
		name: "set-enabled",
		description:
			`Pauses (\`enabled: false\`) or resumes a job (${JOB_FROM}). Resuming recomputes the next run from now — ` +
			"runs missed while paused are not caught up. Answers the job after.",
		parameters: obj({ job: JobId, enabled: bool() }),
		structuredOutputSchema: JobState,
		execute: async ({ job, enabled }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(JobKind, job, "edit", ctx)).setEnabled({ enabled }, ctx),
					context,
				),
			),
	});
}

/** pirome__schedules__job__run_now: fires a job's prompt now. */
function runNow() {
	return defineTool({
		name: "run-now",
		description:
			`Fires a job's prompt into its session now, as a due run would, and counts it (${JOB_FROM}). ` +
			"Answers the job after.",
		parameters: obj({ job: JobId }),
		structuredOutputSchema: JobState,
		execute: async ({ job }, _api, context) =>
			answered(await chord(async (ctx) => (await getThingWith(JobKind, job, "run", ctx)).runNow({}, ctx), context)),
	});
}

/** pirome__schedules__job__history: a job's newest runs. */
function history() {
	return defineTool({
		name: "history",
		description: `Reads a job's newest delivery attempts (${JOB_FROM}); \`limit\` at most 50, default 10.`,
		parameters: obj({ job: JobId, limit: opt(int({ min: 1, max: 50 })) }),
		structuredOutputSchema: arr(JobRun),
		replay: "safe",
		execute: async ({ job, limit }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(JobKind, job, "read", ctx)).history({ limit }, ctx),
					context,
				),
			),
	});
}
