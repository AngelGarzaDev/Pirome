// Pulse on the page: its hold for the page's life — the watcher over the person's actionable requests, the
// toasts at the window bottom, the tab title's waiting count, and browser notifications while the tab is hidden or
// unfocused — and its rows in Your settings. The rail pulse itself is rail.tsx's; both read alerts.ts.

import { Notice, Text } from "@earendil-works/elanor-react";
import {
	type Context,
	defineFacet,
	type Preference,
	type RequestId,
	RequestInbox,
	reportError,
	Translations,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MyPreferences, readPreferenceValue } from "@earendil-works/pi-roam/v1/preferences";
import {
	Components,
	componentOf,
	createPortal,
	ErrorLine,
	pageHold,
	SwitchRow,
	useAction,
	useHeld,
	useLinks,
	useMe,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { usePlaceAt, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { type PreferenceControlProps, preferenceView, usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { useCallback, useEffect, useRef, useState } from "react";
import { applyBlocked, dismissPulse, focusedSession, type PulseEvent, prunePulse, usePulse } from "./alerts.ts";
import { messages } from "./messages.ts";
import {
	BlockedPref,
	BrowserPref,
	browserNotificationsActive,
	FinishedPref,
	LegacyBlockedPref,
	LegacyBrowserPref,
	LegacyFinishedPref,
	LegacyToastsPref,
	legacyCopy,
	MigratedPref,
	ToastsPref,
} from "./own.ts";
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

/** Pulse's page hold: watches the person's actionable requests, toasts arrivals, counts them in the hidden tab's title, and notifies through the browser when allowed. */
function PulseHold() {
	const focused = focusedSession(useRoute());
	const links = useLinks();
	const me = useMe();
	const person = me?.kind === "person" ? me.person : undefined;
	const [blockedPref] = usePreference(BlockedPref);
	const [finishedPref] = usePreference(FinishedPref);
	const [toastsPref] = usePreference(ToastsPref);
	const [browserPref] = usePreference(BrowserPref);
	const state = usePulse();
	const placeAt = usePlaceAt();
	const hold = useHeld(RequestInbox, person === undefined ? undefined : {}, ["revision"]);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const overlap = useAction(held).overlap;
	const notified = useRef<Set<string>>(new Set());
	const { t } = useMessages(messages);

	// Each revision of the person's actionable requests: refresh who is blocked, alert on arrivals. The read
	// pages until the inbox is whole (no hidden cap): past one page, truncation would hide blocked sessions.
	useEffect(() => {
		if (held === undefined || revision === undefined) return;
		let live = true;
		void (async () => {
			const rows: { request: RequestId; workspace: WorkspaceId; place: string; why: string }[] = [];
			let after: RequestId | undefined;
			for (;;) {
				const reply = await overlap((ctx) =>
					held.plain.actionablePage(after === undefined ? { limit: 100 } : { limit: 100, after }, ctx),
				);
				if (!live) return;
				if (reply.kind !== "done") {
					reportError("pulse: actionable requests", reply.error);
					return;
				}
				rows.push(
					...reply.value.rows.map((row) => ({
						request: row.request,
						workspace: row.workspace,
						// The inbox's own reading (coding's inbox-parts): the stored root name stripped, the root
						// itself read as "Global" — never the raw stored path a toast would otherwise name.
						place: placeAt(row.workspace, row.place.replace(/^Root › /, "")),
						why: row.why,
					})),
				);
				after = reply.value.next;
				if (after === undefined) break;
			}
			if (live) applyBlocked(rows, Date.now());
		})();
		return () => {
			live = false;
		};
	}, [held, revision, overlap, placeAt]);

	// A new alert, while the tab is hidden or unfocused and the session is not the one on screen: the browser's own notification.
	// A notification is an alert of its kind: its kind's preference off silences it, browser pref or not.
	const events = state.events;
	useEffect(() => {
		if (
			!browserNotificationsActive(
				browserPref,
				typeof Notification === "undefined" ? "unsupported" : Notification.permission,
			)
		)
			return;
		for (const event of events) {
			if (event.kind === "blocked" ? !blockedPref : !finishedPref) continue;
			if (notified.current.has(event.id)) continue;
			notified.current.add(event.id);
			if (event.session === focused) continue;
			if (!document.hidden && document.hasFocus()) continue;
			try {
				const note = new Notification(
					event.kind === "blocked" ? t("blockedTitle", event.place) : t("finishedTitle", event.place),
					{ body: event.detail, tag: `pirome.pulse:${event.id}` },
				);
				note.onclick = () => {
					window.focus();
					links.open({ kind: "workspace", workspace: event.session });
				};
			} catch (failure) {
				// No notification surface here (insecure context, an odd browser): the toast and the pulse still say it.
				reportError("pulse: browser notification", failure);
			}
		}
	}, [events, browserPref, blockedPref, finishedPref, t, links, focused]);

	// Alerts no enabled consumer can still show are dropped (after the notification pass above read them), and
	// notified ids go with their event, so retained state stays bounded while its consumers are off.
	useEffect(() => {
		prunePulse({ blocked: blockedPref, finished: finishedPref, toasts: toastsPref, browser: browserPref });
		const live = new Set(events.map((event) => event.id));
		for (const id of notified.current) {
			if (!live.has(id)) notified.current.delete(id);
		}
	}, [events, blockedPref, finishedPref, toastsPref, browserPref]);

	useWaitingTitle(blockedPref ? state.blocked.size : 0);
	useBlockedAnnotation(blockedPref, state.blocked, focused);
	// The blocked count, announced: a screen reader hears arrivals even where no mark carries a row (the token
	// receives none in 1.11.0) and toasts are off. Empty while nothing waits (or the kind is off), so a clear
	// is silent rather than announced as a kind of event.
	const blockedCount = blockedPref ? state.blocked.size : 0;
	return (
		<>
			<LegacyMigration />
			<output aria-live="polite" className={styles.srOnly}>
				{blockedCount > 0 ? t("blockedAnnouncement", blockedCount) : ""}
			</output>
			<Toasts />
		</>
	);
}

/** What the migration's holds read: each preference's current row. */
const CURRENT = ["current"] as const;

/**
 * The one-time legacy migration (own.ts's `PulseLegacyPairs`): the rename orphaned the person's
 * `angel.pulse.*` rows (never deleted, unreadable while unregistered). Once the legacy preferences are
 * declared again their effective values read here; each whose current replacement still stands at its
 * default copies over (`legacyCopy`), then the migrated flag is set so it never runs again. Waits for
 * every hold to be ready: an effective read before its row arrives is the default, and migrating on
 * defaults would flag a person migrated before their legacy choice was ever seen.
 */
function LegacyMigration() {
	const action = useAction();
	const started = useRef(false);
	const migratedHold = useHeld(MyPreferences, { key: MigratedPref.name }, CURRENT);
	const blockedHold = useHeld(MyPreferences, { key: BlockedPref.name }, CURRENT);
	const finishedHold = useHeld(MyPreferences, { key: FinishedPref.name }, CURRENT);
	const toastsHold = useHeld(MyPreferences, { key: ToastsPref.name }, CURRENT);
	const browserHold = useHeld(MyPreferences, { key: BrowserPref.name }, CURRENT);
	const legacyBlockedHold = useHeld(MyPreferences, { key: LegacyBlockedPref.name }, CURRENT);
	const legacyFinishedHold = useHeld(MyPreferences, { key: LegacyFinishedPref.name }, CURRENT);
	const legacyToastsHold = useHeld(MyPreferences, { key: LegacyToastsPref.name }, CURRENT);
	const legacyBrowserHold = useHeld(MyPreferences, { key: LegacyBrowserPref.name }, CURRENT);
	const heldValue = (preference: Preference<boolean>, hold: typeof blockedHold) =>
		hold.kind === "ready" ? readPreferenceValue(preference, hold.held.data.current) : undefined;
	const migrated = heldValue(MigratedPref, migratedHold);
	const blocked = heldValue(BlockedPref, blockedHold);
	const finished = heldValue(FinishedPref, finishedHold);
	const toasts = heldValue(ToastsPref, toastsHold);
	const browser = heldValue(BrowserPref, browserHold);
	const legacyBlocked = heldValue(LegacyBlockedPref, legacyBlockedHold);
	const legacyFinished = heldValue(LegacyFinishedPref, legacyFinishedHold);
	const legacyToasts = heldValue(LegacyToastsPref, legacyToastsHold);
	const legacyBrowser = heldValue(LegacyBrowserPref, legacyBrowserHold);
	const ready =
		migrated !== undefined &&
		blocked !== undefined &&
		finished !== undefined &&
		toasts !== undefined &&
		browser !== undefined &&
		legacyBlocked !== undefined &&
		legacyFinished !== undefined &&
		legacyToasts !== undefined &&
		legacyBrowser !== undefined;
	useEffect(() => {
		if (!ready || migrated || started.current) return;
		if (
			migratedHold.kind !== "ready" ||
			blockedHold.kind !== "ready" ||
			finishedHold.kind !== "ready" ||
			toastsHold.kind !== "ready" ||
			browserHold.kind !== "ready"
		)
			return;
		started.current = true;
		const writes: ((ctx: Context) => Promise<void>)[] = [];
		const plan = (
			preference: Preference<boolean>,
			current: boolean | undefined,
			legacy: boolean | undefined,
			hold: typeof blockedHold,
		) => {
			if (current === undefined || legacy === undefined || hold.kind !== "ready") return;
			if (!legacyCopy(current, legacy, preference.default)) return;
			writes.push((ctx) =>
				hold.held.plain.set({ version: preference.version, value: legacy }, ctx).then(() => undefined),
			);
		};
		plan(BlockedPref, blocked, legacyBlocked, blockedHold);
		plan(FinishedPref, finished, legacyFinished, finishedHold);
		plan(ToastsPref, toasts, legacyToasts, toastsHold);
		plan(BrowserPref, browser, legacyBrowser, browserHold);
		const flag = migratedHold.held.plain.set;
		void action.run(async (ctx) => {
			for (const write of writes) await write(ctx);
			await flag({ version: MigratedPref.version, value: true }, ctx);
		});
	}, [
		ready,
		migrated,
		blocked,
		finished,
		toasts,
		browser,
		legacyBlocked,
		legacyFinished,
		legacyToasts,
		legacyBrowser,
		migratedHold,
		blockedHold,
		finishedHold,
		toastsHold,
		browserHold,
		action,
	]);
	return null;
}

/**
 * The class the blocked annotation paints on a rail row (and the current session's header mark): this
 * plugin's bundled `.blocked` (pulse.module.css) — inline <style> elements are refused by the page's CSP
 * (`style-src 'self'`), which is why the rules live in the stylesheet and only the class is painted.
 */
const PULSE_CLASS = styles.blocked;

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
function useBlockedAnnotation(on: boolean, blocked: ReadonlySet<WorkspaceId>, focused: WorkspaceId | undefined): void {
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
			annotateBlockedRows(ids, focused);
		};
		const schedule = () => {
			if (frame === 0) frame = requestAnimationFrame(apply);
		};
		schedule();
		// Only the rail and the session header's title mark carry rows to stamp: a mutation anywhere else
		// (streaming transcript above all) must not cost a whole-document pass per frame.
		const inZone = (node: Node): boolean =>
			node instanceof Element &&
			(node.closest("[data-coding-rail]") !== null || node.closest("[data-coding-title-mark]") !== null);
		const observer = new MutationObserver((records) => {
			if (records.some((record) => inZone(record.target) || [...record.addedNodes].some(inZone))) schedule();
		});
		observer.observe(document.body, { childList: true, subtree: true });
		return () => {
			observer.disconnect();
			if (frame !== 0) cancelAnimationFrame(frame);
			clearPulseAnnotation();
		};
	}, [on, key, focused]);
}

