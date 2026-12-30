// Pulse's shared alert state (page code): which sessions are blocked on the person (a request of theirs is
// actionable in that session's workspace), and the alert events waiting to be toasted or notified. One watcher
// writes it (web.tsx, from the person's RequestInbox; rail.tsx, from rail rows), the rail pulse and the toast
// host read it. Pure diffing lives here so it is testable without a page.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Route } from "@earendil-works/pi-roam/v1/web/kit";
import { useSyncExternalStore } from "react";

/** What raised an alert: a request now waits on the person there ("blocked"), or a run there finished unseen ("finished"). */
export type AlertKind = "blocked" | "finished";

/** One alert, as toasted and notified. */
export type PulseEvent = {
	/** Its key: the request's id for a blocked alert, `<session>:<answeredAt>` for a finished one. */
	readonly id: string;
	readonly kind: AlertKind;
	/** The workspace the alert is about (a session's, where the route or inbox row names one). */
	readonly session: WorkspaceId;
	/** The session's name, as the inbox row or rail row gives it. */
	readonly place: string;
	/** Why it waits (a blocked alert's request words), where given. */
	readonly detail?: string;
	readonly at: number;
};

/** An actionable inbox row, as the watcher reads it (see `RequestInbox`'s page). */
export type BlockedRow = {
	readonly request: string;
	readonly workspace: WorkspaceId;
	readonly place: string;
	readonly why: string;
};

/** What the rail shows of a session row, for the finished diff. */
export type SeenRow = {
	readonly session: WorkspaceId;
	readonly place: string;
	/** The row's status in `markOf`'s words ("working" while a run is under way). */
	readonly status: string;
	/** The newest final answer's time (0: none). */
	readonly answeredAt: number;
};

type State = {
	readonly blocked: ReadonlySet<WorkspaceId>;
	readonly events: readonly PulseEvent[];
	/** Whether the inbox has been read once (its first read seeds silently: alerts are for arrivals, not history). */
	seeded: boolean;
	/** Request ids currently actionable (their events may still be live; older ones are forgotten). */
	seen: ReadonlySet<string>;
};

let state: State = { blocked: new Set(), events: [], seeded: false, seen: new Set() };
const listeners = new Set<() => void>();

function emit(): void {
	for (const listener of listeners) listener();
}

