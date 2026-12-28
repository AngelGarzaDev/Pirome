# Changelog

## [Unreleased]

### Fixed

- Who may answer an approval is raised from Participant to Editor or above in the session: settling a homelab
  write is a configuration-grade act, so session Participants who cannot configure the place no longer can.

- The gate's scope is inverted: every Dockhand tool is gated except the known read-only tools (mcp-dockhand's
  own published read classification, snapshotted in `READ_TOOLS`), so a newly registered write tool —
  `exec_container` was the standing example — is gated by default instead of passing silently. A rule naming a
  read tool still gates that read. The seeded default rules shrink to `otherwise ask`; existing rules texts
  keep working unchanged (review any text changed to `otherwise allow`: it now decides every write tool).
- A call that cannot be shown whole is refused, never asked about collapsed: arguments nested past the
  summary's depth limit (previously rendered `[…]`, blind to both approver and change-detection), circular or
  non-JSON values, and over-long summaries (now capped as they render instead of built whole first).
- Summary redaction covers env-var pair values (including upstream's `isSecret`), wider secret-naming keys
  (`privateKey`, `signing_key`, `bearer`, `jwt`, …), credential assignments inside string payloads (compose /
  raw `.env` bodies), and passwords in URLs.
- The environment is read from `environmentId` only — the one spelling mcp-dockhand's tools carry — so a decoy
  argument can't steer an `environment=` rule or mislabel the card. The server segment match accepts any
  `dockhand`-prefixed alias (`Dockhand2`, `Dockhand-2`, hash suffixes).
- A rules text with lines that aren't rules (a second `otherwise` included) is refused at save and at making
  instead of being silently skipped by the gate; the Settings editor's Save stays disabled while such lines
  remain. Wildcard matching is a linear scan, not a compiled regex, so no pattern can hang a call check.
  Refusals after an ask (changed arguments, unshowable call) now withdraw the pending request too.

### Added

- `create_stack` and `update_stack_compose` join the built-in gated write tools (both seeded `ask`). Their
  exact names join the `MCP_TOOLS_ALLOW` re-admission set Angel maintains server-side; an existing rules thing
  keeps its text, so add the two `ask` lines there.

## [0.1.0]

### Added

- First version: the `pirome.dockhand-approvals.rules` kind (a per-place rules text deciding allow/ask/deny per
  Dockhand tool, optionally narrowed by environment), a `beforeTool` gate installed while a rules thing is held
  (built-in write tools gated by default; any tool a rule names gated too), and the
  `pirome.dockhand-approvals.dockhand` approval request a Participant-or-above answers from the card under the
  parked call or the Inbox. Adapted from Pi Roam's `rc-approvals` recipe.
