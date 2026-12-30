# Hands-free

Develop by voice, eyes-free: talk instead of typing, listen to replies, and
see only the conversation while you're away from the screen.

This plugin absorbs the former **Voice** (dictation + read-aloud) and **Show
filter** (transcript filtering) plugins and keeps only what a hands-free
coding experience needs. Everything else — the three-way Show switch and
per-answer Listen buttons — is gone.

## What it does

- **Hands-free toggle** — a pill button beside Send, where Dictate used to sit. Tap
  it on and, in that same tap, the microphone begins listening:
  - the transcript hides everything but the conversation (your messages and
    the answers); thinking, tool work, and markers disappear until you tap
    it off — except the live working line at the bottom ("Working…" with its
    comet, and the going run's current step), which stays while the run goes
    on so a glance shows the agent is working, and hides again once it settles,
    and except a card asking for your answer (a question, an approval): the
    run is parked on your tap, so hiding it would hide the point of being away;
  - each finished answer is read aloud automatically, once — unless you already dictated over it
    while it was still being generated, in which case it stands down silently; answers never play
    over each other.
  Speak, and when you stop (a pause of about a second), your words are
  transcribed and sent as your turn automatically — no need to tap Stop.
  Keep speaking for the next stretch; it lands as its own segment. There is
  no Listen button on replies in either mode —
  automatic read-aloud while hands-free is on is the only way replies are
  spoken. Tap hands-free off and the full transcript comes back, listening
  stops, and any reply being read aloud stops. The choice is remembered in
  this browser, tagged with the session it was turned on in: mounting another
  session — clicking to it, or a fresh page load straight into it — turns it
  off and forgets it, so coming back starts off. Reloading the tab in the
  same session resumes it; a fresh tab waits for a tap on Dictate.
- **Dictate** — while hands-free is on, a Dictate button sits beside the
  toggle: it reads **Stop** while listening. Listening starts on the
  hands-free tap itself. A detector in the page watches the loudness: when
  you finish speaking and pause, that stretch is transcribed and sent as
  your turn, and listening continues for
  the next stretch. Tap Stop only to end listening manually: it transcribes
  the current stretch and inserts it at the cursor — a manually stopped
  stretch is never sent as a turn on its own. While a reply is being read aloud, captured
  audio is dropped — the turns take turns — and listening resumes when the
  reply ends, with one exception: talk over the reply — even while its next
  clip is still being generated — and it pauses (barge-in), generation included,
  and what you said becomes the following turn. The pause is tentative: if what
  you said turns out to be noise (it transcribes to nothing, or is discarded as
  a blip), the reply resumes where it left off instead of staying stopped.
  Detection is adaptive — it measures the speakers' own level during playback
  and requires your speech well above it — and barge-in only arms when the
  browser confirms echo cancellation actually applied to the mic, so the reply's
  own voice can never trigger it; where that cannot be confirmed, plain
  turn-taking stays. Each dictated turn that is sent also tells the agent hands-free
  is on: the turn goes to the agent with a short note appended to its text
  (never shown in the transcript — the turn draws as your ordinary message,
  words only), asking it to shape only its reply to that message for the
  ear — concise, plain, no code blocks or long lists unless asked — and to
  change nothing about how it works in between. If sending the turn that way
  fails, its words wait in the composer for a manual send instead. Recording happens in your browser, and the capture asks the
  browser for its own audio cleaning first — echo cancellation (so replies
  playing aloud do not leak back into the mic), noise suppression (fans
  and room hum), and automatic gain (quiet or distant speech brought up to
  a steady level). A device that cannot honour one of those simply opens
  the mic with less; a stretch is sent only when you stop speaking. While hands-free is off there is no Dictate
  button at all — typing is manual, by design: no in-between.
- **Big approve/deny buttons** — actions that require a person's consent
  keep requiring a **physical tap**, never a voice command. While hands-free
  is on, the GitHub plugin's push-approval form (drawn by that plugin, which
  reads this plugin's mode) grows large buttons: min-height touch targets,
  one tap to approve the exact commits shown, one to deny.

## Set it up

Open **Settings → Speech** and fill in the speech services you want Pi Roam
to use. They should speak the OpenAI-compatible speech APIs: a
speech-to-text endpoint for transcriptions and a text-to-speech endpoint
for speech. OpenAI works, and so do compatible local services.

- Speech-to-text URL and model (for example the OpenAI base URL and the
  whisper-1 model)
- Text-to-speech URL, model, and voice
- API key environment reference — never paste the key itself here. Type
  only a reference such as $MY_SPEECH_KEY, and set that variable on the
  machine running Pi Roam (for example export MY_SPEECH_KEY=... in the
  environment that starts Pi Roam). The key stays on the server and is
  never shown in the page, in settings, or in logs. A key sent to an
  http:// service URL travels in plain text on your network — use https://
  service URLs.

If a field is left empty, that half stays off; trying to dictate (or to hear
a reply) then surfaces a "set up speech services first" message after the
attempt.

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
- Hands-free belongs to the session it was turned on in: navigating to
  another session turns it off and forgets it (coming back starts off), and
  flipping it is a tap on the toggle beside Send.
- One mic per page: a second pane on the same session shares hands-free; if
  one pane is already listening, the other says so instead of opening a
  second microphone.
- Approvals are never voice-granted. A noisy street cannot approve a push;
  only a person's tap on the large Approve/Deny buttons can.
- Only signed-in people can dictate or hear replies read aloud. Turning this
  plugin off in Plugins settings removes the toggle, the buttons, and the
  speech routes.

## Migrating from Voice / Show filter

Settings live on the Speech thing (`pirome.hands-free.speech`); a Pi that had
`angel.voice` keeps its old settings thing but reads the new plugin's own —
re-enter them under Settings → Speech once. The Show filter's per-chat
choices do not carry over: hands-free is on/off for the browser.
