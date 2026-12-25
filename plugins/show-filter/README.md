# Show filter

A per-chat **Show** switch for the transcript — Everything, Conversation, or Problems —
like the one in Pi Durable Web. It sits under the composer (a session-frame header item is not drawn in the standalone
session view, so the switch would never appear there) and remembers its choice
per chat (in this browser profile), so each chat opens in the view you left it in.

- **Everything** shows every row.
- **Conversation** shows only what was said: your messages and the answers.
- **Problems** shows only rows that went wrong: failed calls, failed loads and failures.

Thinking, tool work, compaction markers and plugin entries count as work: shown in
Everything, hidden in the other two modes (failed work still shows under Problems).

Turn the plugin off and the switch goes away and every row comes back.
