// Pulse in the coding rail: an invisible watcher section that notices runs finishing (finished/unseen
// alerts, off by default), and the SessionMark replacement. The blocked pulse on a rail row's icon is drawn
// by web.tsx's annotation: the coding app's own rail-rows entry is the one in effect for sessions (the
// registry keeps the first contribution per kind, and the mark token never receives the row), so no
// sanctioned hook can pulse the icon itself — annotating the row element is the contained fallback.

import { Tooltip } from "@earendil-works/elanor-react";
import type { FacetSelf, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	type SessionSummary,
	SessionWorkspace,
	messages as sessionsMessages,
} from "@earendil-works/pi-roam/v1/sessions";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	CodingRailSections,
	type HeldLevel,
	type LevelAnswer,
	type RailModel,
	type RailRow,
} from "@earendil-works/pi-roam/v1/web/coding";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { markOf, type SessionMarkProps } from "@earendil-works/pi-roam/v1/web/sessions";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useState } from "react";
import { applyFinished, finishedEvents, type Seen, type SeenRow } from "./alerts.ts";
import { FinishedPref } from "./own.ts";
import { pulsePlugin } from "./plugin.ts";
import styles from "./pulse.module.css";

/** The invisible watcher section: contributed by web.tsx. */
export function contributeRail(self: FacetSelf): void {
	self.contribute(CodingRailSections, [
		{ slot: "body", part: pulsePlugin.id("watcher"), order: 90, component: PulseSection },
	]);
}

/** How long a pointer rests on a failed mark before its reason shows (the built-in mark's own beat). */
const HINT_DELAY_MS = 300;

/**
 * The `SessionMark` replacement: the built-in marks' reading — empty, the transcript's comet while working
 * (the coding composition's own working look, mirrored so the token reads alike wherever it stands),
 * failure with its reason's tooltip — with an unread mark pulsing softly. Where the coding rail draws its
 * own look, blocked sessions pulse by web.tsx's annotation instead; this token receives no row, so it
 * cannot know a session is blocked.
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
					<WorkingMark working />
				</span>
			);
		case "failed": {
			const mark = (
				<span
					aria-label={reason === undefined ? t("markFailed") : t("markFailedWhy", reason)}
					className={styles.markSlot}
					data-session-mark={status}
					role="img"
				>
					<span className={styles.failedDot} />
				</span>
			);
			return reason === undefined ? (
				mark
			) : (
				<Tooltip.Root>
					<Tooltip.Trigger delay={HINT_DELAY_MS} render={mark} />
					<Tooltip.Portal>
						<Tooltip.Positioner side="top">
							<Tooltip.Popup data-session-mark-reason>{reason}</Tooltip.Popup>
						</Tooltip.Positioner>
					</Tooltip.Portal>
				</Tooltip.Root>
			);
		}
	}
}

/**
 * The invisible watcher section: walks the rail's open levels diffing session rows for runs that finished
 * unseen — the coding rail's own discipline (`Below`/`OpenLevel` in its rail-sections): a level is watched
 * only while it stands open, inert places always, a session's own things never (they hold no sessions).
 */
export function PulseSection({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const answer = model.source.useLevel(root, model.rootPath);
	return <LevelWatch answer={answer} model={model} />;
}

/** One level's rows diffed, its open places watched below (each a null-rendering watcher of its own level). */
function LevelWatch({ answer, model }: { readonly answer: LevelAnswer<HeldLevel>; readonly model: RailModel }) {
	const [finishedPref] = usePreference(FinishedPref);
	const seen = useRef<Map<WorkspaceId, Seen>>(new Map());
	const ready = answer.kind === "ready" ? answer.value : undefined;
	const rows = ready === undefined ? undefined : model.level(ready);
	useEffect(() => {
		if (rows === undefined) return;
		const seenRows: SeenRow[] = [];
		for (const row of [...rows.sessions, ...rows.places]) {
			if (row.kind !== "workspace" || row.presence.kind !== "present") continue;
			// Cast: the things layer checks a session's summary against its kind's in use, `SessionSummary`
			// (the coding rail's own reading, `preholdSession`).
			const summary = row.presence.summary as SessionSummary | null;
			if (summary === null) continue;
			seenRows.push({
				session: row.workspace,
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
				.filter(
					(row): row is RailRow & { readonly kind: "workspace" } =>
						row.kind === "workspace" && row.presence.kind === "present",
				)
				.map((row) => (
					<PlaceWatch key={row.workspace} model={model} row={row} />
				))}
		</>
	);
}

/**
 * What shows below a place row: its level, watched while open — nothing while folded, and nothing below a
 * session (a session's children are its things, which hold no sessions to diff). Mirrors coding's `Below`.
 */
function PlaceWatch({
	row,
	model,
}: {
	readonly row: RailRow & { readonly kind: "workspace" };
	readonly model: RailModel;
}) {
	const opening = model.state.useOpening(row.workspace);
	if (row.presence.kind === "inert") return <OwnWatch model={model} row={row} />;
	if (row.workspaceKind === SessionWorkspace.name || !model.folds(row) || opening === "folded") return null;
	return <OpenWatch model={model} opening={opening} row={row} />;
}

/** An inert place's level: no row holds it, so its children are read with `useLevel` (coding's `OwnLevel`). */
function OwnWatch({
	row,
	model,
}: {
	readonly row: RailRow & { readonly kind: "workspace" };
	readonly model: RailModel;
}) {
	return <LevelWatch answer={model.source.useLevel(row.workspace, row.path)} model={model} />;
}

/**
 * An open present place's level, watched with the reader that opened it (pinned at mount, as coding's
 * `OpenLevel`): a level the address's path opened reads its children at once; one the person opened watches.
 */
function OpenWatch({
	opening,
	row,
	model,
}: {
	readonly opening: "path" | "person";
	readonly row: RailRow & { readonly kind: "workspace" };
	readonly model: RailModel;
}) {
	const [openedBy] = useState(opening);
	return openedBy === "path" ? <PathWatch model={model} row={row} /> : <RowWatch model={model} row={row} />;
}

/** An open present place the person opened: its children watched while it is open (coding's `RowLevel`). */
function RowWatch({
	row,
	model,
}: {
	readonly row: RailRow & { readonly kind: "workspace" };
	readonly model: RailModel;
}) {
	return <LevelWatch answer={model.source.useRowLevel(row.workspace, row.path)} model={model} />;
}

/** An open present place the address's path opened: its children read, so its first answer carries them (coding's `PathLevel`). */
function PathWatch({
	row,
	model,
}: {
	readonly row: RailRow & { readonly kind: "workspace" };
	readonly model: RailModel;
}) {
	return <LevelWatch answer={model.source.usePathLevel(row.workspace, row.path)} model={model} />;
}