/**
 * One annotation pass (exported for its page test): clear the last pass's stamps, then stamp each blocked
 * session's own rail-row line, and — while the blocked session is the one on screen — its own status marks
 * (its rail row's and its header's, never another session's rail mark).
 */
export function annotateBlockedRows(ids: ReadonlySet<string>, focused: WorkspaceId | undefined): void {
	clearPulseAnnotation();
	for (const id of ids) {
		const link = document.querySelector(`[data-coding-row="${id}"]`);
		if (link !== null) rowLineOf(link)?.classList.add(PULSE_CLASS);
	}
	if (focused !== undefined && ids.has(focused)) {
		for (const el of document.querySelectorAll("[data-session-mark]")) {
			// A rail mark belongs to its row's item; a header mark stands outside every item. A mark inside
			// some other list's item (no coding item of its own) is neither: it stays unstamped.
			const item = el.closest("li");
			const owner =
				item?.getAttribute("data-coding-item") ?? item?.getAttribute("data-coding-pinned-item") ?? undefined;
			if (item === null || owner === focused) el.classList.add(PULSE_CLASS);
		}
	}
}

/**
 * A rail row link's own line: the outermost element below the row's rail item (the `<li>` the coding rail
 * stamps per row, pinned rows included) on the path to the link — the one line holding its lead, its name
 * and its end mark, never the item, its level below, or any container above the row. The bound matters: a
 * blocked session that is idle draws no mark at all, so searching ancestors for any mark escapes its row
 * and stamps a container shared by other rows, pulsing their icons too. With no item (a replaced row look
 * drawing no `<li>`), the nearest ancestor holding only this row is the bound instead.
 */
