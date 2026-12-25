// Pulse on the page: its hold for the page's life — the watcher over the person's actionable requests, the
// toasts by the Inbox, the tab title's waiting count, and browser notifications while the tab is hidden or
// unfocused — and its rows in Your settings. The rail pulse itself is rail.tsx's; both read alerts.ts.

import { Notice } from "@earendil-works/elanor-react";
import { type Context, defineFacet, RequestInbox, type SessionId, Translations } from "@earendil-works/pi-roam/v1";
import {
	Components,
	componentOf,
	createPortal,
	pageHold,
	SwitchRow,
	useAction,
	useHeld,
	useMe,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type PreferenceControlProps, preferenceView, usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useRef, useState } from "react";
import { applyBlocked, dismissPulse, type PulseEvent, usePulse } from "./alerts.ts";
import { BlockedPref, BrowserPref, FinishedPref, ToastsPref } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./pulse.module.css";
import { contributeRail, PulseSessionMark } from "./rail.tsx";

export default defineFacet((_host, self) => {
	pageHold(self, PulseHold);
	for (const [preference, title, line, component] of [
		[BlockedPref, "prefBlockedTitle", "prefBlockedLine", BlockedRow],
		[FinishedPref, "prefFinishedTitle", "prefFinishedLine", FinishedRow],
		[ToastsPref, "prefToastsTitle", "prefToastsLine", ToastsRow],
		[BrowserPref, "prefBrowserTitle", "prefBrowserLine", BrowserRow],
	] as const) {
		preferenceView(self, {
			preference,
			title: messages.message(title),
			group: messages.message("group"),
			description: messages.message(line),
			component,
		});
	}
	contributeRail(self);
	self.contribute(Components, [componentOf(SessionMark, PulseSessionMark, { replaces: true })]);
	self.contribute(Translations, messages.translations);
});

/** Whether the address shows session `session` now (its `/w/<id>` piece). */
export function isCurrentSession(session: SessionId): boolean {
	return currentSessionId() === session;
}

/** Pulse's page hold: watches the person's actionable requests, toasts arrivals, counts them in the hidden tab's title, and notifies through the browser when allowed. */
function PulseHold() {
	const me = useMe();
	const person = me?.kind === "person" ? me.person : undefined;
	const [blockedPref] = usePreference(BlockedPref);
	const [browserPref] = usePreference(BrowserPref);
	const state = usePulse();
	const hold = useHeld(RequestInbox, person === undefined ? undefined : {}, ["revision"]);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const overlap = useAction(held).overlap;
	const notified = useRef<Set<string>>(new Set());
	const { t } = useMessages(messages);

	// Each revision of the person's actionable requests: refresh who is blocked, alert on arrivals.
	useEffect(() => {
		if (held === undefined || revision === undefined) return;
		let live = true;
		void overlap((ctx) => held.plain.actionablePage({ limit: 50 }, ctx)).then((reply) => {
			if (!live || reply.kind !== "done") return;
			applyBlocked(
				reply.value.rows.map((row) => ({
					request: row.request,
					workspace: row.workspace as SessionId,
					place: row.place,
					why: row.why,
				})),
				Date.now(),
			);
		});
		return () => {
			live = false;
		};
	}, [held, revision, overlap]);

	// A new alert, while the tab is hidden or unfocused and the session is not the one on screen: the browser's own notification.
	const events = state.events;
	useEffect(() => {
		if (!browserPref || typeof Notification === "undefined" || Notification.permission !== "granted") return;
		for (const event of events) {
			if (notified.current.has(event.id)) continue;
			notified.current.add(event.id);
			if (isCurrentSession(event.session)) continue;
			if (!document.hidden && document.hasFocus()) continue;
			try {
				const note = new Notification(
					event.kind === "blocked"
						? t("notificationBlocked", event.place)
						: t("notificationFinished", event.place),
					{ body: event.detail, tag: `angel.pulse:${event.id}` },
				);
				note.onclick = () => {
					window.focus();
					location.assign(`/w/${event.session}`);
				};
			} catch {
				// No notification surface here (insecure context, an odd browser): the toast and the pulse still say it.
			}
		}
	}, [events, browserPref, t]);

	useWaitingTitle(blockedPref ? state.blocked.size : 0);
	useBlockedAnnotation(blockedPref, state.blocked);
	return (
		<>
			{blockedPref ? <style>{PULSE_CSS}</style> : null}
			<Toasts />
		</>
	);
}

