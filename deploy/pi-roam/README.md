# Pi Roam in Docker — production stack

The default stack is two containers: **Caddy** is the front door (your
domain, automatic HTTPS) and **Pi Roam** sits behind it on loopback. In
the Nginx Proxy Manager variant there is just **one container** — Pi
Roam with its forwarder and LAN proxy embedded inside it: NPM is
the front door, the embedded forwarder answers pi-roam:8797 on the joined network,
and the embedded LAN proxy is published on this machine's IPv4 interfaces by
default — that LAN address is plain, unencrypted `http://` (see the
security warning there).

If this machine already runs **Nginx Proxy Manager** with SSL (ports 80/443
taken), use `compose.prod-npm.yaml` instead — your proxy becomes the front door
and there is no Caddy front door (a small Caddy process still runs
inside Pi Roam's own container as the LAN proxy, alongside a tiny TCP
forwarder for NPM — one container in total). See "Using Nginx Proxy Manager instead" below;
everything else in this guide (first sign-in ladder, backups, warnings)
applies the same. Everything
Pi Roam saves — including the keys that decrypt its secrets — lives in one
host folder **you** choose (`PI_ROAM_HOST_DIR`, below), bind-mounted into
the container. You create that folder once; Pi Roam creates everything
inside it on first start.

One wrinkle, in plain terms: this stack runs Pi Roam (1.12.0) on its own
machine's loopback address only — the entrypoint passes no `--host` option, so
nothing but the proxies below can dial it — and it refuses a web address until
that address has been added inside Pi Roam itself. So the stack does two
things to make that workable, both automatically:

- Caddy — or, in the Nginx Proxy Manager variant, a tiny TCP forwarder
  embedded in Pi Roam's own container —
  reaches Pi Roam over loopback and passes your domain through untouched.
- A **localhost ladder** (`http://127.0.0.1:8799` on this machine only) lets
  you do the very first sign-in before your domain is added. In the Caddy
  variant it is bound to this machine's loopback, so nobody on the network
  can reach it; in the NPM variant the same doorway is also published on
  the LAN address (below), so you can sign in from your own computer. A
  sign-in token is still required there, same as everywhere else.

## Quickstart (new install: nothing to set up)

New to Pirome — or just trying it out? Use `compose.quickstart.yaml`
instead of the variants below:

```sh
cd deploy/pi-roam
docker compose -f compose.quickstart.yaml up -d --build
```

That is the whole setup: no domain, no DNS, no host folder to create
or `chown`, and no `.env` needed for the first start. Quickstart is
the single-container shape (Pi Roam plus its embedded proxy,
supervised together) with two deliberate differences from the
variants below:

- **Data in a Docker named volume** (`pi_roam_quickstart_data`),
  created by Compose on first start and seeded with the image's
  uid-1000-owned `/data` — so there is no
  `sudo mkdir`/`chown` step and no `PI_ROAM_HOST_DIR` to set. The
  volume survives `docker compose down` and rebuilds. Back it up as
  a `tar` archive (see "Quickstart backups" under Backups below) —
  it is Docker-managed storage, not a plain host folder.
- **Loopback only.** The one published door is the ladder on this
  machine (`http://127.0.0.1:8799`): do the first sign-in there (see
  "Quickstart first sign-in" below), then add your domain in
  Settings → Public address. There is no LAN address and no
  front-door domain in this variant — when you want those, move to
  the Caddy or NPM variant below and migrate deliberately (Backups).

> **Production note:** the owner's production Pi follows
> `compose.prod-npm.yaml` — that file is the production configuration.
> Quickstart is a *separate, fresh* Pi with its own volume: starting
> it on the production machine does **not** continue production,
> and production's data (in its `PI_ROAM_HOST_DIR` host folder) is
> untouched by it. Don't point quickstart at production, and don't
> "upgrade" production by swapping in this file.

### Quickstart first sign-in

Same ladder ritual as the variants below, minus the domain steps:

1. `docker compose -f compose.quickstart.yaml logs pi-roam` — copy the
   one-time owner link from the start-up line. Treat it like a
   password.
2. Open it **on this machine** (`http://127.0.0.1:8799` in a browser
   on the server, or an SSH tunnel:
   `ssh -L 8799:127.0.0.1:8799 your-server`, then open the link
   locally). If it has expired, restart the stack to print a fresh
   one: `docker compose -f compose.quickstart.yaml restart`
   (safe alone — one container is the whole quickstart).
3. Sign in, add your model providers in the UI as usual. (No API
   keys go in any file here — Pi Roam keeps them encrypted in its
   volume.)
4. To reach it from other devices, add your domain under
   **Settings → Public address** — or move to the Caddy/NPM variant
   below for a front door (a migration, see Backups: quickstart data
   does not follow automatically).

## Using Nginx Proxy Manager instead (ports 80/443 already taken)

