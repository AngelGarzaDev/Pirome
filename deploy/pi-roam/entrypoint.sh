#!/bin/bash
# Pi Roam container entrypoint.
#
# `server` (the default) starts Pi Roam in the foreground — the container's
# main process. Pi Roam runs here on its default loopback listen (the
# entrypoint never passes --host), by design: in compose.yaml a Caddy sidecar shares this
# container's network namespace and proxies to it over loopback; in
# compose.prod-npm.yaml the forwarder and LAN proxy run inside this container as
# supervised children (PI_ROAM_SIDECARS=1, below) and dial it over loopback.
# Only those proxies can reach Pi Roam; no other container or host port can.
#
# Any other command is exec'd as-is, for one-off maintenance inside the
# container, e.g. `pi-roam status --dir /data/pi`.
#
# Bash (not sh) for one reason: `wait -n` in the supervised mode below, so
# the entrypoint notices whichever child exits first. (plugin-autosync.sh
# is plain bash for the same image.)
set -eu
# Everything this Pi creates starts owner-only; the server and its session
# tools inherit this umask.
umask 077

ROOT="${PI_ROAM_ROOT:-/data}"
PI_DIR="$ROOT/pi"
export HOME="$ROOT/home"
export XDG_RUNTIME_DIR="$ROOT/runtime"

mkdir -p "$PI_DIR/plugins" "$HOME/.config/pi" "$XDG_RUNTIME_DIR"
# Pi Roam refuses to start on a data directory that is not private; make the
# volume's own folders private (they are this Pi's alone).
chmod 0700 "$ROOT" "$PI_DIR" "$PI_DIR/plugins" "$HOME" "$HOME/.config/pi" "$XDG_RUNTIME_DIR" || true

# Pi Roam never writes its own config; seed a commented pi.json on first start
# only, so the volume shows the owner where config lives. Never overwritten.
if [ ! -e "$PI_DIR/pi.json" ]; then
  cat > "$PI_DIR/pi.json" <<'EOF'
{
	// Pi Roam reads this file at each start (JSON with // comments allowed).
	// The listen port for this container is fixed by the entrypoint
	// (PI_ROAM_PORT, default 8799). This release listens on loopback inside
	// its container; Caddy shares that container's network space.
}
EOF
fi

