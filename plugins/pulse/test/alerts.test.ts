// Pulse's alert diffing: the inbox seed stays silent, arrivals alert once, answers clear silently, and a
// working session that finishes unseen alerts exactly when its answer lands. Retained alerts prune when no
// enabled consumer can show them, and a session absent from its level is forgotten by the finished diff.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	applyBlocked,
	dismissPulse,
	finishedEvents,
	focusedSession,
	prunePulse,
	pulseState,
	retainedEvents,
	type SeenRow,
} from "../alerts.ts";
import { browserNotificationsActive, legacyCopy } from "../own.ts";

const s1 = ids.workspace("s1");
const s2 = ids.workspace("s2");
const row = (request: string, workspace: WorkspaceId, place: string, why = "Which deploy?") => ({
	request,
	workspace,
	place,
	why,
});

it("seeds silently, alerts on arrivals once, and clears on answer", () => {
	// First read: history, no alerts — but blocked is set.
	assert.equal(applyBlocked([row("r1", s1, "Alpha")], 100).length, 0);
	assert.deepEqual([...pulseState().blocked], [s1]);
	// The same request again: nothing new.
	assert.equal(applyBlocked([row("r1", s1, "Alpha")], 200).length, 0);
	// A new request in another session alerts once, with its why.
	const fresh = applyBlocked([row("r1", s1, "Alpha"), row("r2", s2, "Beta", "Approve the push?")], 300);
	assert.equal(fresh.length, 1);
	assert.equal(fresh[0]!.kind, "blocked");
	assert.equal(fresh[0]!.session, s2);
	assert.equal(fresh[0]!.detail, "Approve the push?");
	assert.equal(pulseState().events.length, 1);
	// Answered: blocked shrinks, no new alerts, the toast's event stays until dismissed.
	applyBlocked([row("r2", s2, "Beta", "Approve the push?")], 400);
	assert.deepEqual([...pulseState().blocked], [s2]);
	dismissPulse("r2");
	assert.equal(pulseState().events.length, 0);
});

it("prunes alerts no enabled consumer can show, and keeps the rest", () => {
	const off = { blocked: false, finished: false, toasts: false, browser: false };
	const toastsOn = { ...off, toasts: true, blocked: true };
	const [event] = applyBlocked([row("r2", s2, "Beta"), row("r3", s1, "Alpha")], 500);
	assert.ok(event !== undefined);
	// Toasts on with blocked on: the blocked alert is retained.
	assert.equal(retainedEvents(pulseState().events, toastsOn).length, 1);
	prunePulse(toastsOn);
	assert.equal(pulseState().events.length, 1);
	// Every consumer off: nothing can show it, so it is dropped rather than retained growing.
	prunePulse(off);
	assert.equal(pulseState().events.length, 0);
	// Browser notifications alone do not keep an alert whose kind is off: a notification is an alert of its
	// kind, so turning "blocked" off silences its notifications too.
	applyBlocked([row("r2", s2, "Beta"), row("r4", s1, "Alpha")], 600);
	prunePulse({ ...off, browser: true });
	assert.equal(pulseState().events.length, 0);
	// With its kind on, the browser consumer alone retains it.
	applyBlocked([row("r5", s2, "Beta")], 700);
	prunePulse({ ...off, browser: true, blocked: true });
	assert.equal(pulseState().events.length, 1);
	dismissPulse(pulseState().events[0]!.id);
});

it("copies a legacy preference only over an untouched default it was chosen away from", () => {
	// Current at its default, legacy chosen off it: the pre-rename choice migrates.
	assert.equal(legacyCopy(true, false, true), true);
	assert.equal(legacyCopy(false, true, false), true);
	// Current already chosen (off its default): the newer word stands, whatever legacy held.
	assert.equal(legacyCopy(false, true, true), false);
	assert.equal(legacyCopy(true, false, false), false);
	// Legacy never chosen: nothing to copy, at any current value.
	assert.equal(legacyCopy(true, true, true), false);
	assert.equal(legacyCopy(false, false, true), false);
});

