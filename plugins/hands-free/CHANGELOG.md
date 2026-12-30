## [Unreleased]

### Fixed

- Best-practices cleanup (Pi Roam 1.11.0): speech fetches abort on stop/unmount instead of running to the
  server timeout; the transcript filter cancels its queued frame, stops watching while off, and is refcounted
  across panes on one conversation; every person-read text comes from the catalog (English unchanged, German
  added); `setSettings` refusals are coded with a person message; the speech routes type their context,
  combine the caller's abort with the timeout, and bound upstream replies before reading them; the settings
  form draws on the kit's rows with read-only honoured; `speech-client.ts` split into `own.ts`,
  `own.server.ts` and `vad.ts`; the mode storage key/event are exported from the contract for GitHub's buttons.

### Added

- Barge-in: talk over a reply being read aloud and it pauses, your speech becoming the next turn
  instead of being dropped while the reply plays. Detection is adaptive (speech must clear the echo
  floor measured during playback, sustained ~300 ms) and armed only when the browser confirms echo
  cancellation actually applied to the mic track, so the speakers' own voice cannot self-interrupt.
  The pause is tentative: if the barged speech transcribes to nothing, is discarded as a blip, or
  fails transcription, the held reply resumes instead of staying stopped.
- Dictated turns now tell the agent hands-free is on: each auto-sent turn goes to the agent as the
  person's own input with a short note appended to its text (drawn as the person's ordinary message;
  the note itself is never shown) asking the agent to shape only its reply to that message for the
  ear — concise and plain, no code blocks, tables or long lists unless asked — and to change nothing
  about how it works in between, and to ask the person to repeat themselves when speech-recognition
  garbling makes a turn too hard to interpret confidently. If that send fails, the words wait in the
  composer for a manual send.
  Turns typed while hands-free is on, and a manually stopped segment sent by hand, go without the note.

- Browser audio DSP on the mic: capture now asks the browser for echo cancellation, noise
  suppression, and automatic gain control (plus mono), so read-aloud playback does not leak into the
  mic, fans and room hum are removed, and quiet speech is leveled before it reaches the recorder and
  the silence detector. Preferences only — a browser or device that cannot honour a constraint steps
  down to plainer audio and still opens the mic.
- Turn-based dictation: while hands-free is on, the mic listens continuously and a loudness detector
  ends each utterance at the pause in speech, so segments transcribe and land at the cursor with no
  Stop tap (Stop now ends listening manually, transcribing the current stretch first). Capture is
  dropped while a reply is being read aloud, so turns take turns; listening resumes when it ends. In a
  browser with no `AudioContext` there is no detector and Stop ends segments as before. A segment
  the detector ends is sent as the turn automatically; a manually stopped segment still just inserts.

### Fixed

- Barging in early could again let the previous reply play: the overtaken check sampled the
  working line only when the segment ended, but the previous run often finishes while the person
  is still talking, taking its working line with it. The check now also samples when speech
  starts (captured at enqueue time), and when a barged turn lands it drops an overtaken reply
  that already started playing during the speech.
- Ordinary dictated turns sometimes had their own reply silently suppressed: the overtaken-reply
  check ran when the send returned, by which time the turn's own run had usually started, so its
  working line made the check fire. The check now runs when the segment ends, before anything is
  sent — a working line then can only belong to the previous turn's run.
- Long replies sat silent for ~10 s before their first audio: read-aloud chunks were synthesized
  whole at up to 800 characters, and synthesis runs about 13 ms per character, so the first chunk
  alone took ten seconds (short replies felt instant, which read as inconsistency). Chunks are now
  at most 300 characters (~3 s to first audio) and the playback loop keeps two chunks synthesizing
  ahead instead of one, so a single slow chunk no longer stalls the voice.
- Barging in while the agent was still generating the previous reply let that reply start playing
  anyway (and overlap the next one): the new turn queued behind the run, the overtaken answer then
  read aloud over it. A dictated turn sent while the agent is working now suppresses that in-progress
  reply when it lands, and read-aloud is serialized — one foot plays at a time, in arrival order.