if [ "$#" -eq 0 ] || [ "$1" = "server" ]; then
  [ "$#" -eq 0 ] || shift
  # Converge plugin-source checkouts to origin before the server loads
  # them, so a reboot (or recreate) can never silently resurrect a stale
  # copy. A source that cannot sync (dirty tree, diverged, offline)
  # loads as it stands and says so in the log — see plugin-autosync.sh.
  # Never blocks the boot.
  if [ -x /usr/local/bin/plugin-autosync ]; then
    /usr/local/bin/plugin-autosync || echo "pi-roam-entrypoint: plugin-autosync failed; continuing with plugin sources as they stand" >&2
  fi
  PORT="${PI_ROAM_PORT:-8799}"
  case "$PORT" in
    ''|*[!0-9]*)
      echo "pi-roam-entrypoint: PI_ROAM_PORT '$PORT' is not a port number." >&2; exit 1 ;;
    0[0-9]*)
      echo "pi-roam-entrypoint: PI_ROAM_PORT '$PORT' must not have a leading zero." >&2; exit 1 ;;
    80|443|8797|8800)
      echo "pi-roam-entrypoint: PI_ROAM_PORT must not be $PORT (80/443 belong to proxies; 8797 is the forwarder's and 8800 the LAN proxy's in-container port)." >&2; exit 1 ;;
  esac
  if [ "$PORT" -lt 1 ] || [ "$PORT" -gt 65535 ]; then
    echo "pi-roam-entrypoint: PI_ROAM_PORT '$PORT' is outside 1-65535." >&2; exit 1
  fi
  if [ "${PI_ROAM_SIDECARS:-0}" = "1" ]; then
    # Embedded sidecars (NPM variant): the forwarder and the LAN proxy run
    # as children of this entrypoint, in this same container — there is no
    # second container sharing the namespace, so recreating this container
    # (restart, update, Dockhand button) can never strand them. If any child
    # exits, bring the rest down and exit with its status; Docker then
    # restarts the whole container (restart: unless-stopped restarts on any
    # spontaneous exit). Caddy's XDG homes are scoped to the Caddy process
    # alone (below) — Pi and session tools keep their usual XDG resolution
    # under $HOME in the data mount.
    #
    # Shutdown protocol (both paths): TERM everyone, poll a bounded grace
    # (about 20 seconds, inside compose stop_grace_period 30s), then KILL
    # survivors. On the stop path the trap removes itself, then WAITS for
    # graceful shutdown to finish before exiting — exiting PID 1 earlier
    # would make the kernel SIGKILL Pi mid-flush. A second TERM during the
    # child-death shutdown is a deliberate escape hatch (default action:
    # this shell dies, namespace teardown kills everything).
    # The forwarder runs in its own session (setsid, when available) so its
    # per-connection fork children can be signalled as a group, not just
    # the listener master; without setsid they are reaped by namespace
    # teardown when PID 1 exits, and in-flight forks end when Pi exits.
    # Caddy's data/config homes live on the /tmp tmpfs (scratch only).
    SOCAT_PID=""
    CADDY_PID=""
    PI_PID=""
    SOCAT_PGID=""
    shutdown_children() {
      kill -TERM "$PI_PID" "$CADDY_PID" "$SOCAT_PID" 2>/dev/null || true
      if [ -n "$SOCAT_PGID" ]; then kill -TERM "-$SOCAT_PGID" 2>/dev/null || true; fi
      i=0
      while [ "$i" -lt 40 ]; do
        alive=0
        for p in "$PI_PID" "$CADDY_PID" "$SOCAT_PID"; do
          [ -n "$p" ] || continue
          kill -0 "$p" 2>/dev/null || continue
          st=$(cut -d' ' -f3 "/proc/$p/stat" 2>/dev/null || echo '?')
          [ "$st" = "Z" ] && continue
          alive=1
        done
        [ "$alive" = "0" ] && break
        sleep 0.5
        i=$((i + 1))
      done
      kill -KILL "$PI_PID" "$CADDY_PID" "$SOCAT_PID" 2>/dev/null || true
      if [ -n "$SOCAT_PGID" ]; then kill -KILL "-$SOCAT_PGID" 2>/dev/null || true; fi
    }
    trap 'trap - TERM INT; shutdown_children; wait 2>/dev/null || true; exit 143' TERM INT
    CADDY_DATA_HOME="${XDG_DATA_HOME:-/tmp/caddy-data}"
    CADDY_CONFIG_HOME="${XDG_CONFIG_HOME:-/tmp/caddy-config}"
    mkdir -p "$CADDY_DATA_HOME" "$CADDY_CONFIG_HOME"
    if command -v setsid >/dev/null 2>&1; then
      setsid socat "TCP-LISTEN:8797,reuseaddr,fork" "TCP:127.0.0.1:$PORT" &
      SOCAT_PID=$!
      SOCAT_PGID=$SOCAT_PID
    else
      socat "TCP-LISTEN:8797,reuseaddr,fork" "TCP:127.0.0.1:$PORT" &
      SOCAT_PID=$!
    fi
    echo "pi-roam-entrypoint: embedded forwarder (socat) pid $SOCAT_PID -> 127.0.0.1:$PORT on 8797"
    XDG_DATA_HOME="$CADDY_DATA_HOME" XDG_CONFIG_HOME="$CADDY_CONFIG_HOME" caddy run --config /etc/pi-roam/Caddyfile.lan --adapter caddyfile &
    CADDY_PID=$!
    echo "pi-roam-entrypoint: embedded LAN proxy (caddy) pid $CADDY_PID on 8800"
    pi-roam server --dir "$PI_DIR" --port "$PORT" "$@" &
    PI_PID=$!
    echo "pi-roam-entrypoint: pi-roam pid $PI_PID on 127.0.0.1:$PORT (embedded sidecars supervised)"
    STATUS=0
    wait -n || STATUS=$?
    trap - TERM INT
    shutdown_children
    wait 2>/dev/null || true
    exit "$STATUS"
  fi
  exec pi-roam server --dir "$PI_DIR" --port "${PI_ROAM_PORT:-8799}" "$@"
fi

exec "$@"
