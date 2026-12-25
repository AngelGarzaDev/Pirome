## [Unreleased]

### Changed

- Renamed `angel.hands-free` → `pirome.hands-free`. The seeded Speech settings thing starts empty under
  the new name; re-enter them under Settings → Speech once. The browser mode key changes with the name.
- The API key moved from an environment reference into Pi’s vault (Speech kind v2: `apiKeyStored` mirrors
  whether one is stored; the settings face takes a write-only key with Store/Remove). Old documents’
  environment references still resolve as a fallback.
- The Speech settings face rebuilt in Roam's settings pattern: Elanor Field/Input rows, one field saved
  on blur by itself (`setSettings` now takes only the fields given), values shown to readers without
  Manage, texts in the catalog. The raw HTML form, bespoke CSS and all-at-once Save button are gone.

## [0.1.0]

### Added

- First release: dictation and read-aloud (from Voice), a binary hands-free
  mode (conversation-only transcript plus automatic read-aloud of finished
  answers, from Show filter reduced to the one posture), and large
  approve/deny buttons for push approvals.

Replaces the Voice (`angel.voice`) and Show filter (`angel.show-filter`)
plugins, which are retired.
