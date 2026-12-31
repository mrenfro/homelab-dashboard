#!/usr/bin/env bash
# Turns the Proxmox host's HDMI screen into a full-screen dashboard kiosk.
# Run on the PROXMOX HOST (not the dashboard VM), as root:
#
#   wget -qO /tmp/kiosk.sh https://raw.githubusercontent.com/mrenfro/homelab-dashboard/main/deploy/kiosk/setup-proxmox-kiosk.sh
#   bash /tmp/kiosk.sh http://192.168.0.50:8080
#
# If the picture comes up sideways (some 1280x400 panels report as 400x1280),
# add a rotation: 1 = 90° clockwise, 2 = 180°, 3 = 270°
#   bash /tmp/kiosk.sh http://192.168.0.50:8080 1
#
# What it does:
#  - installs cage (a minimal Wayland kiosk display) and Chromium, nothing else
#  - creates an unprivileged 'kiosk' user that logs in automatically on tty1 only
#  - waits for the dashboard VM to answer, then opens it full-screen
#  - restarts the browser if it ever closes or crashes
# Other consoles (Ctrl+Alt+F2 ... F6), SSH and the Proxmox web UI are unchanged.
#
# To undo: bash /tmp/kiosk.sh --remove
set -euo pipefail

KIOSK_USER=kiosk

if [[ $EUID -ne 0 ]]; then
  echo "Run as root on the Proxmox host." >&2
  exit 1
fi

if [[ "${1:-}" == "--remove" ]]; then
  rm -f /etc/systemd/system/getty@tty1.service.d/kiosk-autologin.conf
  rmdir /etc/systemd/system/getty@tty1.service.d 2>/dev/null || true
  systemctl daemon-reload
  pkill -u "$KIOSK_USER" 2>/dev/null || true
  userdel -r "$KIOSK_USER" 2>/dev/null || true
  systemctl restart getty@tty1.service
  echo "Kiosk removed. (cage and chromium are still installed: apt-get remove cage chromium)"
  exit 0
fi

if ! command -v pveversion >/dev/null 2>&1 && [[ "${FORCE:-}" != "1" ]]; then
  echo "This isn't a Proxmox host. Run it in the Proxmox web UI: click your node, then Shell." >&2
  echo "(The HDMI screen is plugged into the Proxmox host, not the dashboard VM.)" >&2
  exit 1
fi

URL="${1:-}"
ROTATE="${2:-0}"
if [[ ! "$URL" =~ ^https?:// ]] || [[ ! "$ROTATE" =~ ^[0-3]$ ]]; then
  echo "Usage: bash $0 http://<dashboard-vm-ip>:8080 [rotation 0-3]" >&2
  exit 1
fi

echo "==> Installing cage and Chromium"
if ! apt-get update -y >/dev/null 2>&1; then
  echo "    Note: some package sources failed (usually the Proxmox enterprise repo without a"
  echo "    subscription). Continuing with the Debian sources, which have what's needed."
fi
if ! apt-get install -y --no-install-recommends cage chromium fonts-dejavu-core curl dbus-user-session >/dev/null; then
  echo "Couldn't install cage/chromium. In the Proxmox web UI go to your node > Updates >" >&2
  echo "Repositories, disable the enterprise entries, add 'No-Subscription', then run this again." >&2
  exit 1
fi

echo "==> Creating user '$KIOSK_USER'"
if ! id -u "$KIOSK_USER" >/dev/null 2>&1; then
  useradd --create-home --shell /bin/bash "$KIOSK_USER"
fi
for g in video input render audio; do
  getent group "$g" >/dev/null && usermod -aG "$g" "$KIOSK_USER"
done

echo "==> Writing the kiosk launcher"
cat > "/home/$KIOSK_USER/kiosk.sh" <<EOF
#!/usr/bin/env bash
# Started on tty1 by ~/.bash_profile. Edit these, then: systemctl restart getty@tty1
URL="$URL"
ROTATE=$ROTATE   # 0-3, each step turns the picture 90° clockwise
EOF
cat >> "/home/$KIOSK_USER/kiosk.sh" <<'EOF'
while true; do
  # wait (up to 5 min) for the dashboard VM to come up after a reboot
  for _ in $(seq 1 150); do
    curl -fs -o /dev/null --max-time 2 "$URL/api/health" && break
    sleep 2
  done
  ROT=(); for ((i = 0; i < ROTATE; i++)); do ROT+=(-r); done
  cage -s "${ROT[@]}" -- chromium \
    --kiosk "$URL" \
    --ozone-platform=wayland \
    --noerrdialogs --disable-infobars --no-first-run \
    --disable-session-crashed-bubble --disable-features=Translate \
    --password-store=basic --check-for-update-interval=31536000 \
    --overscroll-history-navigation=0 --disable-pinch \
    --incognito
  sleep 3
done
EOF
cat > "/home/$KIOSK_USER/.bash_profile" <<'EOF'
# Run the dashboard kiosk on the physical console (tty1) only
if [[ "$(tty)" == "/dev/tty1" ]]; then
  exec bash ~/kiosk.sh
fi
EOF
chown "$KIOSK_USER:$KIOSK_USER" "/home/$KIOSK_USER/kiosk.sh" "/home/$KIOSK_USER/.bash_profile"
chmod +x "/home/$KIOSK_USER/kiosk.sh"

echo "==> Auto-login '$KIOSK_USER' on tty1"
mkdir -p /etc/systemd/system/getty@tty1.service.d
cat > /etc/systemd/system/getty@tty1.service.d/kiosk-autologin.conf <<EOF
[Service]
ExecStart=
ExecStart=-/sbin/agetty --autologin $KIOSK_USER --noclear %I \$TERM
EOF
systemctl daemon-reload
systemctl restart getty@tty1.service

echo
echo "Done. The HDMI screen should show $URL within a few seconds."
echo "  Address/rotation:   nano /home/$KIOSK_USER/kiosk.sh  then  systemctl restart getty@tty1"
echo "  Host console:       press Ctrl+Alt+F2 on a keyboard plugged into the host"
echo "  Remove the kiosk:   bash $0 --remove"
