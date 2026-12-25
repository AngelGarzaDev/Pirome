# Hands-free

Develop by voice, eyes-free: talk instead of typing, listen to replies, and
see only the conversation while you're away from the screen.

This plugin absorbs the former **Voice** (dictation + read-aloud) and **Show
filter** (transcript filtering) plugins and keeps only what a hands-free
coding experience needs. Everything else — the three-way Show switch, the
standalone Listen buttons as the primary path — is gone.

## What it does

- **Hands-free toggle** — a pill button beside Send, where Dictate used to sit. Tap it on and:
  - the transcript hides everything but the conversation (your messages and
    the answers); thinking, tool work, and markers disappear until you tap
    it off;
  - each finished answer is read aloud automatically, once.
  Tap it off and the full transcript comes back. The choice is remembered in
  this browser, for every chat.
- **Dictate** — while hands-free is on, a Dictate button sits beside the
  toggle: speak, stop, and your words appear at the cursor ready to edit or
  send. Recording happens in your browser; nothing is sent until you stop.
  While hands-free is off there is no Dictate button at all — typing is
  manual, by design: no in-between.
- **Listen** — every reply also keeps its Listen/Stop button for reading it
  aloud on demand, in chunks.
- **Big approve/deny buttons** — actions that require a person's consent
  (the GitHub plugin's push approval) keep requiring a **physical tap**,
  never a voice command, but the buttons are large enough to hit without
  looking closely: min-height touch targets, one tap to approve the exact
  commits shown, one to deny.

## Set it up

Open **Settings → Speech** and fill in the speech services you want Pi Roam
to use. They should speak the OpenAI-compatible speech APIs: a
speech-to-text endpoint for transcriptions and a text-to-speech endpoint
for speech. OpenAI works, and so do compatible local services.

- Speech-to-text URL and model (for example the OpenAI base URL and the
  whisper-1 model)
- Text-to-speech URL, model, and voice
- API key, stored in Pi’s vault. Type the key, press Store; it is never
  shown again — the settings face only says whether one is stored, and
  Remove clears it. (A legacy environment reference in the old settings
  document still resolves as a fallback, and a keyless local service needs
  nothing.) A key sent to an http:// service URL travels in plain text on
  your network — use https:// service URLs.

If a field is left empty, that half stays off and the button tells you to
set up speech services first.

## Good to know

- The microphone only works on a secure page: localhost or https. Your
  normal domain through Nginx Proxy Manager is fine. A plain http LAN
  address will refuse the mic — use the domain, localhost, or an SSH tunnel
  for dictation.
- Firefox works: dictation records a short clip in the browser and sends
  the recording for transcription. No browser speech recognition is used.
- Limits: a dictated clip can be at most 25 MB, and replies are read aloud
  in chunks of at most 800 characters (code blocks are read as the word
  "code").
- Hands-free is a posture, not a chat setting: it is remembered in this
  browser across chats, and flipping it is a tap on the toggle beside Send.
- Approvals are never voice-granted. A noisy street cannot approve a push;
  only a person's tap on the large Approve/Deny buttons can.
- Only signed-in people can dictate or listen. Turning this plugin off in
  Plugins settings removes the toggle, the buttons, and the speech routes.

## Migrating from Voice / Show filter

Settings live on the Speech thing (`pirome.hands-free.speech`); a Pi that had
`angel.voice` keeps its old settings thing but reads the new plugin's own —
re-enter them under Settings → Speech once. The Show filter's per-chat
choices do not carry over: hands-free is on/off for the browser.
