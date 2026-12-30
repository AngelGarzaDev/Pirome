# Pirome

An opinionated Docker stack for [Pi Roam](https://pi.dev) — a pinned Pi Roam
release in a hardened container, behind a front door you choose — plus a small
set of plugins ported from Pi Durable Web and built Roam's way.

Pi Roam itself is never modified. Everything Pirome adds is either deployment
configuration around it or a plugin (`pirome.*`) that any Roam user can turn off
on its own. The rules for how features are chosen and built live in
[AGENTS.md](AGENTS.md); the port plan is [docs/PLAN.md](docs/PLAN.md).

## What's inside

| Part | What it is |
|---|---|
| [`deploy/pi-roam/`](deploy/pi-roam/) | The production stack. Two variants of the same data folder: **Caddy** in front (automatic HTTPS on your domain, Pi Roam loopback-only behind it), or **Nginx Proxy Manager** in front (single container with embedded forwarder + LAN proxy; use it when NPM already owns ports 80/443) — plus `compose.quickstart.yaml`, a separate zero-setup first-install file (named-volume data, loopback only) that is not production. |
| [`plugins/github/`](plugins/github/) | **Zero-trust GitHub access.** Credentials live in Pi's encrypted vault and are resolved only inside server-side code, for one request at a time — agents, workers, and bash hold **zero standing privilege** and can neither read nor exfiltrate a token. Least-privilege by construction: each credential serves only its paired repositories (fail-closed — no pairing, no access, never a fallback to another repo's token), each tool call re-checks the Use tick, pushes are fast-forward-only and need a person's approval of the exact commits/files, and the token travels only as an injected header to `github.com` over HTTPS — never in a URL, on a command line, in a file, or in a log, with errors redacted. Verify explicitly, trust nothing by default. |
| [`plugins/hands-free/`](plugins/hands-free/) | **Hands-free coding by voice:** dictation in, replies read aloud (automatically while hands-free is on), a conversation-only transcript, and GitHub's push approvals growing large buttons while it is on — actions needing consent still require a person's tap, never a voice command. Absorbs the former Voice and Show filter plugins. |
| [`plugins/dockhand-approvals/`](plugins/dockhand-approvals/) | **Dockhand approvals.** A per-action approval gate for Dockhand MCP write tools, adapted from Pi Roam's approvals recipe: a rules thing (Admin-editable, optionally per environment) decides allow/ask/deny per tool, and an ask parks the call until a person answers yes or no on its card or in the Inbox. Read tools pass untouched; the plugin never widens MCP registration — re-admitting the built-in write tools stays Angel's `MCP_TOOLS_ALLOW` change server-side. |
| [`plugins/pulse/`](plugins/pulse/) | **Pulse.** Stronger alerts for sessions waiting on you: a blocked session's icon pulses in the rail instead of spinning, and a new request to you arrives as a toast by the Inbox and, if you allow it, a browser notification. |
| [`plugins/schedules/`](plugins/schedules/) | **Schedules.** Scheduled prompts for a session: one-shot, interval and cron jobs that deliver a prompt to the session's agent at the due time, even when nobody is watching. Jobs are things living in the session they fire in. |

Pi Roam is pinned (`package.json`: `@earendil-works/pi-roam` 1.12.0). Bump
`PI_ROAM_VERSION` in `.env` to upgrade; set it back to roll back (back up your
data folder first).

## Quick start

The full, careful guide — first sign-in, the quickstart, both front-door
variants, backups, and the warnings that matter — is
[`deploy/pi-roam/README.md`](deploy/pi-roam/README.md).

**Fastest way in (new install):** the quickstart file needs nothing set
up first — no domain, no host folder, no `.env`:

```sh
cd deploy/pi-roam
docker compose -f compose.quickstart.yaml up -d --build
```

One container, loopback-only, data in a Docker named volume Compose
creates for you (`pi_roam_quickstart_data`). Open
`http://127.0.0.1:8799` on the machine, copy the one-time owner link
from the logs, sign in. (Production follows `compose.prod-npm.yaml` and is
a separate Pi with separate data — quickstart does not continue it;
see the deploy README.)

