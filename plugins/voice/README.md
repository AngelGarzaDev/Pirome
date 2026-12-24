# Voice

Talk instead of typing, and listen to replies.

## What it does

- **Dictate** — a Dictate button sits beside Send in the composer. Click it,
  speak, click Stop, and your words appear at the cursor, ready to edit or
  send. Recording happens in your browser; nothing is sent until you stop.
- **Listen** — every reply gets a Listen button. Click it and the reply is
  read aloud in chunks. Click Stop (or Retry if something failed) to end or
  restart it.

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
  never shown in the page, in settings, or in logs. A key sent to an http:// service URL travels in plain text on your network — use https:// service URLs.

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
- Only signed-in people can dictate or listen. Turning this plugin off in
  Plugins settings removes both buttons and stops the speech routes.
