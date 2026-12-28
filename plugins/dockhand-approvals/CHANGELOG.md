# Changelog

## [0.1.0]

### Added

- First version: the `pirome.dockhand-approvals.rules` kind (a per-place rules text deciding allow/ask/deny per
  Dockhand tool, optionally narrowed by environment), a `beforeTool` gate installed while a rules thing is held
  (built-in Tier-1 write tools gated by default; any tool a rule names gated too), and the
  `pirome.dockhand-approvals.dockhand` approval request a Participant-or-above answers from the card under the
  parked call or the Inbox. Adapted from Pi Roam's `rc-approvals` recipe.
