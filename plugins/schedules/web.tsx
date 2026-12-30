// The job on the page: its one view — the prompt, when it fires, where its runs stand — with Run now and
// Enable/Disable for those who may, and its texts. Its icon is a clock-ish shell glyph's token (AddIcon is the
// scaffold's; a job is a thing people make here).
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	CalendarMonthIcon,
	ErrorLine,
	type ThingViewProps,
	thingPage,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { JobKind, type JobState, JobView, type ScheduleSpec } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	thingPage(self, JobKind, {
		title: messages.message("kindTitle"),
		icon: CalendarMonthIcon,
		views: [{ id: JobView, title: messages.message("view"), area: "main", component: JobScreen, read: ["job"] }],
	});
	self.contribute(Translations, messages.translations);
});

/** A duration as people read it: `30s`, `5m`, `2h`, `1.5d` to a bound of parts. */
function durationText(ms: number): string {
	const second = 1_000;
	const minute = 60 * second;
	const hour = 60 * minute;
	const day = 24 * hour;
	if (ms < minute) return `${Math.round(ms / second)}s`;
	if (ms < hour) return `${Math.round(ms / minute)}m`;
	if (ms < day) return `${Math.round((ms / hour) * 10) / 10}h`;
	return `${Math.round((ms / day) * 10) / 10}d`;
}

/** When a schedule fires, as its parts: the words are the view's, the values here. */
function scheduleParts(
	schedule: ScheduleSpec,
): { kind: "once"; at: string } | { kind: "every"; text: string } | { kind: "cron"; expr: string; tz: string } {
	switch (schedule.kind) {
		case "once":
			return { kind: "once", at: new Date(schedule.at).toLocaleString() };
		case "every":
			return { kind: "every", text: durationText(schedule.everyMs) };
		case "cron":
			return { kind: "cron", expr: schedule.expr, tz: schedule.tz };
	}
}

/** A job: its prompt and schedule, its standing, and — for those who may — Run now and Enable/Disable. */
function JobScreen({ held }: ThingViewProps<typeof JobKind, ["job"]>) {
	const job: JobState = held.data.job;
	const edit = held.can.edit;
	const run = held.can.run;
	const action = useAction(held);
	const { t } = useMessages(messages);
	const statusText =
		job.status === "scheduled"
			? t("statusScheduled")
			: job.status === "done"
				? t("statusDone")
				: job.status === "maxed"
					? t("statusMaxed")
					: job.status === "expired"
						? t("statusExpired")
						: t("statusError");
	return (
		<Stack gap="small">
			<Text>{job.prompt}</Text>
			<Text>
				{(() => {
					const parts = scheduleParts(job.schedule);
					return parts.kind === "once"
						? t("onceAt", parts.at)
						: parts.kind === "every"
							? t("everyMs", parts.text)
							: t("cron", parts.expr, parts.tz);
				})()}
			</Text>
			<Text>
				{job.enabled && job.nextRunAt !== undefined
					? t("nextRun", new Date(job.nextRunAt).toLocaleString())
					: t("noNextRun")}
			</Text>
			{job.lastRunAt !== undefined ? <Text>{t("lastRun", new Date(job.lastRunAt).toLocaleString())}</Text> : null}
			<Text>{`${t("runsOf", job.runCount)} · ${statusText}`}</Text>
			{job.lastError !== "" ? <Text>{job.lastError}</Text> : null}
			{run !== undefined ? (
				<Button data-job-run-now pending={action.pending} onClick={() => action.run((ctx) => run.runNow({}, ctx))}>
					{t("runNow")}
				</Button>
			) : null}
			{edit !== undefined ? (
				<Button
					data-job-toggle
					pending={action.pending}
					onClick={() => action.run((ctx) => edit.setEnabled({ enabled: !job.enabled }, ctx))}
				>
					{job.enabled ? t("disable") : t("enable")}
				</Button>
			) : null}
			<ErrorLine text={action.error} />
		</Stack>
	);
}