/** The class the blocked annotation paints on a rail row (and the current session's header mark). */
const PULSE_CLASS = "angel-pulse-blocked";

/**
 * The pulse itself, as plain CSS (the annotation's target elements are the coding app's, not ours to class):
 * inside a blocked row the mark's own spin stops and the whole svg pulses instead — `!important` because the
 * comet's stylesheet sets its animation on the same elements and stylesheet order is not ours to rely on.
 */
const PULSE_CSS = `@keyframes angelPulseGlow { 0%, 100% { transform: scale(1); opacity: 0.45; } 50% { transform: scale(1.28); opacity: 1; } } .${PULSE_CLASS} svg { animation: angelPulseGlow 1.4s ease-in-out infinite !important; } .${PULSE_CLASS} svg * { animation: none !important; } .${PULSE_CLASS} [data-session-mark] { animation: angelPulseGlow 1.4s ease-in-out infinite !important; } .${PULSE_CLASS} [data-session-mark] [data-working] { animation: none !important; } @media (prefers-reduced-motion: reduce) { .${PULSE_CLASS} svg, .${PULSE_CLASS} [data-session-mark] { animation: none !important; } }`;

/** The session the address shows now (its `/w/<id>` piece), where it has one. */
function currentSessionId(): string | undefined {
	const at = location.pathname.indexOf("/w/");
	return at < 0 ? undefined : location.pathname.slice(at + 3).split("/")[0];
}

function clearPulseAnnotation(): void {
	document.querySelectorAll(`.${PULSE_CLASS}`).forEach((el) => {
		el.classList.remove(PULSE_CLASS);
	});
}

/**
 * Paints the pulse on blocked sessions' rail rows (the row element carrying the session's icon) and, while
 * the blocked session is the one on screen, its header mark. The coding app's own rail-rows entry is the
 * one in effect for sessions and the mark token receives no row, so no sanctioned hook can pulse the icon;
 * annotating the row element the rail already stamps with `data-coding-row` is the contained fallback. A
 * mutation observer reapplies it as rows mount and unmount; class changes alone never retrigger it.
 */
function useBlockedAnnotation(on: boolean, blocked: ReadonlySet<SessionId>): void {
	const key = [...blocked].sort().join(",");
	useEffect(() => {
		if (!on) {
			clearPulseAnnotation();
			return;
		}
		const ids = new Set(key === "" ? [] : key.split(","));
		let frame = 0;
		const apply = () => {
			frame = 0;
			clearPulseAnnotation();
			for (const id of ids) {
				// The row container holding the status mark (the link's own parent is only the name's cell;
				// the mark stands at the row's end, outside it): climb until the mark is inside.
				let el: HTMLElement | null = document.querySelector(`[data-coding-row="${id}"]`)?.parentElement ?? null;
				for (let depth = 0; el !== null && depth < 8 && el.querySelector("[data-session-mark]") === null; depth++) {
					el = el.parentElement;
				}
				el?.classList.add(PULSE_CLASS);
			}
			const current = currentSessionId();
			if (current !== undefined && ids.has(current)) {
				document.querySelectorAll("[data-session-mark]").forEach((el) => {
					el.classList.add(PULSE_CLASS);
				});
			}
		};
		const schedule = () => {
			if (frame === 0) frame = requestAnimationFrame(apply);
		};
		schedule();
		const observer = new MutationObserver(schedule);
		observer.observe(document.body, { childList: true, subtree: true });
		return () => {
			observer.disconnect();
			if (frame !== 0) cancelAnimationFrame(frame);
			clearPulseAnnotation();
		};
	}, [on, key]);
}

/** While the tab is hidden with sessions blocked on the person, its title carries the count; restored when it clears or shows. */
function useWaitingTitle(count: number): void {
	const [hidden, setHidden] = useState(() => document.hidden);
	const original = useRef<string | undefined>(undefined);
	useEffect(() => {
		const show = () => setHidden(document.hidden);
		document.addEventListener("visibilitychange", show);
		return () => document.removeEventListener("visibilitychange", show);
	}, []);
	useEffect(() => {
		if (count > 0 && hidden) {
			if (original.current === undefined) original.current = document.title;
			document.title = `(${count}) ${original.current.replace(/^\(\d+\) /, "")}`;
		} else if (original.current !== undefined) {
			document.title = original.current;
			original.current = undefined;
		}
	}, [count, hidden]);
}