function rowLineOf(link: Element): Element | null {
	const item = link.closest("li");
	if (item !== null) {
		let el: Element = link;
		while (el.parentElement !== null && el.parentElement !== item) {
			el = el.parentElement;
		}
		return el.parentElement === item ? el : null;
	}
	let el = link.parentElement;
	while (el !== null && el.querySelectorAll("[data-coding-row]").length > 1) {
		el = el.parentElement;
	}
	return el;
}

/**
 * While the tab is hidden with sessions blocked on the person, its title carries the count (the catalog's
 * `waitingTitle`, so the number reads in the reader's language); restored when it clears, shows, or this
 * unmounts. Exported for its page test.
 */
export function useWaitingTitle(count: number): void {
	const { t } = useMessages(messages);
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
			document.title = t("waitingTitle", count, original.current);
		} else if (original.current !== undefined) {
			document.title = original.current;
			original.current = undefined;
		}
	}, [count, hidden, t]);
	// Unmounting while prefixed (plugin off, an apply's remount gap) leaves no count in the title.
	useEffect(
		() => () => {
			if (original.current !== undefined) document.title = original.current;
		},
		[],
	);
}

/** How long a toast stays before it shrinks away. */
const SHOWN_MS = 10_000;

/** The shrink's length: long enough to follow, short enough not to linger. */
const SHRINK_MS = 450;

