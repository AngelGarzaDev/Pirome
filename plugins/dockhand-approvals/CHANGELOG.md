# Changelog

## [Unreleased]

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
