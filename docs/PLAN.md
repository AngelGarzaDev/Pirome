# Pirome port plan: Pi Durable Web features on Pi Roam

Goal: move the features we still want from Pi Durable Web onto Pi Roam, as
plugins in this repository, following Roam's own architecture. Simplest
one-to-one fits first; build nothing Roam (or an existing Roam plugin) already
does well enough.

Sources (pinned versions count):

- Pi Roam "@earendil-works/pi-roam" 1.11.0 — docs and examples ship in the
  package (node_modules/@earendil-works/pi-roam/docs/, examples/hello/,
  the 44 shipped pi.* plugins). Main-branch docs run ahead of the release;
  trust the 1.11.0 code when they disagree.
- Pi Durable Web — read-only reference cloned outside this repo at
  ../reference/pi-durable-web (upstream AngelGarzaDev/Pi-Durable-Harness).
  Copy the *behavior*, not the code: Durable Web is AGPL-3.0, this repo is MIT.

How to read this plan:

- **Verdict:** Roam has it (use the built-in, build nothing) ·
  upstream (an existing third-party Roam plugin already does it — recommend
  adopting it after a compatibility check, don't rebuild) ·
  plugin (we build it, smallest first) · blocked (Roam's public plugin
  API cannot do it today) · drop? (only the owner can confirm a drop).
- **Evidence:** the Roam doc/source and/or the Durable Web file behind the
  verdict.
- **Size:** small / medium / large. **Depends on:** earlier items.
- **Done when:** one or two results the owner can see.
- Plugin names are pirome.<name>; the pi. and earendil. prefixes are
  Roam's. Each plugin does one job so it can be turned off alone.

## Step 0 — scaffold (before any feature plugin)

- **Verdict:** plugin (project setup, not a feature)
- **Evidence:** Roam docs/writing-plugins.md, examples/hello;
  AGENTS.md Repository section.
- **Size:** small · **Depends on:** nothing
- **Done when:** package.json pins "@earendil-works/pi-roam" 1.11.0 exactly
  with "chord": { "plugins": ["plugins/*"] }; npm run verify (check +
  test + test:page) and npm run format exist; a dev Pi (own --dir outside
  this repo, port 18787+) loads the empty plugin set.
- **Status:** scaffold files in place and checked as far as this sandbox allows: biome passes, the per-plugin check script passes (vacuous with zero plugins), test/test:page exit 0 with 0 tests, and a TypeScript 5 stand-in type-check passes. Sandbox-blocked (verify on a normal machine): the pinned native tsc and a dev Pi boot fail here for sandbox-only reasons (no /proc/self/exe; sandbox-owned /etc/pi) — the dev Pi boot is still to be confirmed on a normal machine.

## Features Roam already has (build nothing)

| # | Durable Web feature | Verdict | Evidence | Done when (already visible in Roam) |
|---|---|---|---|---|
| 1 | Sign-in/out, lockout; fresh re-auth for sensitive panels | Roam has it | Roam pi.sign-in (token, owner link, invites), pi.secrets; Durable src/http/auth.ts, src/ws/handlers-secrets.ts — recheck the 5-minute re-auth nuance when we get there | Sign in with the owner link; lockout after failed tries |
| 2 | Core chat sidebar: new/open/delete chats, search, folders, forks nested under parent | Roam has it | Roam pi.sessions, pi.things, pi.search; Durable public/index.html, src/chats/hidden-chats.ts | Chats list, search and folder places work in the sidebar |
| 3 | Streaming transcript, thinking blocks, tool-call cards, reconnect/resume, scroll-follow, load-earlier | Roam has it | Roam pi.transcript; Durable public/app.js, public/views/ | Live answers stream with tool cards; reopening a chat resumes cleanly |
| 4 | Send / Steer / queue / Stop | Roam has it | Roam pi.sessions/pi.transcript composer (verify steer-after-tool-step semantics when reached); Durable src/agent/steer.ts | Mid-run steer and stop work from the composer |
| 5 | Working/waiting indicators, unread badges | Roam has it | Roam pi.sessions presence and read-marks (docs/sessions.md); Durable public/views/working-view.js | Busy and unread states show without a plugin |
| 6 | Model, thinking level, context limits (global and per chat) | Roam has it | Roam pi.providers, pi.prompt; Durable src/chats/settings.ts | Pick model/thinking per chat |
| 7 | Providers and keys, incl. custom OpenAI-compatible providers | Roam has it | Roam pi.providers, pi.auth, pi.secrets; Durable src/providers/custom-providers.ts | Add a provider key and a custom endpoint; chats run on them |
| 8 | Compact / New context with optional handoff | Roam has it | Roam pi.context; Durable public/index.html compact/new-context | Start a fresh context with a handoff summary |
| 9 | Codemode tool grouping + deferred tool search | Roam has it | Roam worker tools run namespaced behind codemode (docs/plugins.md, docs/harness.md); Durable src/agent/harness.ts | Agent tools work through codemode in Roam |
| 10 | Delegates (subagents: reviewer/researcher/planner/oracle, background, wait/continue/cancel) | Roam has it | Roam pi.subagents, pi.agent-to-agent; Durable src/extensions/delegate/tool.ts | Agent spawns a background subagent and reports back |
| 11 | Ask-user question cards (options or free text, parked run) | Roam has it | Roam harness ask/raise requests (docs/harness.md); Durable src/agent/ask.ts | A question card parks the run until answered |
| 12 | Per-chat instructions; AGENTS.md; skills; prompt templates | Roam has it | Roam pi.prompt, pi.mentions; Durable src/chats/chat-instructions.ts | Extra instructions apply to one chat |
| 13 | File browse panel (navigate, download, upload into folder) | Roam has it | Roam pi.files; Durable src/http/folder-files.ts | Browse and download workspace files in the UI |
| 14 | Attachments/uploads into a chat | Roam has it | Roam pi.files, pi.transcript composer attachments; Durable src/server.ts uploads | Attach a file to a message |
| 15 | Confined coding tools (read/write/edit/bash in the chat folder) | Roam has it | Roam pi.tools, pi.runner, pi.environments; Durable runner/ | Agent edits files in its folder, confined by the runner |
| 16 | MCP servers (add/edit/remove/test, stdio + HTTP) | Roam has it | Roam pi.mcp; Durable src/integrations/mcp.ts | Add an MCP server in Settings and use its tools |
| 17 | SSH remote machines (key setup, host-key scan, per-machine agent tool) | Roam has it | Roam pi.ssh, pi.environments; Durable src/secrets/ssh-exec.ts | Register a machine; agent runs commands on it |
| 18 | Secrets vault (encrypted, write-only, list/save/remove) | Roam has it | Roam pi.secrets; Durable src/secrets/secret-store.ts | Save a secret by name; it is never shown back |
| 19 | Fork / branch a chat from any message | Roam has it | Roam pi.sessions; Durable src/ws/handlers-chat.ts | Branch from a message; child lists under its parent |
| 20 | About dialog, version/update notice, confirm dialogs | Roam has it | Roam pi.chrome, UI kit components; Durable public/index.html dialogs | Version visible; destructive actions ask first |
| 21 | Deployment itself (the Docker/deploy stack) | Done already | This repo's deploy/pi-roam/ stack (owner signed in, left as-is) | Owner runs Roam from the repo's deploy stack |

Deployment storage (2026-12-25, owner-requested): a new
`deploy/pi-roam/compose.quickstart.yaml` keeps a fresh install's data
in the `pi_roam_quickstart_data` Docker named volume — no host folder
to create/chown, no `.env` to start. Production follows
`compose.prod-npm.yaml` and is unchanged (bind mount under
`PI_ROAM_HOST_DIR`); quickstart is a separate Pi with separate data.
Reason and tradeoffs: `docs/DECISIONS.md`.

Nuances inside the rows above that may still need a plugin later (judge when
reached, don't assume): the 5-minute fresh re-auth before sensitive panels
(row 1); manual sidebar drag order, folder pins and last-open-chat reopen
(row 2 — see the upstream sidebar below); per-folder secret grants and
per-folder MCP enable-lists (rows 16/18 — folded into build item 11).

## Existing third-party Roam plugins: adopt, don't rebuild

Rule from upstream discovery (2026-12): check
exomoon0/pi-roam-directory first — it is a hand-verified catalogue of real
Roam plugins (62 repos under the pi-roam-plugin topic). Community plugins
are mostly 0.x: before recommending any of them, verify it loads and works
against Roam 1.11.0 in a dev Pi. The owner installs releases; we only test
compatibility and recommend.

| Durable Web feature | Upstream plugin (adopt) | Evidence | Done when |
|---|---|---|---|
| Sidebar organisation: manual order, pins, Inbox/Working/Snoozed/Archived, PR state | dbachelder/pi-roam-threads (MIT; npm @dbachelder/pi-roam-threads) | github.com/dbachelder/pi-roam-threads; Durable public/chat-order.js, public/folder-pins.js, public/last-chat.js | Sessions sortable into Inbox/Working/Snoozed with PR titles; pick this *or* one alternative below (thelaggingway Ascend is the overlapping rival — don't stack both) |
| Schedules (every-N-minutes, daily, weekly; run-now/toggle/delete) | badlogic/pi-roam-automation (MIT) | github.com/badlogic/pi-roam-automation; Durable src/chats/schedule.ts | A schedule wakes a chat's agent on time |
| Approval dock for agent commands (allow/ask/deny, answered on cards, survives restart) | badlogic/pi-roam-approvals (MIT); Roam's own rc-approvals recipe is the pattern reference | github.com/badlogic/pi-roam-approvals; Durable approval cards | Bash approval requests park on a card and resume after restart |
| Usage footer/tab + context ring (cost, tokens, cache rate, context fill) | rcarmo/pi-roam-plugins usage meters (MIT) | github.com/rcarmo/pi-roam-plugins; Durable src/chats/chat-stats.ts | Per-chat usage visible while chatting |
| Real browser beside the chat (Chromium pane, takeover, screenshots to the agent) | rolandkakonyi/pi-roam-browser (MIT; optional annotations add-on) | github.com/rolandkakonyi/pi-roam-browser; Durable runner/browser.ts — recheck how screenshot-driven it is vs Durable's snapshot-driven agent browser | Open a browser pane next to the chat and hand a screenshot to the agent |
| Live diffs beside chat with line notes to the agent | modem-dev/pi-roam-hunk (MIT) — optional; Roam's built-in pi.git/pi.vcs already show diffs and review | github.com/modem-dev/pi-roam-hunk; Durable run-summary diffs | Line notes on a diff reach the agent (only if built-in review feels short) |
| Web search/fetch tools | fu5ha.web-access wrap of pi-web-access (Pi CLI extensions do not load in Roam directly) | pi-roam-directory notes; Durable src/integrations/web-search.ts | Agent searches and fetches pages from a chat |
| One Settings screen listing every plugin's settings | andornaut/pi-roam-installation-settings — optional nicety | pi-roam-directory; Durable unified Settings | All plugin settings reachable from one place |

## Build list (our plugins, smallest first)

### 1. Transcript "Show" filter — small

- **Verdict:** plugin · **Evidence:** Roam pi.transcript parts/places
  (docs/ui-extension-points.md); Durable public/views/show-filter.js.
- **Size:** small · **Depends on:** step 0
- **Done when:** a per-chat Show switch (Everything / Conversation / Problems)
  filters the transcript and remembers its choice per chat.
- **Status:** built on `work/show-filter` — an Everything / Conversation /
  Problems switch in the session header (SessionParts), remembered per chat
  in the browser; transcript rows are shown/hidden in place by their
  markers, like Durable's CSS classes, without re-rendering. Verified in
  the sandbox: `pi-roam plugin check` exit 0, type check exit 0 (TS 5
  stand-in), Biome exit 0, logic tests 4 pass, page tests 5 pass. Not yet
  exercised live in a dev Pi (sandbox boot limits) — first live check on a
  normal machine, with the pinned TypeScript.

### 2. Jump rail — small

- **Verdict:** plugin · **Evidence:** Roam transcript parts
  (docs/ui-extension-points.md); Durable public/views/jump-rail.js.
- **Size:** small · **Depends on:** step 0
- **Done when:** a rail along the transcript jumps to turns, folds and errors.

### 3. Browser notifications — small

- **Verdict:** plugin (no notifications plugin or kind among Roam's 44) ·
  **Evidence:** Roam session/activity events (docs/sessions.md); Durable
  public/views/notify-view.js.
- **Size:** small · **Depends on:** step 0; verify which session events a web
  part can hear, revise size if the API is short
- **Done when:** opt-in browser notification fires when a chat finishes or
  needs an answer/approval, with an Allow button in Settings.

### 4. Keep-going loop — small

- **Verdict:** plugin · **Evidence:** Roam worker harness hooks
  (docs/harness.md); Durable src/agent/keep-going.ts.
- **Size:** small · **Depends on:** step 0
- **Done when:** with rounds set (1/3/5/10/20, default 1, on), the agent
  continues until it signals DONE, then stops.

### 5. Answer review — small

- **Verdict:** plugin · **Evidence:** Roam worker harness + pi.providers
  (docs/harness.md); Durable src/agent/review.ts.
- **Size:** small · **Depends on:** step 0
- **Done when:** optional per-chat second-model check shows PASS/FAIL on the
  answer, with at most one retry using the chosen reviewer model.

### 6. GitHub tools with push approval — medium

- **Verdict:** plugin · **Evidence:** Roam pi.git/pi.vcs + worker tools
  (docs/plugins.md); Durable src/git/github-*.ts, src/git/push-approval.ts.
  Approval *cards* may already be covered by adopting
  badlogic/pi-roam-approvals above — this item is the GitHub read/open/
  merge/push tools themselves.
- **Size:** medium · **Depends on:** step 0; approvals decision (adopt above)
- **Done when:** agent can read/open/merge GitHub items; pushes to main
  park on an approval card showing commits and files before going out.

### 7. Voice dictation and read-aloud — medium

- **Verdict:** plugin (no upstream Roam voice plugin found) · **Evidence:**
  Roam web parts + worker providers (docs/ui-extension-points.md,
  docs/harness.md); Durable src/integrations/voice.ts, public/voice/.
- **Size:** medium · **Depends on:** step 0
- **Done when:** dictate into the composer by mic; replies can be read aloud
  in chunks using configured STT/TTS services.
- **Status:** built on `work/voice-item7` (plugin `angel.voice`): a Dictate button in the composer controls slot records a clip and inserts the transcription at the caret; a Listen button on each answer foot speaks replies chunk by chunk (800 chars, markdown stripped) through the configured TTS; a Settings → Speech configuration thing holds STT/TTS URLs, models and voice plus an environment-reference-only API key (`$NAME`, resolved server-side from the Pi machine's environment and never stored). Verified: biome clean (4 info-level suggestions), 25 tests pass, TS 5 stand-in typecheck exit 0, `pi-roam plugin check` exit 0 (2 benign warnings). Independent reviewer must-finds fixed before merge (dictation start/unmount races, playback generation and pending-promise handling, object-URL leaks, secret-ref re-validation, 60-second upstream timeouts plus a 25 MiB speak-response cap, cleartext-http key warnings, decimal-safe chunking). Sandbox limits: native tsc 7.1.1-rc (no `/proc/self/exe` here) and a live dev-Pi mic plus real STT/TTS click-through are still pending a normal machine. Owner adjustment (2026-12-26): hands-free
listening now starts on the tap that turns it on, and the per-answer Listen
button is removed in both modes (automatic read-aloud while hands-free is on
remains the only spoken-reply path).

### 8. Voice conversation mode — medium

- **Verdict:** plugin · **Evidence:** same as 7; Durable
  public/voice/conversation.js.
- **Size:** medium · **Depends on:** item 7
- **Done when:** hands-free talk (one tap on hands-free starts listening),
  pause sends, spoken reply (read aloud automatically while hands-free is on;
  no per-answer Listen button);
  tap to barge in or stop.

### 9. Home Assistant API — medium

- **Verdict:** plugin, with a design check first · **Evidence:** Roam HTTP
  routes are for direct bytes only — everything else is kind members
  (docs/plugins.md §5) — confirm an HTTP JSON API fits the public API before
  building; Durable docs/HOME-ASSISTANT.md, src/secrets/api-keys.ts.
- **Size:** medium · **Depends on:** step 0; design check (may become blocked)
- **Done when:** /v1/models lists per-folder models and a non-streaming
  /v1/chat/completions answers through a folder's voice chat with
  copy-once API keys.

### 10. Billion-context fold tools — large

- **Verdict:** plugin · **Evidence:** Roam worker thingTools/thingHarness
  (docs/harness.md, docs/plugins.md); Durable
  src/extensions/billion-context/. The Durable version is a Pi CLI
  extension — it does not load in Roam; adapt the behavior (compress/
  decompress/search/status/rules) to the worker API, don't copy the code.
- **Size:** large · **Depends on:** step 0; consider splitting (search/status
  first, fold/unfold second) if it grows during the build
- **Done when:** the agent can fold old ranges and search them back from
  inside Roam, with near-limit nudges, from a per-chat toggle.

### 11. Folders with inherited settings — large

- **Verdict:** plugin · **Evidence:** Roam workspace kinds
  (docs/plugins.md, the rc-desk recipe pattern), pi.environments,
  pi.mcp, pi.secrets; Durable src/folders/workspace-config.ts,
  docs/DESIGN.md folder settings.
- **Size:** large · **Depends on:** step 0; environments/providers/mcp as
  shipped by Roam
- **Done when:** a folder carries scope (folder-only vs whole workspace),
  Internet on/off, model/limits defaults, MCP enable-list, its AGENTS.md
  editor and secret grants — chats inside inherit them.

## Blocked

Nothing is proven blocked yet. Item 9 (Home Assistant API) is the one to
watch: if Roam's public API cannot serve an HTTP JSON API from a plugin, it
moves here with the reason recorded, per AGENTS.md rule 4.

## Drop? (only the owner can confirm)

| Durable Web feature | Why it's a candidate | Evidence |
|---|---|---|
| REA static analysis (opt-in MCP subset) | Minor opt-in extra; no Roam equivalent needed day-to-day | Durable src/integrations/rea.ts, docs/DESIGN.md |
| Android build MCP (opt-in, niche runner profile) | Minor opt-in extra for a platform we rarely build | Durable src/integrations/android.ts |
| Voice debug bundle download | Tiny debug extra; can ride along inside item 7 if wanted instead of dropping | Durable public/voice/debug-capture.js |

## Order of work

1. Step 0 scaffold.
2. Adopt-and-check upstream plugins that cover whole features (sidebar
   organisation, schedules, approvals, usage, browser) — compatibility check
   in a dev Pi only; the owner installs what stays.
3. Build items 1–11 in order, one branch at a time, updating this plan on
   the same branch, merging to local main when verified.

Status: awaiting owner confirmation of this list and the three drop?
candidates before any plugin code is written.
