#!/usr/bin/env bash
# One-time setup on the Ubuntu VM.
# Clones this repo to /opt/homelab-dashboard and installs a systemd timer
# that pulls new commits from GitHub every 2 minutes.
#
# Usage (on the VM):
#   sudo apt-get install -y git
#   sudo git clone https://github.com/mrenfro/homelab-dashboard.git /opt/homelab-dashboard
#   sudo bash /opt/homelab-dashboard/deploy/setup-vm.sh
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/mrenfro/homelab-dashboard.git}"
APP_DIR="${APP_DIR:-/opt/homelab-dashboard}"
APP_USER="${APP_USER:-homelab}"
BRANCH="${BRANCH:-main}"

if [[ $EUID -ne 0 ]]; then
  echo "Please run with sudo: sudo bash $0" >&2
  exit 1
fi

echo "==> Installing git"
apt-get update -y >/dev/null
apt-get install -y git >/dev/null

echo "==> Creating service user '$APP_USER'"
if ! id -u "$APP_USER" >/dev/null 2>&1; then
  useradd --system --create-home --shell /usr/sbin/nologin "$APP_USER"
fi

echo "==> Getting the repository"
if [[ -d "$APP_DIR/.git" ]]; then
  echo "    Already cloned at $APP_DIR"
else
  git clone --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
fi
chown -R "$APP_USER:$APP_USER" "$APP_DIR"
git config --system --add safe.directory "$APP_DIR" || true

echo "==> Installing systemd units"
for unit in homelab-dashboard-update.service homelab-dashboard-update.timer; do
  sed -e "s|/opt/homelab-dashboard|$APP_DIR|g" \
      -e "s|^User=homelab|User=$APP_USER|" \
      -e "s|^Group=homelab|Group=$APP_USER|" \
      -e "s|^Environment=BRANCH=main|Environment=BRANCH=$BRANCH|" \
      "$APP_DIR/deploy/systemd/$unit" > "/etc/systemd/system/$unit"
done
systemctl daemon-reload
systemctl enable --now homelab-dashboard-update.timer
systemctl start homelab-dashboard-update.service || true

echo
echo "Done. The VM now pulls '$BRANCH' from GitHub every 2 minutes."
echo "  Status:       systemctl list-timers homelab-dashboard-update.timer"
echo "  Logs:         journalctl -u homelab-dashboard-update -n 50"
echo "  Update now:   sudo systemctl start homelab-dashboard-update"
echo "  Current code: git -C $APP_DIR log -1 --oneline"