/**
 * The alert toasts: the newest few, at the window's bottom (the commands plugin's failure-notice column),
 * shrinking away when ignored. An alert for the session the person is focused on now never shows — its
 * request or answer is already in front of them in that chat — and is dismissed rather than merely
 * filtered, so it cannot surface later when they navigate away. The Inbox and the rail pulse still say
 * it needs them.
 */
/** The toasts host (exported for its page test). */
export function Toasts() {
	const [blockedPref] = usePreference(BlockedPref);
	const [finishedPref] = usePreference(FinishedPref);
	const [toastsPref] = usePreference(ToastsPref);
	const state = usePulse();
	const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
	const focused = focusedSession(useRoute());
	const events = state.events;
	const shrinkTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
	useEffect(() => {
		if (focused === undefined) return;
		for (const event of events) {
			if (event.session === focused) dismissPulse(event.id);
		}
	}, [events, focused]);
	// A dismissed toast leaves `leaving` with its event, so the set cannot grow past the live alerts.
	useEffect(() => {
		setLeaving((now) => {
			const live = new Set(events.map((event) => event.id));
			const kept = new Set([...now].filter((id) => live.has(id)));
			return kept.size === now.size ? now : kept;
		});
	}, [events]);
	// Shrink timers die with this host: nothing dismisses after an unmount.
	useEffect(
		() => () => {
			for (const timer of shrinkTimers.current.values()) clearTimeout(timer);
			shrinkTimers.current.clear();
		},
		[],
	);
	// Stable across renders (one callback, the id as its argument): a re-render never restarts a toast's
	// shown timer, which keys on this identity.
	const leave = useCallback((id: string) => {
		setLeaving((now) => (now.has(id) ? now : new Set(now).add(id)));
		if (shrinkTimers.current.has(id)) return;
		shrinkTimers.current.set(
			id,
			setTimeout(() => {
				shrinkTimers.current.delete(id);
				dismissPulse(id);
			}, SHRINK_MS + 40),
		);
	}, []);
	if (!toastsPref) return null;
	const shown = events
		.filter((event) => (event.kind === "blocked" ? blockedPref : finishedPref) && event.session !== focused)
		.slice(-3);
	if (shown.length === 0) return null;
	return createPortal(
		<div className={styles.notices} data-pulse-notices="">
			{shown.map((event) => (
				<Toast event={event} key={event.id} leaving={leaving.has(event.id)} onLeave={leave} />
			))}
		</div>,
		document.body,
	);
}