/** How long a toast stays before it shrinks away into the Inbox. */
const SHOWN_MS = 10_000;

/** The shrink's length: long enough to follow, short enough not to linger. */
const SHRINK_MS = 450;

/** The alert toasts: the newest few, at the window's bottom-left above the rail's foot, shrinking away when ignored. */
function Toasts() {
	const [blockedPref] = usePreference(BlockedPref);
	const [finishedPref] = usePreference(FinishedPref);
	const [toastsPref] = usePreference(ToastsPref);
	const state = usePulse();
	const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
	if (!toastsPref) return null;
	const shown = state.events
		.filter((event) => (event.kind === "blocked" ? blockedPref : finishedPref) && !isCurrentSession(event.session))
		.slice(-3);
	if (shown.length === 0) return null;
	const leave = (id: string) => {
		setLeaving((now) => (now.has(id) ? now : new Set(now).add(id)));
		setTimeout(() => dismissPulse(id), SHRINK_MS + 40);
	};
	return createPortal(
		<div className={styles.notices} data-pulse-notices="">
			{shown.map((event) => (
				<Toast event={event} key={event.id} leaving={leaving.has(event.id)} onLeave={() => leave(event.id)} />
			))}
		</div>,
		document.body,
	);
}

/** One alert's toast: its place and why, Open there, and away — shrinking toward the Inbox — when ignored or closed. */
function Toast({
	event,
	leaving,
	onLeave,
}: {
	readonly event: PulseEvent;
	readonly leaving: boolean;
	readonly onLeave: () => void;
}) {
	const { t } = useMessages(messages);
	useEffect(() => {
		const timer = setTimeout(onLeave, SHOWN_MS);
		return () => clearTimeout(timer);
	}, [onLeave]);
	return (
		<Notice.Root
			className={`${styles.notice}${leaving ? ` ${styles.leaving}` : ""}`}
			data-pulse-notice={event.id}
			live
			onClose={onLeave}
			semantic={event.kind === "blocked" ? "warning" : "information"}
		>
			<Notice.Icon />
			<Notice.Title>
				{event.kind === "blocked" ? t("blockedTitle", event.place) : t("finishedTitle", event.place)}
			</Notice.Title>
			{event.detail !== undefined ? <Notice.Detail>{t("blockedDetail", event.detail)}</Notice.Detail> : null}
			<Notice.Actions>
				<Notice.Action
					onClick={() => {
						dismissPulse(event.id);
						location.assign(`/w/${event.session}`);
					}}
				>
					{t("open")}
				</Notice.Action>
			</Notice.Actions>
			<Notice.Close
				aria-label={t("close")}
				onClick={(click) => {
					click.preventDefault();
					onLeave();
				}}
			/>
		</Notice.Root>
	);
}

/** A preference's switch row, saved at once. */
function prefRow(
	props: PreferenceControlProps,
	value: boolean,
	set: (value: boolean, ctx: Context) => Promise<void>,
	key: string,
) {
	const action = useAction();
	return (
		<SwitchRow
			checked={value}
			data={{ "data-pulse-pref": key }}
			description={props.description}
			label={props.label}
			onChange={(on) => void action.run((ctx) => set(on, ctx))}
		/>
	);
}

function BlockedRow(props: PreferenceControlProps) {
	const [value, set] = usePreference(BlockedPref);
	return prefRow(props, value, set, "blocked");
}

function FinishedRow(props: PreferenceControlProps) {
	const [value, set] = usePreference(FinishedPref);
	return prefRow(props, value, set, "finished");
}

function ToastsRow(props: PreferenceControlProps) {
	const [value, set] = usePreference(ToastsPref);
	return prefRow(props, value, set, "toasts");
}

/** The browser-notifications switch: turning it on asks the browser's permission in the press (a gesture, as browsers require); refused or dismissed leaves it off. */
function BrowserRow(props: PreferenceControlProps) {
	const [value, set] = usePreference(BrowserPref);
	const action = useAction();
	return (
		<SwitchRow
			checked={value}
			data={{ "data-pulse-pref": "browser" }}
			description={props.description}
			label={props.label}
			onChange={(on) => {
				if (!on) {
					void action.run((ctx) => set(false, ctx));
					return;
				}
				if (typeof Notification === "undefined") return;
				void Notification.requestPermission().then((permission) => {
					if (permission === "granted") void action.run((ctx) => set(true, ctx));
				});
			}}
		/>
	);
}
