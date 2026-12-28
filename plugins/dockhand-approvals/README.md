# Dockhand approvals

A per-action approval gate for Dockhand MCP write tools: when an agent calls a gated write tool, the call is
parked, a request card appears under the call (and in the Inbox of the people who may answer), and the call runs
only if a person answers yes. No — or a decline — refuses it, and the Dockhand server never sees the call.
Read-only tools pass through untouched, with no card.

This adapts Pi Roam's approvals recipe (`rc-approvals`: a `beforeTool` gate, a rules thing, a `notice: false`
request whose settlement wakes the parked call) from bash commands to `mcp__Dockhand__*` calls. It registers no
tools and modifies no MCP server.

## What it needs from Angel (Dockhand side)

The gate can only gate tools that exist. The upstream `mcp-dockhand` server runs read-only
(`MCP_READ_ONLY=true`), so its write tools are not registered at all until their exact names are re-admitted in
the mcp-dockhand stack's environment:

```text
MCP_TOOLS_ALLOW=start_container,stop_container,restart_container,start_stack,stop_stack,restart_stack,create_stack,update_stack_compose,pull_image,update_container,scan_image
```

That change is Angel's, made in the Dockhand stack — this plugin never widens MCP registration itself. Until it
is made (and the stack redeployed), installing the plugin has no observable effect: there are no registered
write calls to gate. Verify with the server's `get_server_info` toolPolicy (`readOnly`, `registered`,
`readmittedWriteTools`) once redeployed.

Pair the redeploy with `MCP_TOOLS_DENY` for the secret-returning reads the runbook lists
(`get_stack_env_raw`, credential reads, secret providers, auth tokens): this gate governs writes, not reads, and
a read that returns a secret to the agent is out of its reach by design.

## The gate

Installed while the session's agents hold a **Dockhand rules** thing (`pirome.dockhand-approvals.rules`) — make
one in the Homelab workspace, and it applies to every session below it. Only Admins of that place can make or
edit it; people and agents can read it (holding it is what installs the gate, so read access is the point).

A call is gated when it is:

- a built-in write tool (`start_container`, `stop_container`, `restart_container`, `start_stack`,
  `stop_stack`, `restart_stack`, `create_stack`, `update_stack_compose`, `pull_image`, `update_container`,
  `scan_image`), or
- any Dockhand tool a rule names (a pattern that matches it).

Everything else — `list_containers` and every other read — returns immediately. The installed name is matched as
Pi names MCP tools, `mcp__Dockhand__<tool>` (the server segment case-insensitively, hash suffix tolerated), the
same name in a codemode script's nested calls.

## The rules

One rule per line in the rules thing's Settings:

```text
allow|ask|deny <tool-pattern> [environment=<env-pattern>]
otherwise allow|ask|deny
```

- `*` in a pattern matches any text (`*_stack` matches the stack tools; patterns match bare tool names).
- `environment=` narrows a rule to a call's environment (its `environmentId` argument). A narrowed rule beats an
  unnarrowed one for that environment — `allow restart_container environment=3` alongside the broad
  `ask restart_container` auto-allows env 3 and still asks elsewhere. A call carrying no environment never
  matches a narrowed rule.
- The strictest verdict wins across rules things (deny over ask over allow); within a tier, deny over ask over
  allow. With several rules things held, each must allow a call.
- `otherwise` decides a gated tool no rule matches. It never gates anything by itself: read tools pass whatever
  it says.

The seeded default asks about every built-in write tool and auto-approves nothing. **Adding a tool to the gate
is a rules edit, not a code change:** one `ask <tool>` line gates it (its verdict may be allow or deny). That is
how a later wave (`deploy_git_stack`, even `exec_container`) joins — `exec_container` is deliberately not
gated by default; add `ask exec_container` when its turn comes. An already-created rules thing keeps its text:
add `ask create_stack` and `ask update_stack_compose` lines to it (with the seeded `otherwise ask` they are
gated and asked about either way, but explicit lines survive a later `otherwise` change). Rules are a
convenience, not a sandbox: an `allow` is a standing yes for every matching call in every session below the
rules thing, so allow narrowly (prefer the `environment=` narrowing to a broad allow).

## The approval

An `ask` raises `pirome.dockhand-approvals.dockhand` from the parked call: Participant-or-above in the session
may answer (the recipe's default), on the card under the call or in the Inbox. The card shows the tool, its
environment when the call carries one, and a summary of the arguments — capped at 2,000 characters, secret-named
values (password, token, credential, …) redacted before rendering. A call whose summary exceeds the cap is
refused outright rather than asked about in truncated form: nobody should approve what they cannot read whole.
Most built-in arguments are ids and names; `create_stack` and `update_stack_compose` can carry larger payloads,
which is what the cap is for.

Parked-call care, carried over from the recipe:

- The asked tool and summary are memoized in the call's task. If the arguments change after the ask (an earlier
  hook rewrote them), the call is refused: *the Dockhand arguments changed after a person was asked about it.*
  An approval is for the arguments a person read.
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
  refusal; rules-change withdrawal; restart-safe settlement.
- **Refused — gating by shell-command patterns:** Dockhand calls have no command line to pattern-match; the
  verdict matches the tool (and optionally its environment), and the person reads a capped, redacted argument
  summary instead of a command string.
- **Refused — gating reads, widening registration, secret-bearing tools:** reads pass untouched (secret-returning
  reads are `MCP_TOOLS_DENY`'s job, server-side); the plugin never touches `MCP_TOOLS_ALLOW`; a gated tool's
  arguments reach a person only as the capped, redacted summary.
- **Left for later, by rule edit:** `exec_container` and the second wave — no code change gates them, one line
  does. A custom approval form beyond the default yes/no is likewise unneeded in v1.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

Tests: pure rules/summary units (`test/rules.test.ts`, `test/summary.test.ts`), the kind on the server
(`test/server.test.ts`), and an end-to-end gate test (`test/e2e.test.ts`) against a fake Dockhand MCP server
over stdio (`test/fake-dockhand.mjs`, which logs every executed call) — read passes, allow passes, ask
parks until yes/no/decline, deny refuses, rules-relax withdraws, and a parked call settles exactly once across
a server restart.