/** One alert's toast: its place and why, Open there, and away — shrinking — when ignored or closed. */
function Toast({
	event,
	leaving,
	onLeave,
}: {
	readonly event: PulseEvent;
	readonly leaving: boolean;
	readonly onLeave: (id: string) => void;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const leave = useCallback(() => onLeave(event.id), [event.id, onLeave]);
	useEffect(() => {
		const timer = setTimeout(leave, SHOWN_MS);
		return () => clearTimeout(timer);
	}, [leave]);
	return (
		<Notice.Root
			className={`${styles.notice}${leaving ? ` ${styles.leaving}` : ""}`}
			data-pulse-notice={event.id}
			live
			onClose={leave}
			semantic={event.kind === "blocked" ? "warning" : "information"}
		>
			<Notice.Icon />
			<Notice.Title>
				{event.kind === "blocked" ? t("blockedTitle", event.place) : t("finishedTitle", event.place)}
			</Notice.Title>
			{event.detail !== undefined ? <Notice.Detail className={styles.detail}>{event.detail}</Notice.Detail> : null}
			<Notice.Actions>
				<Notice.Action
					onClick={() => {
						dismissPulse(event.id);
						links.open({ kind: "workspace", workspace: event.session });
					}}
				>
					{t("open")}
				</Notice.Action>
			</Notice.Actions>
			<Notice.Close
				aria-label={t("close")}
				onClick={(click) => {
					click.preventDefault();
					leave();
				}}
			/>
		</Notice.Root>
	);
}

/** A preference's switch row, saved at once; a refused save shows under the row (the preferences kit's pattern). */
function prefRow(
	props: PreferenceControlProps,
	value: boolean,
	set: (value: boolean, ctx: Context) => Promise<void>,
	key: string,
) {
	const action = useAction();
	return (
		<>
			<SwitchRow
				checked={value}
				data={{ "data-pulse-pref": key }}
				description={props.description}
				label={props.label}
				onChange={(on) => void action.run((ctx) => set(on, ctx))}
			/>
			{action.error === undefined ? null : (
				<li>
					<ErrorLine text={action.error} />
				</li>
			)}
		</>
	);
}

/** The blocked-sessions switch row (exported for its page test). */
export function BlockedRow(props: PreferenceControlProps) {
	const [value, set] = usePreference(BlockedPref);
	return prefRow(props, value, set, "blocked");
}

/** The finished-sessions switch row (exported for its page test). */
export function FinishedRow(props: PreferenceControlProps) {
	const [value, set] = usePreference(FinishedPref);
	return prefRow(props, value, set, "finished");
}

/** The toasts switch row (exported for its page test). */
export function ToastsRow(props: PreferenceControlProps) {
	const [value, set] = usePreference(ToastsPref);
	return prefRow(props, value, set, "toasts");
}

/** This browser's Notification permission now ("unsupported" where the API is absent: an insecure context). */
function browserPermission(): string {
	return typeof Notification === "undefined" ? "unsupported" : Notification.permission;
}

/**
 * The browser-notifications switch: turning it on asks this browser's permission in the press (a gesture, as
 * browsers require); refused or dismissed leaves it off. The switch shows the *effective* state here — the
 * per-person preference and this browser's permission together (`browserNotificationsActive`) — so a
 * preference turned on in another browser reads off (with the reason named) until this browser grants,
 * never a misleading "on" over an inert browser.
 */
export function BrowserRow(props: PreferenceControlProps) {
	const [value, set] = usePreference(BrowserPref);
	const [permission, setPermission] = useState(browserPermission);
	const { t } = useMessages(messages);
	const action = useAction();
	useEffect(() => {
		let live = true;
		let status: PermissionStatus | undefined;
		const watch = () => {
			if (status !== undefined) setPermission(status.state);
		};
		try {
			void navigator.permissions?.query({ name: "notifications" }).then((queried) => {
				if (!live) return;
				status = queried;
				queried.onchange = watch;
				watch();
			});
		} catch {
			// No Permissions surface: the mount read stands.
		}
		return () => {
			live = false;
			if (status !== undefined) status.onchange = null;
		};
	}, []);
	const active = browserNotificationsActive(value, permission);
	return (
		<>
			<SwitchRow
				checked={active}
				data={{ "data-pulse-pref": "browser" }}
				description={props.description}
				label={props.label}
				onChange={(on) => {
					if (!on) {
						void action.run((ctx) => set(false, ctx));
						return;
					}
					if (typeof Notification === "undefined") return;
					void Promise.resolve(Notification.requestPermission())
						.then((result) => {
							setPermission(result);
							if (result === "granted") void action.run((ctx) => set(true, ctx));
						})
						.catch((failure) => reportError("pulse: browser notification permission", failure));
				}}
			/>
			{value && !active ? (
				<li>
					<Text>{t("browserNeedsPermission")}</Text>
				</li>
			) : null}
			{action.error === undefined ? null : (
				<li>
					<ErrorLine text={action.error} />
				</li>
			)}
		</>
	);
}