- Barging in returned a transcription error: the recovered segment was buffered only from when
  playback began, mid-recorder, so it reached the speech service without its container header and
  undecodable. The buffer now mirrors the segment from the recorder's first slice.
- Barge-in did not fire while a reply clip was still being generated: stopping aborted only the
  latest speech fetch (the prefetch overwrote its controller), so the in-flight generation ran on,
  and speech barged in during generation was dropped with the other playback slices. Stop now aborts
  every in-flight speech fetch, and mic slices are buffered (header-first, capped) while a reply
  loads or plays so barged speech survives as the next turn.
- Read-aloud went silent between chunks: each clip was fetched only after the previous one ended, so
  a slow (or cold) speech service left a generation-length gap that read as the reading having
  stopped. The next chunk now fetches while the current clip plays, so clips follow back to back.
- Hands-free stayed on when navigating to another session: it was scoped by conversation, but every
  session's main conversation carries the same key, so a session switch never read as a navigation.
  It is now scoped by session — clicking to another session (or a fresh page load straight into one)
  turns hands-free off and forgets it, via the owning-session tag stored beside the mode.
- Every turn produced two responses whose read-aloud clips played over each other: the hands-free
  note, steered into the run as a separate plugin input, earned a second (empty) answer of its own,
  and both answers were read aloud at once. The note now rides inside the dictated turn itself, so
  there is one input and one answer per turn.
- Hands-free turned itself off after the first message of a new session: the conversation-less
  composer counted as a session for navigation, so mounting for the conversation that first message
  created read as navigating away and cleared the mode. Only a mount for a different real conversation
  counts as navigation now.
- Read-aloud audio fetched fine but would not play: the page CSP's `media-src` blocked the blob URL
  the fetched bytes play from (Firefox rejects it with NotSupportedError). The plugin now contributes
  `media-src blob:` to the page CSP, as the Files viewer does for its pictures.
- Replies were never read aloud: the answer foot mounts only once an answer is finished, with
  `arrived` already true, so watching for its false-to-true transition never fired. A foot mounting
  into an already hands-free session now reads its just-arrived answer once; historical answers and
  answers present when hands-free is turned on stay silent.
- The filter hid a going run's live line too, so the transcript's bottom showed no "Working…" text or comet
  while the agent worked — a blank bottom with no sign anything was happening. The live line (its working
  comet drawn only while the run goes on) now stays visible while hands-free is on; its settled summary hides
  again like every other finished work row.
- Detector-completed turns were transcribed and inserted but never sent: the agent received nothing
  until the composer was submitted by hand. A detector-ended segment now submits the composer (the
  composer's own submit action) as the turn.
- Turn-based segments arrived at the speech service undecodable: shedding idle audio trimmed slices
  from the front of a running recorder, stripping the container header (WebM/MP4/Ogg) the service's
  decoder needs. Idle stretch is now shed by rotating to a fresh recorder instead of trimming, and a
  segment is only ever its own recorder's slices from the first.
- Hands-free is now scoped to its session: navigating to another session turns it off and forgets it
  (storage and resume cleared), so coming back starts off — superseding the earlier resume-across-
  switches behavior. Remounting within the same session (a tab reload, a replayed mount) still resumes
  listening (one mic per page; a second pane says so instead of opening another). A fresh tab still
  waits for a tap on Dictate.
- Dictation and read-aloud never reached the speech routes: the page fetched them with a plain `fetch`,
  which carries no sign-in, so Roam answered 401 at admission before any route ran. The page now sends its
  sign-in token as a bearer token on both fetches (as the sign-in plugin's own sign-out does).
- Dictation failures said only "Transcription failed — please try again." Speech failures are now logged
  on the server and answered with their reason: a service that cannot be reached, takes too long, or
  answers an error (its own message included) now says so in the page, as does a missing API-key
  environment variable. Read-aloud failures likewise.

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
