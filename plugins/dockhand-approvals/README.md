# Dockhand approvals

A per-action approval gate for Dockhand MCP write tools: when an agent calls a gated write tool, the call is
parked, a request card appears under the call (and in the Inbox of the people who may answer), and the call runs
only if a person answers yes. No — or a decline — refuses it, and the Dockhand server never sees the call.
Read-only tools pass through untouched, with no card.

This adapts Pi Roam's approvals recipe (`rc-approvals`: a `beforeTool` gate, a rules thing, a `notice: false`
request whose settlement wakes the parked call) from bash commands to `mcp__Dockhand__*` calls. It registers no
tools and modifies no MCP server.

## What it needs from Angel (Dockhand side)

The gate can only gate tools that exist, and read-only registration is the other half of the surface: with
only reads registered there is nothing to approve, and with reads and writes in one process, one credential
reaches both. The deployment this plugin is built for is `deploy/dockhand/` in this repository — one compose
file running mcp-dockhand twice: a **read** instance on a least-privilege credential registering only read
tools, and a **write** instance on the admin credential registering only the write tools named there
(`start_container`, `stop_container`, `restart_container`, `start_stack`, `stop_stack`, `restart_stack`,
`create_stack`, `update_stack_compose`, `pull_image`, `update_container`, `scan_image`, `exec_container`).
Its README (`deploy/dockhand/README.md`) is the setup: create the two tokens, start the stack, verify each
instance's `get_server_info` toolPolicy, and make two MCP server things in Pi Roam, both aliased `Dockhand`
(the gate matches the whole `dockhand`-prefixed alias family, hash suffixes included, so both instances'
calls are gated by the same rules).

Registering more write tools on the write instance later needs no matching plugin change — the gate below
is on by default for every tool that is not a known read — but register deliberately all the same:
registration decides what an agent can reach at all, and the gate is the only thing standing between an
`ask` and a call. This plugin never widens registration itself; until a write instance is deployed,
installing it has no observable effect.

The read instance registers no writes by construction, which is also how secret-returning reads
(`get_stack_env_raw`, credential reads, secret providers, auth tokens) stay out of an agent's reach: this
gate governs writes, not reads, and a read that returns a secret to the agent is out of its reach by
design — keep such tools unregistered on the write instance and off the read instance's tool set (the
stack's deny-list caveats are in its README).

## The gate

Installed while the session's agents hold a **Dockhand rules** thing (`pirome.dockhand-approvals.rules`) — make
one in the Homelab workspace, and it applies to every session below it. Only Admins of that place can make or
edit it; people and agents can read it (holding it is what installs the gate, so read access is the point).

A call is gated when it is:

- any Dockhand tool that is not a known read-only tool, or
- a known read a rule names (a pattern that matches it) — a rule can gate a read too, deliberately.

"Known read" is mcp-dockhand's own published read/write classification (a GET with no side effect, a local
diagnostic, or a validate-only POST), snapshotted into `READ_TOOLS` in `rules.ts`; the same snapshot
enumerates every non-read tool by name in `WRITE_TOOLS`, so coverage is auditable against upstream's table
rather than inferred — and the unknown-counts-as-write inversion below remains the net under both lists. A tool the lists do not
know — a write tool added upstream after the snapshot, one this plugin has never heard of — is gated:
unclassified counts as write, the same rule mcp-dockhand's read-only mode follows, so growing the server's
registration never silently outgrows the gate. The cost is friction in the other direction: a tool upstream
later classifies read-only asks here until the snapshot catches up. Everything not gated — known reads no rule
names, `list_containers` above all — returns immediately. The installed name is matched as Pi names MCP tools,
`mcp__Dockhand__<tool>` (any server alias starting with `dockhand`, case-insensitively — hash suffixes and
numbered siblings included; the whole prefix family errs toward gating a look-alike server), the same name in a
codemode script's nested calls.

## The rules

One rule per line in the rules thing's Settings:

```text
allow|ask|deny <tool-pattern> [environment=<env-pattern>]
otherwise allow|ask|deny
```

- `*` in a pattern matches any text (`*_stack` matches the stack tools; patterns match bare tool names).
- `environment=` narrows a rule to a call's environment (its `environmentId` argument — the one spelling
  mcp-dockhand's tools carry; no other key is consulted, so a decoy argument can't steer it; `env=` is
  accepted as an alias). A narrowed rule
  beats an unnarrowed one for that environment — `allow restart_container environment=3` alongside the broad
  `ask restart_container` auto-allows env 3 and still asks elsewhere, and a narrowed rule can likewise soften a
  broad `deny` for its environment only. That exception is the tier system's purpose; write it knowingly. A
  call carrying no environment never matches a narrowed rule.
- The strictest verdict wins across rules things (deny over ask over allow); within a text, narrowed rules
  form the first tier and unnarrowed rules the second, deny over ask over allow inside each tier. With several
  rules things held, each must allow a call.
- `otherwise` decides a gated tool no rule matches. It does not gate anything by itself: a known read no rule
  names passes whatever it says, and a write tool is gated before `otherwise` is ever consulted.
- A text with lines that aren't rules (a mistyped verdict, a second `otherwise`) cannot be saved or made with:
  the server refuses it, naming the lines. The gate would skip such lines, so accepting them would silently
  lose the rule they meant to be.

