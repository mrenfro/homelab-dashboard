#!/usr/bin/env bash
# Pulls the latest commit from GitHub, then runs deploy/post-update.sh
# (install, build, restart). Run by the homelab-dashboard-update systemd timer.
#
# Code on the VM always matches GitHub: local edits to tracked files are
# discarded on update. Untracked files (like .env or data/) are left alone.
# If a build fails, the next timer run tries again.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/homelab-dashboard}"
BRANCH="${BRANCH:-main}"
STAMP="$APP_DIR/.deployed-sha"

cd "$APP_DIR"
git fetch --quiet origin "$BRANCH"

REMOTE="$(git rev-parse "origin/$BRANCH")"
DEPLOYED="$(cat "$STAMP" 2>/dev/null || true)"
if [[ "$REMOTE" == "$DEPLOYED" ]]; then
  exit 0
fi

if [[ "$(git rev-parse HEAD)" != "$REMOTE" ]]; then
  echo "Updating $(git rev-parse --short HEAD) -> ${REMOTE:0:7}"
  git reset --hard --quiet "origin/$BRANCH"
fi

if [[ -f deploy/post-update.sh ]]; then
  bash deploy/post-update.sh
fi

echo "$REMOTE" > "$STAMP"
echo "Deployed $(git log -1 --format='%h %s')"
