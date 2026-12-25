// Pulse's alert diffing: the inbox seed stays silent, arrivals alert once, answers clear silently, and a
// working session that finishes unseen alerts exactly when its answer lands.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { applyBlocked, dismissPulse, finishedEvents, focusedSession, pulseState, type SeenRow } from "../alerts.ts";

const s1 = "s1" as SessionId;
const s2 = "s2" as SessionId;
const row = (request: string, workspace: SessionId, place: string, why = "Which deploy?") => ({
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

it("names the focused session from a workspace route, and no chat elsewhere", () => {
	const root = "root" as SessionId;
	// A session's canonical address carries every ancestor id before it (`/w/<root>/…/<session>`): the
	// route's target workspace is the session, not the first segment.
	assert.equal(
		focusedSession({
			kind: "target",
			path: [root, s1],
			target: { kind: "workspace", workspace: s1 },
			face: { kind: "app", app: "pi.coding" as never },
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
			target: { kind: "thing", workspace: s1, thing: "doc1" as never },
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