The seeded default is just `otherwise ask` and auto-approves nothing: every gated tool (every non-read)
is asked about. **Adding a read tool to the gate is a rules edit, not a code change:** one `ask <tool>` line
gates it (its verdict may be allow or deny). A write tool needs no line — it is gated by default, `exec_container`
and `run_container_exec` included. An already-created rules thing keeps its text and keeps working: its seeded
`otherwise ask` still covers every write tool, old explicit `ask` lines included, with no edit needed. One
migration does matter: a text someone changed to `otherwise allow` now auto-allows write tools it never named
(they are gated, and `otherwise` decides them) — review such a text before trusting it. Rules are a
convenience, not a sandbox: an `allow` is a standing yes for every matching call in every session below the
rules thing, so allow narrowly (prefer the `environment=` narrowing to a broad allow).

## The approval

An `ask` raises `pirome.dockhand-approvals.dockhand` from the parked call: Editor-or-above in the session
may answer (one rung above the recipe's Participant default — approving a homelab write is a configuration-grade
act, and a Participant who can merely read the conversation shouldn't settle it), on the card under the call or
in the Inbox. The card shows the tool, its
environment when the call carries one, and a summary of the arguments — capped at 2,000 characters as it renders,
secret-naming values redacted before rendering: secret-named keys, env-var pair values (including upstream's
`isSecret`), credential assignments inside string payloads like a compose body or raw `.env` content, PEM
blocks, JWTs and Dockhand API tokens. The request itself expires after 24 hours (an unanswered ask settles
expired and refuses), so its summary is not retained for the usual seven days.
Redaction is a naming heuristic, not a guarantee that no secret can reach the card (a novel secret spelling
under an innocent key still could, and the raw arguments show on the call's own tool card regardless) — read
before approving. A call whose summary exceeds the cap is refused outright rather than asked about in truncated
form, as is a call nested past the summary's depth limit, any part of which the rendering would have to collapse
to `[…]`: nobody should approve what they cannot read whole.
Most built-in arguments are ids and names; `create_stack` and `update_stack_compose` can carry larger payloads,
which is what the cap is for.

Parked-call care, carried over from the recipe:

- The asked tool and summary are memoized in the call's task. If the arguments change after the ask (an earlier
  hook rewrote them), the call is refused: *the Dockhand arguments changed after a person was asked about it.*
  An approval is for the arguments a person read. The protection runs one way only, though: hooks execute in
  install order and nothing reorders them, so a hook installed *after* this gate can still rewrite the arguments
  in the same pass the gate passes the call, and that rewrite executes unseen. Don't install argument-rewriting
  plugins after this one.
- If the rules change while parked and now decide without the answer, the request is withdrawn — nobody is left
  answering for a call already decided.
- A server restart while parked settles the same call, once. Plugin-reload races re-raise the same request
  idempotently from the gated call.

Known edge, accepted from the recipe: **a gate whose plugin is switched off is gone** — a call parked by it then
runs without it. Keep this plugin's enablement itself Admin-held, and treat turning it off as turning the gate
off.

## Taken, and refused

Adapted from Pi Roam's `rc-approvals` recipe (bash gate); the park/resume, memo, withdraw and
changed-after-ask machinery is the recipe's, generalized from command strings to tool + argument summary:

- **Taken:** the `beforeTool` gate on `ToolTask` while a rules thing is held; rules-driven allow/ask/deny with
  strictest-wins; the `notice: false` request raised from the gated call; memoized ask + changed-argument
  refusal; rules-change withdrawal; restart-safe settlement. The gate's scope follows mcp-dockhand's own
  read/write classification (upstream ADR-0003: a tool is read only when its endpoint has no side effect;
  anything unclassified counts as write) — the read list is a snapshot of upstream's published `read` set,
  inverted so the plugin gates by default and passes only known reads.
- **Refused — gating by shell-command patterns:** Dockhand calls have no command line to pattern-match; the
  verdict matches the tool (and optionally its environment), and the person reads a capped, redacted argument
  summary instead of a command string.
- **Refused — gating reads by default, widening registration, secret-bearing tools:** known reads pass untouched
  unless a rule names them (secret-returning reads stay unregistered or denied server-side, in the
  `deploy/dockhand/` stack); the plugin never touches registration; a gated tool's arguments reach a person
  only as the capped, redacted summary, and a call that cannot be shown whole is refused instead of asked about.
- **Refused — an admission list of write tools to gate:** enumerating today's writes fails open the day the
  server registers a new one (`exec_container` was the standing example). The inverted default above replaces
  it; a custom approval form beyond the default yes/no is likewise unneeded in v1.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

Refreshing the tool lists: `READ_TOOLS` and `WRITE_TOOLS` in `rules.ts` snapshot mcp-dockhand's published
read classification (pinned upstream commit in the comment). When the deployed mcp-dockhand is upgraded, run
`node plugins/dockhand-approvals/scripts/update-read-tools.mjs` — it fetches upstream's `docs/tools.md`,
rewrites the list, and prints which tools changed sides; then review the diff, update the pin, and run
`npm run verify`. Drift between refreshes fails safe (a reclassified read asks until the list catches up),
never open.

Tests: pure rules/summary units (`test/rules.test.ts`, `test/summary.test.ts`), the kind on the server
(`test/server.test.ts`), and an end-to-end gate test (`test/e2e.test.ts`) against a fake Dockhand MCP server
over stdio (`test/fake-dockhand.mjs`, which logs every executed call) — read passes, allow passes, ask
parks until yes/no/decline, deny refuses, `exec_container` asks by default, an over-long call is refused
asking nobody, rules-relax withdraws, and a parked call settles exactly once across a server restart.