The production shape of it, for either front-door variant:

1. Create the folder Pi Roam will live in (everything, vault keys included,
   stays in one host folder you choose):

   ```sh
   sudo mkdir -p /srv/pi-roam/pi-roam
   sudo chown -R 1000:1000 /srv/pi-roam/pi-roam
   sudo chmod 0700 /srv/pi-roam/pi-roam
   ```

2. Configure `.env` next to the compose file (see
   [`deploy/pi-roam/.env.example`](deploy/pi-roam/.env.example)):

   - `PI_ROAM_HOST_DIR` — **required, both variants**: the absolute host
     folder above.
   - `PI_ROAM_DOMAIN` — required for the **Caddy** variant (your domain,
     with DNS pointing at this machine). The NPM variant needs no domain
     here; yours lives in NPM.

3. Start it:

   ```sh
   cd deploy/pi-roam
   docker compose up -d --build            # Caddy variant
   docker compose -f compose.prod-npm.yaml up -d --build   # NPM variant
   ```

4. **First sign-in:** Pi Roam only listens on its own loopback, so the stack
   provides a localhost ladder (`http://127.0.0.1:8799` on this machine).
   Copy the one-time owner link from Pi Roam's logs, open it via the ladder,
   sign in, then add your domain inside Pi Roam
   (Settings → Public address). Details and edge cases are in the deploy
   README — read its security notes before exposing anything.

## Security notes (the short version)

- Pi Roam has **no reachable port of its own**: only the front door (Caddy,
  or NPM via the embedded forwarder) and the loopback ladder can reach it.
  The container runs read-only, as uid 1000, with all capabilities dropped
  and `no-new-privileges`.
- The **NPM variant's LAN address is plain `http://`** and unencrypted —
  owner links, sign-in, and everything viewed travel in cleartext there.
  Use it only on a network you fully trust (or set `PI_ROAM_LAN_BIND` to
  loopback), and treat your `https://` domain as the everyday address.
- A sign-in token is still required everywhere; tokens are single-purpose
  and owner links are one-time.

## Configuration

All of it is environment in `deploy/pi-roam/.env` (see the example file for
the annotated list):

| Variable | Needed for | Purpose |
|---|---|---|
| `PI_ROAM_HOST_DIR` | both | Absolute host folder holding all Pi Roam data (bind-mounted; no Docker-managed volumes). |
| `PI_ROAM_DOMAIN` | Caddy variant | Your Pi Roam domain; Caddy obtains its certificate automatically. |
| `NPM_NETWORK` | NPM variant | The dedicated Docker network NPM and Pi Roam meet on (created for you; leave unset for the default). |
| `PI_ROAM_LAN_BIND` | NPM variant | Interface the plain-HTTP LAN address binds to (default: all IPv4 — trusted networks only). |
| `PI_ROAM_VERSION` | both | Exact Pi Roam release to build (default `1.12.0`). |
| `PI_ROAM_PORT` | both | Pi Roam's port inside the container (default `8799`). |
| `TZ` | both | Time zone for logs and timestamps. |

## Plugins

Plugins live one per folder under `plugins/`, named `pirome.<name>`, each doing
one job so it can be turned off alone. They are ordinary Pi Roam plugins built
on its public `@earendil-works/pi-roam/v1` API; install them into any Pi with
`pi-roam plugin install <folder>` or Add plugin. See each plugin's README for
what it adds and how people use it.

## Development

```sh
npm ci                  # Pi Roam (pinned) + tooling
npm run check           # tsc, Biome, and pi-roam plugin check over every plugin
npm test                # server tests for all plugins
npm run test:page       # page tests for all plugins
npm run verify          # all of the above
```

How features are picked and built — use what Roam has, prefer Roam's way,
depart only for a recorded reason, never modify Roam — is in
[AGENTS.md](AGENTS.md), and the feature-by-feature plan is
[docs/PLAN.md](docs/PLAN.md).

## License

MIT — see [LICENSE](LICENSE). Pi Roam itself is by Earendil Inc.; this
repository's deployment stack and plugins are the opinionated layer around it.
