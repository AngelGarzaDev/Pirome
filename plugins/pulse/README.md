# Pulse

Stronger alerts for sessions waiting on you. A session that is **blocked on you** — a question, an approval
gate or a sign-in is waiting for your answer — pulses instead of looking merely busy, and its arrival reaches
you even when you're looking elsewhere.

## What it does

- **Blocked sessions pulse.** In the coding rail, a blocked session's whole icon pulses and its mark rings
  instead of spinning a comet: working is still the comet, waiting is the pulse, failed stays failure.
- **Toasts by the Inbox.** When a session becomes blocked — or, if you turn it on, finishes with an unseen
  answer — a toast appears at the rail's foot, by the Inbox button, naming the session and what it needs,
  with Open. Ignored, it shrinks away into the Inbox's corner after ten seconds; nothing is lost, since the
  Inbox count and the pulsing icon keep saying it.
- **Browser notifications (opt-in).** While the tab is hidden or unfocused, the same arrival also arrives as
  a browser notification; clicking it opens the session. While the tab is hidden, its title carries the
  blocked count, no permission needed.

"Blocked" is precise: the person's own actionable requests (the coding Inbox's list) name their workspace,
so a pulse means *you, specifically, are what's missing* — not merely that a run ended. Finished/unseen is
the weaker signal and is off by default.

## Settings (Your settings → Pulse)

Per-person preferences (`angel.pulse.*`), on by default only where they can't surprise:

- **Sessions blocked on you** (on): the pulse, toasts and title count for blocked sessions.
- **Sessions that finished** (off): also alert when a run ends with an answer you haven't seen.
- **Alert toasts** (on): show the toasts at all.
- **Browser notifications** (off): also notify through the browser while hidden/unfocused. Turning it on
  asks the browser's permission in that press.

## How it is built

Page-only, following the shipped patterns: a `pageHold` watcher over the person's `RequestInbox` (revision +
actionable page, the coding Inbox's own hold), a rail section diffing rail rows for finishes, the coding
rail's row look (`CodingRailRows`) for the pulse, the `SessionMark` token replacement where that look is not
the rail's, Elanor `Notice` toasts (the commands plugin's failure notices, moved to the Inbox's corner), and
the preferences plugin for settings. No kind, no store, no server routine: alerts are computed live on the
page from state Roam already publishes, and the Inbox remains the durable record.

Two honest limits: the pulse needs the rail look this plugin contributes to be the one in effect for session
rows (registries keep the first contribution per kind — if another plugin's look stands there, the mark
replacement still pulses an unread mark, and toasts/notifications are unaffected); and a finished alert only
comes from sessions in the rail's open levels. Sound is deliberately absent in v1.

## Develop

```sh
npm run verify   # from the repository root: check + every plugin's tests
```
