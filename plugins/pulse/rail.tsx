// Pulse in the coding rail: a watcher section that notices runs finishing (finished/unseen alerts, off by
// default) and the session row look — a blocked session's whole icon pulses and its mark rings instead of
// spinning, drawn only where this plugin's rail-rows entry is the one in effect for sessions. Where the
// coding app's own entry stands instead, the SessionMark replacement below still pulses an unread mark.

import { type SessionId, sessionOf, Workspace } from "@earendil-works/pi-roam/v1";
import {
	AgentConversation,
	ROOT_MAIN,
	type SessionSummary,
	SessionWorkspace,
	messages as sessionsMessages,
} from "@earendil-works/pi-roam/v1/sessions";
import { ChatBubbleIcon, type PreHold, useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	type CodingRailRow,
	CodingRailRows,
	CodingRailSections,
	type HeldLevel,
	type LevelAnswer,
	type RailModel,
	type RailRow,
} from "@earendil-works/pi-roam/v1/web/coding";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { markOf, reasonOf, SessionMark, type SessionMarkProps, TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { preHoldSessionComposer, WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef } from "react";
import { applyFinished, finishedEvents, type Seen, type SeenRow, usePulse } from "./alerts.ts";
import { BlockedPref, FinishedPref } from "./contract.ts";
import { messages } from "./messages.ts";
import { pulsePlugin } from "./plugin.ts";
import styles from "./pulse.module.css";

/** The rail-row look for sessions, and the invisible watcher section: contributed by web.tsx. */
export function contributeRail(self: import("@earendil-works/pi-roam/v1").FacetSelf): void {
	self.contribute(CodingRailSections, [
		{ slot: "body", part: pulsePlugin.id("watcher"), order: 90, component: PulseSection },
	]);
	self.contribute(CodingRailRows, [
		{
			kind: SessionWorkspace.name,
			icon: PulseIcon,
			mark: PulseMark,
			line: PulseLine,
			prehold: preholdSession,
		} satisfies CodingRailRow,
	]);
}

/** Whether `row` is a session blocked on the person, with the blocked alerts on. */
function useBlocked(row: RailRow): boolean {
	const [blockedPref] = usePreference(BlockedPref);
	const state = usePulse();
	return blockedPref && row.kind === "workspace" && state.blocked.has(row.workspace as SessionId);
}

/** A session row's icon: the chat bubble, pulsing whole while the session is blocked on the person. */
function PulseIcon({ row }: { readonly row: RailRow }) {
	const blocked = useBlocked(row);
	return blocked ? (
		<span className={styles.pulseIcon} data-pulse-icon="">
			<ChatBubbleIcon />
		</span>
	) : (
		<ChatBubbleIcon />
	);
}

/** A session row's mark: blocked rings instead of spinning; else the coding app's own reading (comet, dot, failure). */
function PulseMark({ row }: { readonly row: RailRow }) {
	const { t: waiting } = useMessages(messages);
	const { t } = useMessages(sessionsMessages);
	const blocked = useBlocked(row);
	if (row.kind !== "workspace" || row.presence.kind !== "present") return null;
	const status = markOf(row.presence);
	if (blocked && status !== "failed") {
		return (
			<span
				aria-label={waiting("markWaiting")}
				className={styles.pulseMark}
				data-session-mark="waiting"
				role="img"
			/>
		);
	}
	if (status === "idle") return null;
	if (status === "working") {
		return (
			<span aria-label={t("markWorking")} className={styles.markSlot} data-session-mark="working" role="img">
				<WorkingMark working />
			</span>
		);
	}
	return <SessionMark reason={reasonOf(row.presence)} status={status} />;
}

/** A session row's end line: how long ago it was last active (the coding look's line, kept). */
function PulseLine({ row }: { readonly row: RailRow }) {
	if (row.kind !== "workspace" || row.presence.kind !== "present") return null;
	return <TimeAgo at={row.presence.touchedAt} data-pulse-session-time="" />;
}

/** What a press on a session row holds ahead (the coding look's prehold, kept). */
const ROW_FACTS = ["activity"] as const;
const NO_READ = [] as const;
function preholdSession(row: RailRow, preHold: PreHold): void {
	if (row.kind !== "workspace" || row.presence.kind !== "present") return;
	const main = (row.presence.summary as SessionSummary | null)?.main ?? ROOT_MAIN;
	const session = sessionOf(row.workspace);
	preHold(Workspace, { workspace: row.workspace }, ROW_FACTS);
	preHold(AgentConversation, { session, conversation: main }, NO_READ);
	preHoldSessionComposer(preHold, session, main);
}

/**
 * The `SessionMark` replacement (where the token draws, e.g. a session's header): the same reading as the
 * built-in mark, with an unread mark pulsing softly. Blocked-specific pulsing needs the row, which this token
 * never receives; the rail look above and the alerts carry that.
 */
export function PulseSessionMark({ status, reason }: SessionMarkProps) {
	const { t } = useMessages(sessionsMessages);
	switch (status) {
		case "idle":
			return <span aria-hidden className={styles.markSlot} data-session-mark={status} />;
		case "unread":
			return (
				<span aria-label={t("markUnread")} className={styles.markSlot} data-session-mark={status} role="img">
					<span className={styles.unreadPulse} />
				</span>
			);
		case "working":
			return (
				<span aria-label={t("markWorking")} className={styles.markSlot} data-session-mark={status} role="img">
					<span className={styles.workingDots}>
						<span className={styles.unreadPulse} />
						<span className={styles.unreadPulse} />
						<span className={styles.unreadPulse} />
					</span>
				</span>
			);
		case "failed":
			return (
				<span
					aria-label={reason === undefined ? t("markFailed") : t("markFailedWhy", reason)}
					className={styles.markSlot}
					data-session-mark={status}
					role="img"
				>
					<span className={styles.failedDot} />
				</span>
			);
	}
}

/** The invisible watcher section: walks the rail's open levels diffing session rows for runs that finished unseen. */
export function PulseSection({
	root,
	model,
}: {
	readonly root: import("@earendil-works/pi-roam/v1").WorkspaceId;
	readonly model: RailModel;
}) {
	const answer = model.source.useLevel(root, model.rootPath);
	return <LevelWatch answer={answer} model={model} />;
}

/** One level's rows diffed, its places watched below (each a null-rendering watcher of its own level). */
function LevelWatch({ answer, model }: { readonly answer: LevelAnswer<HeldLevel>; readonly model: RailModel }) {
	const [finishedPref] = usePreference(FinishedPref);
	const seen = useRef<Map<SessionId, Seen>>(new Map());
	const ready = answer.kind === "ready" ? answer.value : undefined;
	const rows = ready === undefined ? undefined : model.level(ready);
	useEffect(() => {
		if (rows === undefined) return;
		const seenRows: SeenRow[] = [];
		for (const row of [...rows.sessions, ...rows.places]) {
			if (row.kind !== "workspace" || row.presence.kind !== "present") continue;
			const summary = row.presence.summary as SessionSummary | null;
			if (summary === null) continue;
			seenRows.push({
				session: row.workspace as SessionId,
				place: row.name,
				status: markOf(row.presence),
				answeredAt: summary.answeredAt,
			});
		}
		const diff = finishedEvents(seen.current, seenRows, Date.now());
		seen.current = diff.next;
		if (finishedPref) applyFinished(diff.events);
	}, [rows, finishedPref]);
	if (rows === undefined) return null;
	return (
		<>
			{[...rows.sessions, ...rows.places]
				.filter((row) => row.kind === "workspace" && row.presence.kind === "present")
				.map((row) => (
					<PlaceWatch key={row.workspace} model={model} row={row} />
				))}
		</>
	);
}

/** One place row's open level, watched likewise (its own component, so its hook is its own). */
function PlaceWatch({ row, model }: { readonly row: RailRow; readonly model: RailModel }) {
	const answer = model.source.useRowLevel(row.workspace, row.path);
	return <LevelWatch answer={answer} model={model} />;
}
