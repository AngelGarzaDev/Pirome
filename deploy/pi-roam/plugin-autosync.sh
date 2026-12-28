#!/bin/bash
# Converge plugin sources to origin at server start (entrypoint calls this
# before `pi-roam server` on every boot, reboot included).
#
# Why: plugins load from the checkouts registered in
# $PI_DIR/plugin-sources/ (symlinks to working trees on the data volume).
# Nothing else updates those checkouts — merging to GitHub's main does
# not touch them — so without this step the loaded copy silently falls
# behind origin forever while looking perfectly healthy.
#
# The rule is deliberately narrow, and every skip is loud (stderr, the
# container log) rather than silent:
#   - a source that is not a git checkout is skipped quietly (not ours
#     to sync);
#   - a dirty tree (modified, staged, or untracked files) is skipped
#     with a WARNING — local edits are preserved, never stashed,
#     cleaned, or reset. Commit them, or remove them by hand;
#   - a checkout not on the sync branch, or diverged from it, is
#     skipped with a WARNING;
#   - a clean checkout strictly behind origin fast-forwards to it;
#     one already at origin is reported as in sync.
# Nothing is ever pushed, rebased, or reset. A failed sync never blocks
# the boot: the server starts on the local copy and the log says why.
#
# Opt out with PIROME_PLUGIN_AUTOSYNC=0. Sync branch defaults to main;
# override with PIROME_PLUGIN_SYNC_BRANCH.
set -u

ROOT="${PI_ROAM_ROOT:-/data}"
SOURCES_DIR="${PIROME_PLUGIN_SOURCES_DIR:-$ROOT/pi/plugin-sources}"
BRANCH="${PIROME_PLUGIN_SYNC_BRANCH:-main}"

log() {
	echo "pi-roam-entrypoint: plugin-autosync: $*" >&2
}

if [ "${PIROME_PLUGIN_AUTOSYNC:-1}" = "0" ]; then
	log "disabled by PIROME_PLUGIN_AUTOSYNC=0; plugin sources load as they stand"
	exit 0
fi
[ -d "$SOURCES_DIR" ] || exit 0

for entry in "$SOURCES_DIR"/*; do
	[ -e "$entry" ] || continue
	dir=$(readlink -f "$entry" 2>/dev/null || echo "$entry")
	[ -d "$dir" ] || continue
	{ [ -d "$dir/.git" ] || [ -f "$dir/.git" ]; } || continue
	name=$(basename "$dir")
	g() { git -c safe.directory="$dir" -C "$dir" "$@"; }

	if [ -n "$(g status --porcelain 2>/dev/null)" ]; then
		log "WARNING $name: dirty working tree (local changes or untracked files) — not syncing; loaded plugins may differ from origin/$BRANCH. Commit or remove the local changes."
		continue
	fi
	branch=$(g symbolic-ref --quiet --short HEAD 2>/dev/null || true)
	if [ "$branch" != "$BRANCH" ]; then
		log "WARNING $name: on '${branch:-detached HEAD}', not $BRANCH — not syncing"
		continue
	fi
	# Direct git call (not the g() helper) so `timeout` can bound it: a
	# hung fetch must not hang the boot.
	if command -v timeout >/dev/null 2>&1; then
		timeout 60 git -c safe.directory="$dir" -C "$dir" fetch --quiet origin "$BRANCH" 2>/dev/null || { log "WARNING $name: fetch from origin failed — not syncing"; continue; }
	else
		g fetch --quiet origin "$BRANCH" 2>/dev/null || { log "WARNING $name: fetch from origin failed — not syncing"; continue; }
	fi
	head=$(g rev-parse HEAD)
	remote=$(g rev-parse "origin/$BRANCH")
	if [ "$head" = "$remote" ]; then
		log "$name already at origin/$BRANCH (${head:0:8})"
		continue
	fi
	if g merge-base --is-ancestor "$head" "$remote"; then
		if g merge --ff-only --quiet "origin/$BRANCH"; then
			log "$name fast-forwarded ${head:0:8} -> ${remote:0:8}"
		else
			log "WARNING $name: fast-forward to origin/$BRANCH failed — not syncing"
		fi
	else
		log "WARNING $name: local $BRANCH has diverged from origin/$BRANCH — not syncing (reconcile by hand)"
	fi
done
