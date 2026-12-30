# Pulse

Stronger alerts for sessions waiting on you. A session that is **blocked on you** — a question, an approval
gate or a sign-in is waiting for your answer — pulses instead of looking merely busy, and its arrival reaches
you even when you're looking elsewhere.

## What it does

- **Blocked sessions pulse.** In the coding rail, a blocked session's whole icon pulses and its mark blinks
  as a highlighted grid instead of spinning a comet: working is still the comet, waiting is the pulse. (A
  blocked session's failure still reads in its mark's accessible name.)
- **Toasts.** When a session becomes blocked — or, if you turn it on, finishes with an unseen answer —
  a toast appears at the window's bottom (the commands plugin's failure-notice column), naming the session
  and what it needs, with Open. Ignored, it shrinks away after ten seconds; nothing is lost, since the
  Inbox count and the pulsing icon keep saying it. A toast for the session whose chat you're focused on
  never shows — what it needs is already in front of you there — and navigating to that session takes
  its toast away instead of leaving it over the chat, or resurfacing it later.
- **Browser notifications (opt-in).** While the tab is hidden or unfocused, the same arrival also arrives as
  a browser notification; clicking it opens the session. A notification is an alert of its kind: with
  "Sessions blocked on you" off, blocked arrivals do not notify either, whatever the browser switch says.
  The switch shows this browser's effective state — the per-person preference and this browser's own
  permission together — so a preference turned on in another browser reads off here, with the reason named,
  until this browser grants. While the tab is hidden, its title carries the blocked count, no permission
  needed; and the count is announced to screen readers as it changes (a visually hidden live region), so
  arrivals are heard even where no mark carries a row.

"Blocked" is precise: the person's own actionable requests (the coding Inbox's list) name their workspace,
so a pulse means *you, specifically, are what's missing* — not merely that a run ended. Finished/unseen is
the weaker signal and is off by default.

## Settings (Your settings → Pulse)

Per-person preferences (`pirome.pulse.*`), on by default only where they can't surprise:

- **Sessions blocked on you** (on): the pulse, toasts and title count for blocked sessions.
- **Sessions that finished** (off): also alert when a run ends with an answer you haven't seen.
- **Alert toasts** (on): show the toasts at all.
- **Browser notifications** (off): also notify through the browser while hidden/unfocused. Turning it on
  asks the browser's permission in that press; the switch reads off in any browser that has not granted it,
  saying so under the row.

## How it is built

Page-only, following the shipped patterns: a `pageHold` watcher over the person's `RequestInbox` (revision +
actionable page, the coding Inbox's own hold), a rail section diffing rail rows for finishes, Elanor `Notice`
toasts (the commands plugin's failure notices, in their own bottom column), a `SessionMark` token
replacement that pulses unread marks, and the preferences plugin for settings. No kind, no store, no server
routine: alerts are computed live on the page from state Roam already publishes, and the Inbox remains the
durable record.

The pulse itself needs a word: the coding app's own rail-rows entry is the one in effect for sessions
(registries keep the first contribution per kind), and the mark token never receives the row — so no
sanctioned hook can pulse a session row's icon. The watcher therefore annotates the row element the rail
already stamps (`data-coding-row`) with a pulse class on that row's own line only — bounded at the row's
rail item, so an idle blocked session (which draws no mark to find) can never stamp a container shared by
every row; the pulse then lights only the row's lead icon and its mark. Kept current by a mutation observer
as rows mount. That is a contained fallback, not a fork: if Roam ever composes row looks per-field, this becomes a
`CodingRailRows` icon. A finished alert, likewise, only comes from sessions in the rail's open levels.
Sound is deliberately absent in v1.

## Develop

```sh
npm run verify   # from the repository root: check + every plugin's tests
```