/** Subscribes to alert state changes (for `useSyncExternalStore`). */
export function subscribePulse(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** The alert state now (stable between changes). */
export function pulseState(): State {
	return state;
}

/**
 * Applies the person's actionable inbox rows: blocked becomes their workspaces, and each request id never seen
 * (after the first, seeding read) becomes a blocked alert. Answered requests leave both silently.
 */
export function applyBlocked(rows: readonly BlockedRow[], now: number): readonly PulseEvent[] {
	const blocked = new Set(rows.map((row) => row.workspace));
	const fresh: PulseEvent[] = [];
	if (state.seeded) {
		for (const row of rows) {
			if (!state.seen.has(row.request)) {
				fresh.push({
					id: row.request,
					kind: "blocked",
					session: row.workspace,
					place: row.place,
					...(row.why === "" ? {} : { detail: row.why }),
					at: now,
				});
			}
		}
	}
	state = {
		blocked,
		events:
			fresh.length > 0 ? [...state.events.filter((e) => !fresh.some((f) => f.id === e.id)), ...fresh] : state.events,
		seeded: true,
		seen: new Set(rows.map((row) => row.request)),
	};
	emit();
	return fresh;
}

/** What the finished diff remembers of a session: its last status and newest answer. */
export type Seen = { readonly status: string; readonly answeredAt: number };

/**
 * Diffs rail rows against what was seen of each session: a session whose run was working and now stands
 * finished (idle or unread, not working, not failed) with a newer answer alerts once. Pure: the caller keeps
 * the returned map. A session seen first at rest alerts never; its return to working re-arms it. The next
 * map holds only the sessions in `rows`: one absent from the level is forgotten, so a finish that happened
 * while it was out of the open levels never alerts when it returns.
 */
export function finishedEvents(
	seen: ReadonlyMap<WorkspaceId, Seen>,
	rows: readonly SeenRow[],
	now: number,
): { readonly next: Map<WorkspaceId, Seen>; readonly events: readonly PulseEvent[] } {
	const next = new Map<WorkspaceId, Seen>();
	const events: PulseEvent[] = [];
	for (const row of rows) {
		const before = seen.get(row.session);
		next.set(row.session, { status: row.status, answeredAt: row.answeredAt });
		if (
			before?.status === "working" &&
			row.status !== "working" &&
			row.status !== "failed" &&
			row.answeredAt > before.answeredAt
		) {
			events.push({
				id: `${row.session}:${row.answeredAt}`,
				kind: "finished",
				session: row.session,
				place: row.place,
				at: now,
			});
		}
	}
	return { next, events };
}

/** Adds finished alerts (the rail watcher's), newest last, dupes by id dropped. */
export function applyFinished(events: readonly PulseEvent[]): void {
	if (events.length === 0) return;
	const known = new Set(state.events.map((event) => event.id));
	const fresh = events.filter((event) => !known.has(event.id));
	if (fresh.length === 0) return;
	state = { ...state, events: [...state.events, ...fresh] };
	emit();
}

/**
 * The session the person is focused on now, where the route shows one's chat: a workspace target (an
 * arrival `at` names one too) outside its Settings face. Home, a thing/person/group target and Settings
 * focus no chat, so they return `undefined`. Pure: the caller passes the page's route (`useRoute`), so
 * navigating to (or away from) a session is what changes the answer — never a stale address read.
 */
export function focusedSession(route: Route): WorkspaceId | undefined {
	if (route.kind !== "target" && route.kind !== "at") return undefined;
	if (route.target.kind !== "workspace" || route.face.kind === "settings") return undefined;
	return route.target.workspace;
}

/** The alert state, live, for components (the hold writes it; the rail and toasts read it). */
export function usePulse(): State {
	return useSyncExternalStore(subscribePulse, pulseState, pulseState);
}

/** Takes one alert away (its toast closed, shrunk or opened). */
export function dismissPulse(id: string): void {
	if (!state.events.some((event) => event.id === id)) return;
	state = { ...state, events: state.events.filter((event) => event.id !== id) };
	emit();
}

/**
 * Whether any enabled consumer can still show an alert of `kind`: its kind's own preference must be on (a
 * browser notification is an alert of that kind too — turning "blocked" off silences its notifications as
 * well as its toasts), and a showing consumer (toasts or browser notifications) must be on.
 */
export function alertShowable(
	kind: AlertKind,
	prefs: {
		readonly blocked: boolean;
		readonly finished: boolean;
		readonly toasts: boolean;
		readonly browser: boolean;
	},
): boolean {
	const kindOn = kind === "blocked" ? prefs.blocked : prefs.finished;
	return kindOn && (prefs.toasts || prefs.browser);
}

/** The events still showable under `prefs` (pure): an alert no enabled consumer can show is dropped, so retained state cannot grow while its consumers are off. */
export function retainedEvents(
	events: readonly PulseEvent[],
	prefs: {
		readonly blocked: boolean;
		readonly finished: boolean;
		readonly toasts: boolean;
		readonly browser: boolean;
	},
): readonly PulseEvent[] {
	return events.filter((event) => alertShowable(event.kind, prefs));
}

/** Drops the alerts no enabled consumer can still show (the page hold calls this after its notification pass). */
export function prunePulse(prefs: {
	readonly blocked: boolean;
	readonly finished: boolean;
	readonly toasts: boolean;
	readonly browser: boolean;
}): void {
	const events = retainedEvents(state.events, prefs);
	if (events.length === state.events.length) return;
	state = { ...state, events };
	emit();
}