it("fires browser notifications only where the preference and this browser's permission agree", () => {
	assert.equal(browserNotificationsActive(true, "granted"), true);
	assert.equal(browserNotificationsActive(true, "denied"), false, "granted elsewhere is inert here");
	assert.equal(browserNotificationsActive(true, "default"), false);
	assert.equal(browserNotificationsActive(true, "unsupported"), false);
	assert.equal(browserNotificationsActive(false, "granted"), false);
});

it("names the focused session from a workspace route, and no chat elsewhere", () => {
	const root = ids.workspace("root");
	// A session's canonical address carries every ancestor id before it (`/w/<root>/…/<session>`): the
	// route's target workspace is the session, not the first segment.
	assert.equal(
		focusedSession({
			kind: "target",
			path: [root, s1],
			target: { kind: "workspace", workspace: s1 },
			face: { kind: "app", app: CodingApp },
			piece: [],
			stray: false,
		}),
		s1,
	);
	// An arrival address names its workspace the same way.
	assert.equal(
		focusedSession({
			kind: "at",
			target: { kind: "workspace", workspace: s2 },
			face: { kind: "none" },
			from: undefined,
			piece: [],
		}),
		s2,
	);
	// Home and unknown routes focus no chat.
	assert.equal(focusedSession({ kind: "home", app: undefined, piece: [] }), undefined);
	assert.equal(focusedSession({ kind: "unknown" }), undefined);
	// A thing seen from a session, and a session's Settings face, are not its chat.
	assert.equal(
		focusedSession({
			kind: "target",
			path: [root, s1],
			target: { kind: "thing", workspace: s1, thing: ids.thing("doc1") },
			face: { kind: "none" },
			piece: [],
			stray: false,
		}),
		undefined,
	);
	assert.equal(
		focusedSession({
			kind: "target",
			path: [root, s1],
			target: { kind: "workspace", workspace: s1 },
			face: { kind: "settings" },
			piece: [],
			stray: false,
		}),
		undefined,
	);
});

it("alerts a working session that finishes with a newer answer, once", () => {
	const at = (status: string, answeredAt: number): SeenRow => ({
		session: s1,
		place: "Alpha",
		status,
		answeredAt,
	});
	const working = finishedEvents(new Map(), [at("working", 10)], 100);
	assert.equal(working.events.length, 0); // first sight at rest: silent
	const finished = finishedEvents(working.next, [at("idle", 20)], 200);
	assert.equal(finished.events.length, 1);
	assert.equal(finished.events[0]!.kind, "finished");
	assert.equal(finished.events[0]!.id, `${s1}:20`);
	// Standing still: no second alert for the same answer.
	assert.equal(finishedEvents(finished.next, [at("idle", 20)], 300).events.length, 0);
	// Working again, then idle with no newer answer: silent.
	const again = finishedEvents(finished.next, [at("working", 20)], 400);
	assert.equal(finishedEvents(again.next, [at("unread", 20)], 500).events.length, 0);
	// A failure is not a finish.
	const failing = finishedEvents(again.next, [at("working", 30)], 600);
	assert.equal(finishedEvents(failing.next, [at("failed", 40)], 700).events.length, 0);
});

it("forgets a session absent from the level, so its unseen finish never alerts on return", () => {
	const at = (session: WorkspaceId, status: string, answeredAt: number): SeenRow => ({
		session,
		place: "Alpha",
		status,
		answeredAt,
	});
	const working = finishedEvents(new Map(), [at(s1, "working", 10)], 100);
	// The session leaves the open level: the next map no longer holds it.
	const away = finishedEvents(working.next, [at(s2, "idle", 5)], 200);
	assert.equal(away.next.has(s1), false);
	// It returns idle with a newer answer: first sight again, silent.
	const back = finishedEvents(away.next, [at(s1, "idle", 20)], 300);
	assert.equal(back.events.length, 0);
});
