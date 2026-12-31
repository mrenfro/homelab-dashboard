#!/usr/bin/env bash
# Sets up NUT (Network UPS Tools) on the Proxmox host the UPS USB cable is plugged into.
#  - reads the UPS over USB (usbhid-ups: CyberPower, APC, Eaton and most others)
#  - shares its status on port 3493 so the dashboard (and later the NAS) can read it
#  - shuts this host down cleanly when the UPS battery runs low; Proxmox shuts
#    the VMs down first
#
# Run on the PROXMOX HOST as root:
#   wget -qO /tmp/nut.sh https://raw.githubusercontent.com/mrenfro/homelab-dashboard/main/deploy/nut/setup-proxmox-nut.sh
#   bash /tmp/nut.sh
#
# Then in the dashboard's .env:  NUT_HOST=<this host's IP>   NUT_UPS_NAME=ups
set -euo pipefail

UPS_NAME=ups

if [[ $EUID -ne 0 ]]; then
  echo "Run as root on the Proxmox host." >&2
  exit 1
fi
if ! command -v pveversion >/dev/null 2>&1 && [[ "${FORCE:-}" != "1" ]]; then
  echo "This isn't a Proxmox host. Run it in the Proxmox web UI: click your node, then Shell." >&2
  exit 1
fi

echo "==> Looking for the UPS on USB"
if command -v lsusb >/dev/null 2>&1; then
  lsusb | grep -Ei 'cyber|ups|apc|eaton|tripp|0764:|051d:|0463:|09ae:' || echo "    (no obvious UPS in lsusb, continuing anyway)"
fi

echo "==> Installing NUT"
if ! apt-get update -y >/dev/null 2>&1; then
  echo "    Note: some package sources failed (usually the Proxmox enterprise repo). Continuing."
fi
apt-get install -y nut nut-client nut-server usbutils >/dev/null

echo "==> Writing configuration (originals saved as *.orig)"
for f in nut.conf ups.conf upsd.conf upsd.users upsmon.conf; do
  if [[ -f /etc/nut/$f && ! -f /etc/nut/$f.orig ]]; then
    cp "/etc/nut/$f" "/etc/nut/$f.orig"
  fi
done

# (no tr|head pipe here: under pipefail its SIGPIPE ended the script)
MON_PASS="$(head -c 32 /dev/urandom | sha256sum | cut -c1-24)"

cat > /etc/nut/nut.conf <<'EOF'
MODE=netserver
EOF

cat > /etc/nut/ups.conf <<EOF
maxretry = 3

[$UPS_NAME]
    driver = usbhid-ups
    port = auto
    desc = "Rack UPS"
    pollinterval = 5
EOF

cat > /etc/nut/upsd.conf <<'EOF'
# Listen on every address so the dashboard VM and the NAS can read UPS status (read-only)
LISTEN 0.0.0.0 3493
EOF

cat > /etc/nut/upsd.users <<EOF
[upsmon]
    password = $MON_PASS
    upsmon primary
EOF

cat > /etc/nut/upsmon.conf <<EOF
MONITOR $UPS_NAME@localhost 1 upsmon $MON_PASS primary
MINSUPPLIES 1
SHUTDOWNCMD "/sbin/shutdown -h +0"
POLLFREQ 5
POLLFREQALERT 5
HOSTSYNC 15
DEADTIME 15
FINALDELAY 5
POWERDOWNFLAG /etc/killpower
EOF

chown root:nut /etc/nut/*.conf /etc/nut/upsd.users
chmod 640 /etc/nut/*.conf /etc/nut/upsd.users

echo "==> Starting NUT"
udevadm control --reload-rules 2>/dev/null || true
udevadm trigger --subsystem-match=usb --action=add 2>/dev/null || true
sleep 2
systemctl restart nut-driver-enumerator.service 2>/dev/null || true
systemctl restart "nut-driver@$UPS_NAME.service" 2>/dev/null || upsdrvctl start "$UPS_NAME" || true
systemctl enable --now nut-server.service nut-monitor.service >/dev/null 2>&1
systemctl restart nut-server.service nut-monitor.service

sleep 3
echo
if upsc "$UPS_NAME@localhost" ups.status >/dev/null 2>&1; then
  IP="$(hostname -I | awk '{print $1}')"
  echo "UPS found:"
  upsc "$UPS_NAME@localhost" 2>/dev/null | grep -E '^(device.mfr|device.model|ups.status|battery.charge|battery.runtime|ups.load):' | sed 's/^/  /'
  echo
  echo "Done. In the dashboard's .env set:"
  echo "  NUT_HOST=$IP"
  echo "  NUT_UPS_NAME=$UPS_NAME"
  echo "This host will shut down cleanly when the UPS reports low battery."
else
  echo "NUT is installed but can't read the UPS yet. Try unplugging and replugging"
  echo "the UPS USB cable, wait 10 seconds, then run:  upsc $UPS_NAME@localhost"
  echo "Driver log:  journalctl -u nut-driver@$UPS_NAME -n 30"
fi
