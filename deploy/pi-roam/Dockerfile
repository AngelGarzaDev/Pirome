# Pi Roam — production image.
# Pi Roam 1.12.0 requires Node >= 26.15.1, so the base is pinned to that exact
# Node by version tag and digest (update both together).
FROM node:26.15.1-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214

ARG PI_ROAM_VERSION=1.12.0

# System tools Pi Roam reaches for at runtime:
#   git             — the git backend (changes view) and plugin installs from git URLs
#   openssh-client  — the SSH-host feature (ssh / ssh -O check)
#   ripgrep         — shell searches the agents run in sessions
#   socat           — the embedded forwarder (NPM variant; entrypoint-supervised)
#   ca-certificates — TLS verification for providers and registries
#   libatomic1      — the Node 26 binary links against it
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      ca-certificates git libatomic1 openssh-client ripgrep socat \
 && rm -rf /var/lib/apt/lists/*

# The pinned Pi Roam release. `pi-roam --version` makes the build fail loudly
# if the binary cannot start, instead of failing on first run.
RUN npm install -g "@earendil-works/pi-roam@${PI_ROAM_VERSION}" \
 && npm cache clean --force \
 && pi-roam --version

# Embedded LAN proxy binary (NPM variant only; the entrypoint starts it
# when PI_ROAM_SIDECARS=1): the same pinned Caddy build the front-door
# variant runs as its own container, copied in so the NPM variant needs
# no second container sharing the namespace — recreating the Pi container
# alone can then never strand a sidecar in a dead namespace.
COPY --from=caddy:2.10.2-alpine@sha256:4c6e91c6ed0e2fa03efd5b44747b625fec79bc9cd06ac5235a779726618e530d /usr/bin/caddy /usr/local/bin/caddy
COPY Caddyfile.lan /etc/pi-roam/Caddyfile.lan

ENV PI_ROAM_ROOT=/data \
    HOME=/data/home \
    XDG_RUNTIME_DIR=/data/runtime \
    SHELL=/bin/bash

# Everything Pi Roam persists lives under /data (mounted storage: a
# bind-mounted host folder in compose.yaml / compose.prod-npm.yaml, a Docker
# named volume in compose.quickstart.yaml):
#   pi/                       its --dir directory: pi.json, plugins/, stores, logs/, cache/
#   .pi.secrets-key-*/        the secrets-vault keys. Pi Roam puts these BESIDE its data
#                             directory, so keeping pi/ nested inside /data is what
#                             keeps the keys in that folder too (never outside it).
#   home/                     $HOME: ~/.config/pi/AGENTS.md etc., and the default folder
#                             a session works in
#   runtime/                  XDG_RUNTIME_DIR (short local-socket links)
# A Docker named volume (the quickstart variant) inherits this
# ownership and mode when Compose first creates it, so uid 1000 (node)
# can write with no host-side folder to create or chown first. A bind
# mount does not inherit it: the host folder mounted at /data must
# already exist owned by node (uid 1000) — the one host-side
# mkdir/chown, documented in README.md.
#
# Pi Roam listens on 127.0.0.1 inside the container by default — the entrypoint
# never passes --host, by design here. In compose.yaml a Caddy sidecar shares
# this container's
# network namespace and proxies over loopback. In compose.prod-npm.yaml the
# forwarder and LAN proxy run INSIDE this container as entrypoint-supervised
# children (PI_ROAM_SIDECARS=1): one container recreates atomically, so a
# restart can never strand them in a dead network namespace.
RUN mkdir -p /data/pi/plugins /data/home/.config/pi /data/runtime \
 && chown -R node:node /data \
 && chmod 0700 /data /data/pi /data/pi/plugins /data/runtime

COPY entrypoint.sh /usr/local/bin/pi-roam-entrypoint
COPY plugin-autosync.sh /usr/local/bin/plugin-autosync
RUN chmod 0755 /usr/local/bin/pi-roam-entrypoint /usr/local/bin/plugin-autosync

USER node
ENTRYPOINT ["pi-roam-entrypoint"]
CMD ["server"]
