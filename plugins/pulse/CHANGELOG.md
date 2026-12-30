## [Unreleased]

### Fixed

- Best-practices cleanup (Pi Roam 1.11.0): the finished-alert watcher now walks only the rail's open levels
  (folded places are no longer held, sessions are not recursed into); the person's actionable requests are
  read in full (paged, no 50-row cap); a toast's ten seconds no longer restart when the page re-renders, and
  its shrink timer is cleared on unmount; alerts no enabled consumer can show are pruned instead of retained;
  the waiting count leaves the tab title on unmount; a failed preference save shows under its row; and the
  header-mark stamp no longer lights a mark in another list's item.

- The blocked pulse no longer escapes its row: the annotation stamps only the blocked session's own rail
  line (never a shared container above it, which an idle blocked session — drawing no mark — once reached
  by climbing to any ancestor holding a mark, blinking every project folder and padlock in the rail), and
  the pulse lights only that row's lead icon and its mark, never its access, opens-in or menu icons. The
  focused session's header mark is stamped by the same bound, so another session's rail mark never lights.
- No toast for the session whose chat is focused: the focused session is read from the page route (the
  address's first segment is the root workspace, never the session), reacts to navigating there, and
  dismisses that session's alerts instead of letting them surface later.

### Changed

- Renamed `angel.pulse` → `pirome.pulse`. Preferences start at their defaults under the new keys.

## [0.1.0]

### Added

- First version: blocked sessions pulse in the rail, toasts by the Inbox that shrink away when ignored, an
  optional browser notification while hidden, and per-person preferences (blocked on by default; finished
  alerts and browser notifications opt-in).
