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
