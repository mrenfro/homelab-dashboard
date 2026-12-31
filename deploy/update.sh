#!/usr/bin/env bash
# Pulls the latest commit from GitHub if there is one, then runs
# deploy/post-update.sh. Run by the homelab-dashboard-update systemd timer.
#
# Code on the VM always matches GitHub: local edits to tracked files are
# discarded on update. Untracked files (like .env or data/) are left alone.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/homelab-dashboard}"
BRANCH="${BRANCH:-main}"

cd "$APP_DIR"
git fetch --quiet origin "$BRANCH"

LOCAL="$(git rev-parse HEAD)"
REMOTE="$(git rev-parse "origin/$BRANCH")"
if [[ "$LOCAL" == "$REMOTE" ]]; then
  exit 0
fi

echo "Updating ${LOCAL:0:7} -> ${REMOTE:0:7}"
git reset --hard --quiet "origin/$BRANCH"

if [[ -f deploy/post-update.sh ]]; then
  bash deploy/post-update.sh
fi

echo "Now at $(git log -1 --format='%h %s')"
