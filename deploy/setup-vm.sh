#!/usr/bin/env bash
# Setup on the Ubuntu VM. Safe to run again any time (it skips what's done).
#  - installs git, ping and Node.js 24
#  - creates the 'homelab' service user and clones the repo to /opt/homelab-dashboard
#  - installs the dashboard service (port 8080) and the 2-minute GitHub update timer
#  - creates .env from .env.example on first run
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
NODE_MAJOR="${NODE_MAJOR:-24}"

if [[ $EUID -ne 0 ]]; then
  echo "Please run with sudo: sudo bash $0" >&2
  exit 1
fi

echo "==> Installing packages (git, curl, ping)"
apt-get update -y >/dev/null
apt-get install -y git curl ca-certificates iputils-ping >/dev/null

node_ok() {
  command -v node >/dev/null 2>&1 || return 1
  node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=19)?0:1)'
}
if node_ok; then
  echo "==> Node.js $(node --version) already installed"
else
  echo "==> Installing Node.js $NODE_MAJOR (NodeSource)"
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash - >/dev/null
  apt-get install -y nodejs >/dev/null
  echo "    Node.js $(node --version)"
fi

echo "==> Creating service user '$APP_USER'"
if ! id -u "$APP_USER" >/dev/null 2>&1; then
  useradd --system --create-home --shell /usr/sbin/nologin "$APP_USER"
fi

echo "==> Getting the repository"
if [[ -d "$APP_DIR/.git" ]]; then
  echo "    Already cloned at $APP_DIR"
  git -C "$APP_DIR" fetch --quiet origin "$BRANCH"
  git -C "$APP_DIR" reset --hard --quiet "origin/$BRANCH"
else
  git clone --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
fi
git config --system --add safe.directory "$APP_DIR" 2>/dev/null || true

if [[ ! -f "$APP_DIR/.env" ]]; then
  echo "==> Creating $APP_DIR/.env from .env.example (fill in your devices)"
  cp "$APP_DIR/.env.example" "$APP_DIR/.env"
fi
chown -R "$APP_USER:$APP_USER" "$APP_DIR"
chmod 600 "$APP_DIR/.env"

echo "==> Allowing '$APP_USER' to restart the dashboard after updates"
SUDOERS=/etc/sudoers.d/homelab-dashboard
echo "$APP_USER ALL=(root) NOPASSWD: /usr/bin/systemctl restart homelab-dashboard.service" > "$SUDOERS.tmp"
chmod 440 "$SUDOERS.tmp"
visudo -cf "$SUDOERS.tmp" >/dev/null && mv "$SUDOERS.tmp" "$SUDOERS"

echo "==> Installing systemd units"
for unit in homelab-dashboard.service homelab-dashboard-update.service homelab-dashboard-update.timer; do
  sed -e "s|/opt/homelab-dashboard|$APP_DIR|g" \
      -e "s|^User=homelab|User=$APP_USER|" \
      -e "s|^Group=homelab|Group=$APP_USER|" \
      -e "s|^Environment=BRANCH=main|Environment=BRANCH=$BRANCH|" \
      "$APP_DIR/deploy/systemd/$unit" > "/etc/systemd/system/$unit"
done
systemctl daemon-reload
systemctl enable homelab-dashboard.service >/dev/null 2>&1

echo "==> Building the dashboard (first build takes a minute)"
rm -f "$APP_DIR/.deployed-sha"
sudo -u "$APP_USER" -H bash -c "cd '$APP_DIR' && bash deploy/post-update.sh"
git -C "$APP_DIR" rev-parse HEAD > "$APP_DIR/.deployed-sha"
chown "$APP_USER:$APP_USER" "$APP_DIR/.deployed-sha"
systemctl restart homelab-dashboard.service
systemctl enable --now homelab-dashboard-update.timer >/dev/null 2>&1

if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  PORT="$(grep -E '^PORT=' "$APP_DIR/.env" | cut -d= -f2)"; PORT="${PORT:-8080}"
  ufw allow "$PORT/tcp" >/dev/null && echo "==> Opened port $PORT in ufw"
fi

sleep 2
IP="$(hostname -I | awk '{print $1}')"
echo
if systemctl is-active --quiet homelab-dashboard.service; then
  echo "Done. Open the dashboard at: http://$IP:8080"
else
  echo "The dashboard service didn't start. Check: journalctl -u homelab-dashboard -n 50"
fi
echo "  Settings:     sudo nano $APP_DIR/.env   then   sudo systemctl restart homelab-dashboard"
echo "  App logs:     journalctl -u homelab-dashboard -f"
echo "  Update logs:  journalctl -u homelab-dashboard-update -n 50"
echo "  Update now:   sudo systemctl start homelab-dashboard-update"