> **Production note:** this file — `compose.prod-npm.yaml` — is the one the
> owner's production Pi follows. Treat changes to it as production
> changes. (The quickstart file above is separate and is not
> production.)


Skip the Caddy front door with the bundled variant file `compose.prod-npm.yaml`. Your
NPM keeps doing HTTPS; Pi Roam's single container also runs one small TCP
forwarder so NPM can reach it (Pi Roam itself still only listens on its
own loopback; the embedded forwarder is NPM's door, and an embedded LAN
proxy in the same container serves
`http://127.0.0.1:<port>` on this machine and the LAN address). Because it
is all one container, restarting Pi Roam alone is always safe and
complete there. Your Pi Roam folder
is the same `PI_ROAM_HOST_DIR/pi-roam` in both variants, so if you ever
switch files, your Pi Roam data carries over — but stop one variant before
starting the other, and never run both at once: stop the old one with its
own file first
(`docker compose -f compose.yaml down` or `-f compose.prod-npm.yaml down`) and
check `ps -a` shows no orphaned sidecar before starting the other.

1. **Give NPM and Pi Roam a private meeting network.** Pi Roam joins a
   Docker network so NPM can forward to it by the name `pi-roam`.
   **Do not simply reuse NPM's usual shared network**
   (`nginx-proxy-manager_default`, where every proxied app normally lives):
   anyone who can dial `pi-roam:8797` there can fake a local request and
   bypass NPM's TLS and Pi Roam's domain list (sign-in is still required,
   but why open the door?). Instead, this stack's compose file creates a
   small dedicated network itself on first start (default name:
   `pi-roam`); you may pick a different name with `NPM_NETWORK` in
   `.env`/Dockhand's env editor. You attach NPM to it right after the
   first start (step 2). Find your NPM container's name in your Docker
   UI, or attach it in Dockhand's Networks settings. (In Dockhand,
   "Deploy from Git" with compose path `deploy/pi-roam/compose.prod-npm.yaml`
   works exactly like the Caddy one; no domain variable is needed for
   this variant.)
   (Already created a `pi-roam-npm` network by hand from an earlier
   version of this guide, and set `NPM_NETWORK=pi-roam-npm`? Before the
   next start, remove that setting — leave `NPM_NETWORK` unset so this
   stack creates its own `pi-roam` network, attach NPM to `pi-roam`
   (step 2), and disconnect/remove the old `pi-roam-npm` afterwards.
   Keeping the old setting makes Compose refuse the hand-created
   network. Advanced only: to deliberately use an existing network such
   as NPM's shared one, add `external: true` under `networks: pi:` in
   your local copy of `compose.prod-npm.yaml` and set `NPM_NETWORK` to that
   network's name — the warning above applies.) You do need
   `PI_ROAM_HOST_DIR` set too (same env place). And before starting,
   create its folder on the host — Dockhand's panel only sets the
   variable, it cannot create or `chown` host folders:

   ```sh
   sudo mkdir -p /srv/pi-roam/pi-roam   # your PI_ROAM_HOST_DIR + /pi-roam
   sudo chown -R 1000:1000 /srv/pi-roam/pi-roam
   sudo chmod 0700 /srv/pi-roam/pi-roam
   ```
2. **Start it, then attach NPM:** `docker compose -f compose.prod-npm.yaml up -d --build`
   — this creates the `pi-roam` network (or your `NPM_NETWORK` name).
   Then attach NPM to it:

   ```sh
   docker network connect pi-roam <your NPM container name>   # or your NPM_NETWORK name
   ```

   (Skip only if NPM is already on that network; in Dockhand you can attach
   it in the NPM container's Networks settings instead. Re-attach any time
   NPM's container is recreated — the attachment does not survive that.)
   Until NPM is attached, requests through NPM show **502** — expected.
   After that, NPM can resolve `pi-roam`. Later, `docker compose down`
   leaves the network in place while NPM is attached (a "Resource is
   still in use" warning is expected, not an error) — disconnect NPM
   first if you want the empty network removed too; leaving it is
   harmless and reused next time.
   **LAN address (on by default):** Pi Roam is also reachable at
   `http://<server LAN IP>:8799` (or your `PI_ROAM_PORT`). By default it is
   published on **all** of this server's IPv4 interfaces (home LAN, VPN and
   WAN alike, if present), so treat it as for your own private, trusted
   network only. **It is plain `http://` — unencrypted:** owner/invite
   links, sign-in, the session cookie and everything you view travel in
   cleartext, readable and modifiable by anyone who can watch that network
   path (shared Wi-Fi, a guest LAN, a compromised device…). A sign-in
   token is still required, but cleartext means a network watcher could
   steal one — use the LAN address only on a network you fully trust, and
   use your `https://` domain through NPM as the everyday address
   everywhere else. For the very first sign-in, copy the owner link from
   Pi Roam's logs and change only the host part — `127.0.0.1` → your
   server's LAN IP — keeping the path and fragment exactly as-is. Anyone
   who can reach that address can reach the sign-in page. To turn LAN
   access off, set `PI_ROAM_LAN_BIND=127.0.0.1` in `.env`/the Dockhand env
   editor (the loopback address on the server itself, and SSH tunnels,
   still work). Setting `PI_ROAM_LAN_BIND=<server LAN IP>` binds only that
   one interface — it does **not** protect you from other devices on that
   same LAN — and it also turns off `http://127.0.0.1:<port>` on the server
   itself and SSH-tunnel access (use the LAN address then, or set the bind
   back to `0.0.0.0`/`127.0.0.1` when you need the tunnel).
3. **Add a Proxy Host in NPM:** your domain (DNS pointing at this server, as
   usual), scheme `http`, Forward Hostname/IP `pi-roam`, Forward Port
   `8797`. On the SSL tab choose/request your certificate and turn on
   **Force SSL**. In the proxy host's Settings turn on **Websockets
   Support** — Pi Roam's live features need it. Leave "Block Common
   Exploits" off until first sign-in works; after that, turn it back on and
   check your domain still loads — if Pi Roam breaks with it on, leave it off.
4. **First sign-in:** use the LAN address from step 2 (owner link from
   Pi Roam's logs with only the host swapped to your server's LAN IP), or
   the ladder steps below (`http://127.0.0.1:<port>` on this machine, or
   through an SSH tunnel). Then add your domain in **Settings → Public
   address** for access from outside the LAN. Until you do, your domain
   through NPM shows Pi Roam's refusal (403) — expected; the LAN address
   works regardless. After that, `https://your-domain` through NPM is
   your everyday address on the internet, and the LAN address is your
   everyday address only on your own private home network (unencrypted
   `http://` — see the warning in step 2).

Two notes: NPM adds `X-Forwarded-*` headers, which is fine — Pi Roam admits
the domain path by your listed domain and treats it as the https origin; the
raw-TCP forwarder adds no such headers, and the LAN proxy strips
Caddy's forwarded headers and rewrites Host/Origin to loopback, which is
what Pi Roam needs to admit the LAN address as a local request. And
keep the joined network dedicated to NPM + Pi Roam: the forwarder answers
there, so **any container that can dial `pi-roam:8797` directly can fake the
ladder's local request** (a loopback Host header) and bypass NPM's TLS and
Pi Roam's domain list. It still needs a sign-in or owner/invite link token
for anything useful — treat those links as secrets — but do not hand that
dial tone to every app on a shared network.

## Before the first start (one-time)

*(Caddy variant steps. In the Nginx Proxy Manager variant, follow the
section above instead — your DNS, SSL and ports 80/443 are NPM's job.)*

1. **Pick the web address** — for example `pi.yourdomain.com` — and point its
   DNS at this server (an `A` record to its public IPv4 address; add `AAAA`
   too if it has public IPv6).
2. **Open ports 80 and 443** on this server/firewall/router to this machine.
   Caddy needs port 80 to prove the domain is yours and get the certificate.
   (Some home connections and ISPs block these ports or hide you behind
   CGNAT; then Let's Encrypt cannot verify the domain and HTTPS will not
   start — that is a connection problem, not a Pi Roam one.)
3. **Choose the host folder for the stack's files.** Everything lives
   under one absolute host path you pick, `PI_ROAM_HOST_DIR` (required in
   both variants — compose refuses to start without it). Create its
   `pi-roam` subfolder once, owned by the user Pi Roam runs as (uid 1000),
   so Pi Roam can write inside it:

   ```sh
   sudo mkdir -p /srv/pi-roam/pi-roam
   sudo chown -R 1000:1000 /srv/pi-roam/pi-roam
   sudo chmod 0700 /srv/pi-roam/pi-roam
   ```

   (Use your own absolute path instead of `/srv/pi-roam` — it must begin
   with `/`; a relative path would put the files inside this checkout.
   Pick a dedicated folder nothing else uses or syncs: `pi-roam/`,
   `caddy-data/` and `caddy-config/` will live inside it, and changing
   `PI_ROAM_HOST_DIR` later does not move existing files. Parent folders
   need execute permission for uid 1000 too — a private home folder owned
   by another user still blocks it; check with
   `namei -l /srv/pi-roam/pi-roam`.) In the Caddy
   variant, Docker creates `caddy-data/` and `caddy-config/` beside it on
   first start — Caddy runs as root in its container, so no `chown` is
   needed for those. If the `pi-roam` folder is owned by someone else, Pi
   Roam cannot write and its container keeps restarting.
4. **Put the addresses in `.env`** (in this folder; copy `.env.example` to
   `.env` if you don't have one — your `.env` stays local and is not
   committed): uncomment `PI_ROAM_DOMAIN=` and set your address, and set
   `PI_ROAM_HOST_DIR=` to the folder from step 3 (if you already have a
   `.env` from an earlier version of this stack, just add that line). In
   Dockhand, set both in the stack's environment panel instead of a
   `.env` file — but the folder creation in step 3 still belongs on the
   host terminal; Dockhand cannot create or `chown` host folders for you.
   The stack refuses to start while either is missing.

## Start it

```sh
cd deploy/pi-roam
docker compose up -d --build
```

That one command builds the Pi Roam image (pinned Node 26.15.1 + Pi Roam
1.12.0) and starts all containers (in the Nginx Proxy Manager variant use
`-f compose.prod-npm.yaml` — one container). They come back after reboots on their own.

## First sign-in

1. Look at Pi Roam's logs — in your Docker UI, or `docker compose logs pi-roam`.
   The start-up line contains your **owner link**. Treat it like a password:
   anyone with it can sign in as the owner.
2. Open that link **on this machine** — in a browser on the server itself, or
   from your own computer through an SSH tunnel to this machine
   (`ssh -L 8799:127.0.0.1:8799 your-server`, then open the link locally).
   The link points at `127.0.0.1` on purpose: that is the ladder, and it works
   before your domain is added. Use it promptly; if it has expired, make a
   fresh one from inside the container:

   ```sh
   docker compose exec pi-roam pi-roam status --dir /data/pi   # sanity check
   ```

   (A fresh owner link can also be printed by restarting the stack: the
   start-up log line always carries a new one. In the Caddy variant restart
   **all** containers — see the warning under Day to day; in the NPM
   variant the single `pi-roam` container is the whole stack.)
3. Once signed in, open **Settings → Public address** and add your domain.
   From then on, your domain works from any browser or phone, and invite
   links point at it. Your domain refusing you for the first minutes is
   Pi Roam by design, not a fault — it only admits addresses that have been
   added there.
4. From now on, just use `https://your-domain`. Add your model providers in
   the UI as usual. No API keys go in any file here — Pi Roam keeps them
   encrypted in its host folder.

The ladder stays afterwards as a way in from the machine itself (useful
if the domain or certificate ever breaks). In the Caddy variant it never
leaves the machine: `127.0.0.1` in the publish rule means other computers
cannot reach it. In the Nginx Proxy Manager variant,
`http://127.0.0.1:<port>` on the server reaches the same embedded LAN proxy, which
is published on all IPv4 interfaces by default, unencrypted
(`PI_ROAM_LAN_BIND` — see the warning in the NPM section and Security
choices).

## Day to day

*(Commands below are written for the Caddy variant. In the Nginx Proxy
Manager variant, use `docker compose -f compose.prod-npm.yaml …` in place of
every `docker compose …` — and note the restart warning below applies
only to the Caddy variant: the NPM variant is a single container whose
forwarder and LAN proxy live inside it, so restarting `pi-roam` alone
there is safe and complete.)*

| Job | How |
| --- | --- |
| Status | `docker compose ps` / `docker compose exec pi-roam pi-roam status --dir /data/pi` |
| Logs | `docker compose logs -f pi-roam` (also has the owner link — keep private) |
| Restart | `docker compose restart` — in the Caddy variant **always all containers together, never pi-roam alone** (see warning below); in the NPM variant the single `pi-roam` container is the whole stack, so restarting it alone is safe |
| Stop | `docker compose down` (your files stay in `PI_ROAM_HOST_DIR`) |
| Update | Set `PI_ROAM_VERSION=` in `.env` to the new exact release, back up first (below), then `docker compose up -d --build` |
| Plugin sources | At every start, `plugin-autosync.sh` fast-forwards each clean git checkout registered in `pi/plugin-sources/` to `origin/main` before the server loads it — merging to GitHub alone never updates the loaded copy, so this is what keeps reboots from resurrecting stale plugins. A dirty, diverged, or unreachable source is skipped with a loud log warning and loads as it stands (local edits are never stashed or reset). Set `PIROME_PLUGIN_AUTOSYNC=0` to opt out; `PIROME_PLUGIN_SYNC_BRANCH` overrides the branch |
| Roll back | Set `PI_ROAM_VERSION=` back to the previous release and rebuild. Check the release notes first: a newer Pi may have written data an older one cannot read — restore from backup if so. |

> ⚠️ **Caddy variant only: never restart (or let crash-restart) `pi-roam` on its own.** There, Caddy
> lives inside Pi Roam's network space; if Pi Roam's container restarts
> alone, it gets a new network space and Caddy is stranded in the old one —
> all containers look "running" while the site is dead. `docker compose
> restart` (all) is the safe move — always restart **all of them together** with the variant's own
> file, even after a crash. A plain `up -d` is not enough: if Docker already
> restarted pi-roam alone, the configuration looks converged and the
> stranded Caddy is never recreated.
> If the site is dead but all containers show running, restart them all.
> **This does not apply to the Nginx Proxy Manager variant:** there the
> forwarder and LAN proxy run inside the single `pi-roam` container
> (embedded, supervised by its entrypoint), so restarting or recreating
> that one container always recreates everything together — use its
> Start/Restart button or `docker compose -f compose.prod-npm.yaml restart`
> freely. (That variant used to run them as separate namespace-sharing
> containers; the stranding failure is exactly why it no longer does.)

## Backups — read this part

Back up the **`pi-roam` folder inside `PI_ROAM_HOST_DIR`** (your usual
folder-backup tooling), including the hidden `.pi.secrets-key-…` folders
beside `pi/` inside it. Those keys decrypt every secret Pi Roam has
saved; a backup without them cannot restore your sign-ins. The folder is
self-contained, so one backup really is the whole Pi.

Stop the stack while backing up so files are copied between writes:
`docker compose down`, back up, `docker compose up -d`.

To restore, do the reverse: with the stack stopped, copy the backup back
into place as root, `sudo chown -R 1000:1000 $PI_ROAM_HOST_DIR/pi-roam`
(your real path), check the hidden `.pi.secrets-key-…` folders are beside
`pi/`, then start.

Your backups contain your sign-ins and secrets — encrypt them.

Never delete the `.pi.secrets-key-…` folders from the folder. Deleting
the whole `pi-roam` folder on purpose is the only clean reset, and it
loses everything.

In the Caddy variant, also back up (or accept re-issuing) the `caddy-data/`
and `caddy-config/` folders beside `pi-roam/`: they hold the certificate
authority account and your
certificates. Losing them only means Caddy fetches a fresh certificate —
backing them up too avoids Let's Encrypt's duplicate-certificate limits if
restores happen often.

In the Nginx Proxy Manager variant there are no Caddy folders; your
certificates live in NPM's own storage — back those up with NPM, as usual.

Coming from the old Docker-managed volume? Stop the stack, set the folder
in your shell too (the `.env`/Dockhand value does not reach your shell),
then copy **including hidden folders** — a plain `cp -r …/*` would miss
the vault keys beside `pi/`:

```sh
PI_ROAM_HOST_DIR=/srv/pi-roam   # your actual value
sudo mkdir -p "$PI_ROAM_HOST_DIR/pi-roam"
sudo cp -a "$(docker volume inspect -f '{{.Mountpoint}}' pi_roam_data)/." "$PI_ROAM_HOST_DIR/pi-roam/"
sudo chown -R 1000:1000 "$PI_ROAM_HOST_DIR/pi-roam"
ls -a "$PI_ROAM_HOST_DIR/pi-roam"   # verify .pi.secrets-key-… sits beside pi/
```

Only when the keys are there: start the stack, check your sign-ins, then
remove the old volume (`docker volume rm pi_roam_data`). Same trick,
optionally, for Caddy: copy `pi_roam_caddy_data` → `caddy-data/` and
`pi_roam_caddy_config` → `caddy-config/` (no `chown` — Caddy runs as
root); skip it and Caddy simply fetches a fresh certificate.

### Quickstart backups (`pi_roam_quickstart_data` volume)

Quickstart's data is a Docker named volume, not a host folder, so
back it up as a `tar` archive through a throwaway container using the
image you already built (no extra downloads). It contains the same
`pi/`, `home/`, `runtime/` and hidden `.pi.secrets-key-…` folders as
the table below — the vault keys included; a backup without them
cannot restore your sign-ins:

```sh
cd deploy/pi-roam
docker compose -f compose.quickstart.yaml down   # stop first: files copied between writes
mkdir -p backups
docker run --rm -v pi_roam_quickstart_data:/data:ro -v "$PWD/backups:/backup" \
  pi-roam:1.12.0 tar -czf /backup/pi_roam_quickstart_data.tar.gz -C /data .
# restart when ready: docker compose -f compose.quickstart.yaml up -d
```

(Use your `PI_ROAM_VERSION` for the image tag if you changed it, and
run the helper as the image's own user — no `--user` flag — so
restored files stay owned by uid 1000.)

To restore, with the quickstart stack stopped, unpack into the volume
(Compose creates it empty on first start if absent; if a Pi already
ran there and you are replacing it, remove and recreate the volume
first — `tar` over the top does not delete files the backup lacks):

```sh
docker run --rm -v pi_roam_quickstart_data:/data -v "$PWD/backups:/backup:ro" \
  pi-roam:1.12.0 tar -xzf /backup/pi_roam_quickstart_data.tar.gz -C /data
```

Verify the hidden `.pi.secrets-key-…` folders sit beside `pi/`
(`tar -tzf backups/pi_roam_quickstart_data.tar.gz | head`), then
start and check your sign-ins. Encrypt backups — they contain your
sign-ins and secrets. Deleting the whole volume on purpose
(`docker volume rm pi_roam_quickstart_data`, stack stopped) is the
clean reset for a quickstart Pi, and loses everything.

Moving a quickstart Pi into the Caddy or NPM variant (or the reverse)
is the same tar-into-place trick across the two storages: unpack the
quickstart archive into the variant's `pi-roam` host folder (as root
so ownership lands on uid 1000: extract, then
`sudo chown -R 1000:1000 <PI_ROAM_HOST_DIR>/pi-roam`), or copy a host
folder's contents into the volume with a root helper
(`docker run --rm --user root -v pi_roam_quickstart_data:/data -v <folder>:/src:ro pi-roam:1.12.0 cp -a /src/. /data/`).
Either way: stack stopped, hidden folders included, sign-ins checked
before the old copy is removed.

## What's in the folder (`$PI_ROAM_HOST_DIR/pi-roam` mounted at `/data`)

| Path | What |
| --- | --- |
| `pi/` | Pi Roam itself (`--dir`): `pi.json`, your plugins, stores, logs, cache |
| `.pi.secrets-key-…/` | Vault keys, deliberately beside `pi/` so they stay in the folder |
| `home/` | The agents' home folder — where sessions work by default on this machine |
| `runtime/` | Short local-socket links Pi Roam needs |

## Security choices baked in

- Pi Roam listens on loopback inside its container only, and Caddy —
  or, in the Nginx Proxy Manager variant, the raw-TCP forwarder and the
  LAN proxy embedded in Pi Roam's own container —
  are the only way in besides the ladder (host loopback in the Caddy variant; in
  the NPM variant the embedded LAN proxy below, also published on the LAN
  address). **Plain warning
  for the NPM variant:** the forwarder also answers on the joined network
  (port 8797), and anyone who can dial it directly can forge Pi Roam's
  local admission with a loopback Host header — skipping NPM's TLS and
  the domain list entirely. Data routes still need a sign-in token, and
  owner/invite links are secret tokens in the URL (treat them so), and
  local requests' cookies lack the Secure flag — but the real protection
  there is keeping that joined network dedicated to NPM + Pi Roam (step 1
  of the NPM section), so the only other thing that can dial it is NPM
  itself. In the Caddy variant there is no such dialable port: the ladder
  answers only inside the stack-private network and on the host loopback. Nobody can skip the HTTPS front door by dialing
  Pi Roam directly; there is no port to dial. In the NPM variant the LAN
  address (next bullet) is a deliberate plain-HTTP doorway on your own
  LAN — everything useful there still needs a sign-in token.
- The ladder requires the same sign-in tokens as everything else, and
  exists so first sign-in never needs host commands or a weakened bind
  address. In the Caddy variant it is published on the host's `127.0.0.1`
  only, so other computers cannot reach it. In the Nginx Proxy Manager
  variant the LAN address (`http://<server LAN IP>:<port>`) is published
  on **all** of this server's IPv4 interfaces by default (LAN, VPN and WAN
  alike, if present), so every device that can route to it can reach the
  sign-in page. It is **plain `http://`, unencrypted**: owner/invite
  links, sign-in, the session cookie and page/API content are readable
  and modifiable by anyone on the network path — a sign-in token is still
  required, but cleartext lets a network watcher steal one. Use it only
  on a private network you fully trust; the `https://` domain through NPM
  is the safe everyday path. Binding `PI_ROAM_LAN_BIND` to one LAN IP
  does not protect you from other devices on that same network (and it
  turns off the server's own loopback/SSH-tunnel ladder); only
  `PI_ROAM_LAN_BIND=127.0.0.1`, a firewall, or a private VLAN closes it on
  an untrusted network.
- Pi Roam runs as a non-root user, read-only root filesystem, and no new
  privileges, with all Linux capabilities dropped except one harmless
  allowance: in the NPM variant the container's bounding set keeps
  NET_BIND_SERVICE because the embedded Caddy binary may carry that file
  capability — and if it does, a bounding set without it makes the kernel
  refuse to exec the binary at all. Its processes still run as the
  non-root user and its listener needs no privilege. The container also
  has a generous process cap (`pids_limit: 2048`) so a pile-up of
  forwarder connections (socat forks per connection) cannot fork without
  bound; no memory/CPU cap is set — Pi and its session tools are the
  container's real workload on this trusted personal stack. All Pi Roam
  processes can still write where they must: the host folder you chose
  (bind-mounted) and a bounded scratch `/tmp`. In the Caddy variant,
  Caddy runs as its image's default user (root in-container) with all
  capabilities dropped except binding 80/443 — and its admin API is
  switched off, so tools inside the stack cannot reprogram it. (The NPM
  variant's embedded Caddy has its admin API off too.)
- Versions pinned (Pi Roam by exact release; Node and Caddy by version
  and digest — in the NPM variant the Caddy binary is copied into the Pi
  image from that same pinned build, and socat comes from the image's
  Debian packages) — upgrades happen when you change a number, not by
  surprise.
  System packages inside the image are the one unpinned layer.
- In the Caddy variant the compose network is stack-private by design
  (the ladder also answers inside it) — never join other services to it.
  In the Nginx Proxy Manager variant Pi Roam and NPM meet on a
  dedicated `pi-roam` network created by this stack, so NPM can reach
  the embedded forwarder. Keep it dedicated (NPM + Pi Roam only): as explained
  above, dialing it can forge local admission, sign-in tokens
  notwithstanding.
- Container logs rotate (10 MB × 3) so they cannot fill the disk. The Caddy
  variant keeps no access log, because request paths can carry one-time
  links. In the NPM variant, NPM's own access log can record the same
  paths (owner/invite links used via your domain) — treat NPM logs as
  sensitive, or turn off its access log for this proxy host in NPM's
  advanced config.
- The hop from the front door to Pi Roam stays inside the container's own
  network space, over loopback: plain HTTP from Caddy (Pi Roam's
  documented proxy pattern), or raw TCP from the NPM-variant embedded forwarder,
  which passes headers untouched
  (the embedded LAN proxy there is the designed exception: it rewrites Host/Origin
  and strips forwarded headers before handing a local request to Pi
  Roam). Never publish Pi Roam's own port to "make it reachable"; that
  would undo this.

## Troubleshooting

- **Domain shows a refusal (403) at first** — expected until you add it under
  Settings → Public address via the ladder (see First sign-in).
- **Browser shows a refusal (403) later** — usually the address in the bar
  does not match `PI_ROAM_DOMAIN` (wrong subdomain, or a port number stuck on
  the end). Pi Roam admits only listed addresses, on purpose.
- **`Set PI_ROAM_DOMAIN in .env first`** — compose stops until the variable
  has a value in `.env`. (Caddy variant only — the Nginx Proxy Manager
  variant needs no domain here.)
- **`Set PI_ROAM_HOST_DIR ...`** — compose stops until it is set to an
  absolute host folder (step 3 under Before the first start). It must
  begin with `/`: run `docker compose config` and check the resolved
  `source:` is your absolute path ending in `/pi-roam`.
- **Pi Roam container keeps restarting / permission denied in its logs** —
  the `pi-roam` folder must exist, be owned by uid 1000, and be traversable
  by it. Fix: stop the stack, run `sudo mkdir -p <your PI_ROAM_HOST_DIR>/pi-roam && sudo chown -R 1000:1000 <your PI_ROAM_HOST_DIR>/pi-roam && sudo chmod 0700 <your PI_ROAM_HOST_DIR>/pi-roam`,
  check parents with `namei -l <your PI_ROAM_HOST_DIR>/pi-roam`, then start
  again. (If the folder was missing at first start, Docker may have
  created it as root — this is that case.)
- **SELinux host (Fedora/RHEL) denies access to the folder** — the bind
  mounts carry no SELinux label. Append `:Z` to each host path in the
  `volumes:` of whichever compose file you use (e.g.
  `"/srv/pi-roam/pi-roam:/data:Z"` — your real path), and note host-side
  backup tools may then need root to read the files.
- **Network `pi-roam` exists but was not created for project `pi-roam`**
  — Compose refuses a same-named network it did not create. Remove or
  rename that unused network, or set `NPM_NETWORK` to a fresh name (and
  attach NPM to that name, step 2).
- **Certificate never appears / site unreachable (Caddy variant)** — check DNS points at this
  server and ports 80/443 arrive (see step 2 above); Caddy's logs say why.
  Until the certificate exists, use the ladder locally.
- **Owner link expired** — restart the stack (in the Caddy variant,
  **all** containers together; in the NPM variant, the single `pi-roam`
  container is the whole stack); the start-up log line prints a fresh one:
  `docker compose restart`, then `docker compose logs pi-roam` (add `-f compose.prod-npm.yaml` in the NPM variant).
- **Site dead, all containers "running" (Caddy variant)** — Caddy was
  stranded by a pi-roam-only restart (see the warning under Day to day):
  `docker compose restart` (all, with the variant's own `-f` file). The
  NPM variant cannot strand this way (single container): if its one
  container is running but the site is dead, read its logs — the
  entrypoint exits (and Docker restarts everything) if any embedded
  process dies, so a still-running container with a dead site points at
  NPM's side (attachment or proxy-host settings, next bullets) — or at a
  wedged-but-alive process, which supervision cannot see (it only reacts
  to exits): check the container log timestamps; restarting the container
  is the reset.
- **LAN address does not load (NPM variant)** — check the single
  `pi-roam` container is running (the entrypoint logs a startup line for
  each embedded process — Pi Roam, forwarder, LAN proxy), that you used
  plain `http://` (not https), your `PI_ROAM_PORT` (default 8799), and that
  `PI_ROAM_LAN_BIND` is either unset/`0.0.0.0` or an IPv4 address this
  server actually has (a specific LAN IP also disables
  `http://127.0.0.1:<port>` on the server itself and SSH tunnels). A 403
  means the request did not arrive as a local one —
  check the `pi-roam` container's log for the embedded LAN proxy
  starting cleanly (it is the `caddy` process in the same container — if
  it died, the entrypoint would have restarted the whole container).
- **Forwarder/LAN proxy not answering (NPM variant)** — they are embedded
  processes inside the single `pi-roam` container now, supervised by its
  entrypoint: if either dies, the entrypoint brings the container down and
  Docker restarts all three together, so no separate forwarder container
  exists to start any more (Start/Restart on `pi-roam` alone is safe and
  complete). If the site is still dead with the container running, check
  `docker compose -f compose.prod-npm.yaml logs pi-roam` — startup errors from
  all three processes land there (Docker prefixes them all with the one
  container name).
- **Pi Roam healthy but NPM says 502 (NPM variant)** — first check NPM is
  actually attached to the `pi-roam` network (`docker network inspect pi-roam`,
  or your `NPM_NETWORK` name) — re-attach per step 2 if NPM was recreated.
  Then suspect the embedded forwarder, not Pi Roam: restart the `pi-roam`
  container (that restarts all three embedded processes together) and
  confirm NPM forwards to `pi-roam:8797` over that network. On
  IPv6-enabled Docker networks NPM may also resolve `pi-roam` to an IPv6
  address the IPv4-only forwarder does not answer — if 502 persists after
  that restart, check that resolution.
- **NPM shows 502 Bad Gateway** — Pi Roam is not reachable through the
  embedded forwarder (or NPM is not attached to its network — see the bullet above):
  check the single `pi-roam` container is running (restart it — that is
  the whole NPM-variant stack; in the Caddy variant restart all containers
  together, see the warning under Day to day), that NPM forwards to host
  `pi-roam` port `8797`, and that they sit on the same network (default
  `pi-roam`).
- **Domain through NPM still refused (403) after adding it** — the address in
  Settings → Public address must match exactly the domain name NPM receives
  (same spelling, no port number on the end).
- **Live updates broken through NPM** — turn on **Websockets Support** on the
  NPM proxy host for this domain.
- **Container keeps restarting** — `docker compose logs pi-roam`: a config
  problem in `pi/pi.json` inside its folder stops the start and says why.
- **Port 8799 is already used on this machine** — set `PI_ROAM_PORT=` in
  `.env` to a free number (any except 80 and 443, which belong to the
  proxy, 8797 the forwarder's in-container port, and 8800 the LAN proxy's
  in-container port);
  the ladder address becomes `http://127.0.0.1:<that number>` and
  everything else follows.

## Files

| File | Purpose |
| --- | --- |
| `compose.yaml` | Default stack: Pi Roam + Caddy in its network space, bind mounts under `PI_ROAM_HOST_DIR`, hardening, health checks |
| `compose.quickstart.yaml` | New installs: single Pi Roam container (embedded proxy), loopback ladder only, data in the `pi_roam_quickstart_data` named volume — nothing to configure first. Separate data from production (`compose.prod-npm.yaml`) |
| `compose.prod-npm.yaml` | Nginx Proxy Manager variant: single Pi Roam container with embedded TCP forwarder (NPM door) + LAN proxy (LAN door) on the dedicated `pi-roam` network — no Caddy front door, no 80/443, files in bind mount under `PI_ROAM_HOST_DIR` |
| `Dockerfile` | Pi Roam image (pinned Node + pinned Pi Roam + runtime tools; in the NPM variant also the embedded socat forwarder and copied Caddy binary) |
| `entrypoint.sh` | First-start folder/seed creation; starts `pi-roam server` in the foreground on loopback (and, with `PI_ROAM_SIDECARS=1` in the NPM variant, supervises the embedded forwarder + LAN proxy alongside it) |
| `plugin-autosync.sh` | Runs at `server` start (from the entrypoint): fast-forwards clean plugin-source checkouts to `origin/main`; warns loudly and skips anything dirty, diverged, or unreachable. Never pushes, stashes, resets, or blocks the boot |
| `Caddyfile` | Your domain → HTTPS → Pi Roam, plus the localhost ladder |
| `Caddyfile.lan` | NPM variant only: LAN address → Pi Roam as a local request (Host/Origin rewritten, forwarded headers stripped) |
| `.env.example` | Template: copy to `.env`; both variants need `PI_ROAM_HOST_DIR`, Caddy variant also needs your domain, NPM variant: `NPM_NETWORK` only to override the network name, plus optional version/port/time-zone |
