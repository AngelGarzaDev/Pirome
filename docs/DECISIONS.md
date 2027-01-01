# Decisions

Departures from Roam's way, and other recorded choices, with the reason
and date (see AGENTS.md, Decisions rule 3).

## 2026-12-25 — Quickstart gets named volumes; production files unchanged

**Choice:** `deploy/pi-roam/compose.quickstart.yaml` (new) keeps its
data in a Docker named volume, `pi_roam_quickstart_data`, created by
Compose on first start — no host folder, no `PI_ROAM_HOST_DIR`, no
`.env` needed to start. The existing variants are unchanged:
`compose.yaml` (Caddy) and `compose.prod-npm.yaml` (NPM) still bind-mount
`PI_ROAM_HOST_DIR`, exactly as before.

**Reason:** the owner asked for a low-friction getting started (named
volume instead of defining bind mounts), and then that production
must not move: **production follows `compose.prod-npm.yaml`**, so that file
must not be modified for the quickstart experiment. The bind mount
makes every new user create an absolute host folder, `chown` it to
uid 1000, and set an env var correctly before the first `up` — three
host-side steps, each a common failure, before Pi Roam itself is even
built. A named volume needs none of that: the image already owns
`/data` as uid 1000, and Docker seeds a fresh volume with the image
directory's ownership, so the container can write immediately.
A separate quickstart file (its own project name and volume) keeps
that frictionless path completely away from production: quickstart
data never collides with, or masquerades as, the production Pi.

**Tradeoffs accepted:** quickstart data is Docker-managed storage,
not a plain host folder — backups/restores are `tar` through a helper
container (documented in `deploy/pi-roam/README.md`), and moving
between quickstart and the front-door variants is a deliberate data
migration, not a file swap. The two storage stories (bind mount for
production variants, named volume for quickstart) coexist until
production itself one day migrates on purpose.

## 2026-12-30 — Remove `pirome.hands-free`; voice is provided externally

**Choice:** delete `plugins/hands-free/` (and its audit in `docs/audits/`)
from this repository. Voice conversations are provided by the external
`mark.voice` plugin (github.com/markdlabrecque/pi-voice-mode 0.2.0) over
Earendil's `earendil-works/sts-server`, neither of which lives in this repo.
The GitHub plugin's one coupling to hands-free — its push-approval buttons
growing large while hands-free mode was on, keyed by that plugin's browser
storage key/event — is removed with it; the buttons are ordinary-sized
again, and a person's tap still decides, never a voice.

**Reason:** the owner found hands-free too clunky in use and judged it a
reinvention of the wheel: it hand-rolled clip capture, endpointing/VAD,
barge-in, and chunked read-aloud against operator-configured
OpenAI-compatible speech endpoints, while `mark.voice` already provides a
streaming voice call with talk-over handling over a dedicated local speech
service. Keeping our own implementation meant maintaining that whole loop
for a worse result.

**Tradeoffs accepted:**

- Things hands-free bundled beyond the call go with it: the conversation-only
  transcript filter, and the large approval buttons (above). `mark.voice`
  exposes no mode signal for another plugin to react to, so that coupling
  cannot be re-pointed at it; if a future upstream exposes one, the sizing
  can return against that.
- Data the plugin owned is orphaned, as with any removed plugin: its Speech
  settings thing (`pirome.hands-free.speech`, holding only endpoint settings
  and an environment-reference key name), its dictated-turn transcript
  entries, and the `pirome.hands-free:on` browser key are simply no longer
  read. Nothing is migrated; the settings do not transfer to `mark.voice`,
  which reads sts-server's own `.env` instead.
- Approvals keep requiring a physical tap during a `mark.voice` call; the
  call itself never answers a consent request.
