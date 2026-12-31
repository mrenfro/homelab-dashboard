#!/usr/bin/env bash
# Runs on the VM after each update, from the repo root, as the 'homelab' user:
# installs dependencies, builds the web app and restarts the dashboard.
set -euo pipefail

if ! command -v node >/dev/null 2>&1; then
  echo "post-update: Node.js is not installed yet. Run: sudo bash deploy/setup-vm.sh" >&2
  exit 1
fi

echo "post-update: installing dependencies"
npm ci --no-audit --no-fund --loglevel=error

echo "post-update: building web app"
npm run build --silent

if [[ -f /etc/systemd/system/homelab-dashboard.service ]]; then
  echo "post-update: restarting dashboard"
  if [[ $EUID -eq 0 ]]; then
    systemctl restart homelab-dashboard.service
  else
    sudo -n /usr/bin/systemctl restart homelab-dashboard.service
  fi
fi
