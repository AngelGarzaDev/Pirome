## [Unreleased]

### Changed

- Renamed `angel.hands-free` → `pirome.hands-free`. The seeded Speech settings thing starts empty under
  the new name; re-enter them under Settings → Speech once. The browser mode key changes with the name.
- Hands-free now begins listening on the same tap that turns it on, instead of
  needing a second tap on Dictate; tap it off to stop listening (or read-aloud).
- Removed the per-answer Listen button everywhere, in both modes. Finished
  answers are still read aloud automatically while hands-free is on — that is
  now the only way replies are spoken.

## [0.1.0]

### Added

- First release: dictation and read-aloud (from Voice), a binary hands-free
  mode (conversation-only transcript plus automatic read-aloud of finished
  answers, from Show filter reduced to the one posture), and large
  approve/deny buttons for push approvals.

Replaces the Voice (`angel.voice`) and Show filter (`angel.show-filter`)
plugins, which are retired.
