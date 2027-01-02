# homelab-dashboard

Personal home lab rack dashboard: internet and router, UPS power, network devices
and Proxmox at a glance. Node backend polls the devices; React frontend shows it.

| Card | Source | Shows |
|---|---|---|
| Internet | Omada ER605 over SNMP | WAN up/down, live download/upload, history, uptime |
| Power | UPS through a NUT server | Status, battery %, runtime, load in % and watts |
| Network | `ping` from the VM | Each device up/down, latency, last seen |
| Proxmox | Proxmox API token (read-only) | Host CPU/RAM/disk, storage, every VM and container |
| Home | Home Assistant REST API | TVs (on/off, app) and washer/dryer status |

Plus: the Internet card pings public servers to tell a real outage from a link that's merely up,
and counts devices connected to your network (from the router's ARP table).

### Phone alerts

Alerts go through [ntfy](https://ntfy.sh): install the app, subscribe to a long random topic name,
and put the same name in `NTFY_TOPIC`. You'll get a message when:

- the internet goes down / comes back (with how long it was out)
- the UPS switches to battery, power returns, or the battery runs low
- a device in `DEVICES` goes offline / comes back
- Proxmox stops responding
- the washer or dryer finishes (entities in `ALERT_DONE_ENTITIES`)

A change has to show up on two checks in a row before it alerts, so blips don't spam you.
Alerts that can't be sent during an outage are held and delivered, in order, once the
internet is back. Test with `curl -X POST http://<vm-ip>:8080/api/alerts/test`.

Every card is optional. Anything not configured shows what to set.

## Setup on the VM

```bash
sudo apt-get install -y git
sudo git clone https://github.com/mrenfro/homelab-dashboard.git /opt/homelab-dashboard
sudo bash /opt/homelab-dashboard/deploy/setup-vm.sh
```

The script installs Node.js 24, builds the app, starts it on port **8080** and
turns on auto-updates. Run it again any time; it skips what's already done.
Then open `http://<vm-ip>:8080`.

## Settings (`/opt/homelab-dashboard/.env`)

```bash
sudo nano /opt/homelab-dashboard/.env
sudo systemctl restart homelab-dashboard
```

`.env` stays on the VM and is never committed (this repo is public).
See `.env.example` for every option.

**Proxmox** – Datacenter → Permissions → API Tokens → Add (for example `root@pam`, ID `dashboard`).
Untick *Privilege Separation*, or add a permission for the token with role `PVEAuditor` on `/`.
Put the ID (`root@pam!dashboard`) and the secret in `PROXMOX_TOKEN_ID` and `PROXMOX_TOKEN_SECRET`.

**Router** – In the ER605 web UI: System Tools → SNMP → enable, with a read-only community.
Set `ROUTER_HOST` and `ROUTER_SNMP_COMMUNITY`. If the wrong port shows as WAN, set `ROUTER_WAN_INTERFACE`.

**UPS** – Whatever the UPS USB cable plugs into runs a NUT server. If that's the Proxmox host,
run this in its shell (as root); it also shuts the host down cleanly on low battery:

```bash
wget -qO /tmp/nut.sh https://raw.githubusercontent.com/mrenfro/homelab-dashboard/main/deploy/nut/setup-proxmox-nut.sh
bash /tmp/nut.sh
```

Then set `NUT_HOST` to that machine's IP and `NUT_UPS_NAME=ups`.

**Devices** – `DEVICES=Switch=192.168.0.2, Wi-Fi AP=192.168.0.3, NAS=192.168.0.20`

## Servers card (CPU, memory, disk)

Shows CPU, memory and every disk (system disk plus data mounts under /srv, /mnt, /media, such as a NAS share)
for any Linux machine running node_exporter:

1. On the machine: `sudo apt install -y prometheus-node-exporter` (serves http://<ip>:9100/metrics)
2. On the dashboard VM, add it to `SERVERS` in `.env`, e.g. `SERVERS=Media Server=192.168.0.115`, then restart.

A phone alert goes out when a disk passes `ALERT_DISK_PERCENT` (default 90%).

## Showing it on the rack screen (Proxmox host HDMI)

The touchscreen is plugged into the Proxmox host, which has no desktop. This script adds a
minimal kiosk to the host: `cage` (a tiny Wayland display) plus Chromium full-screen,
running as an unprivileged `kiosk` user that logs in automatically on the physical console only.
It waits for the dashboard VM after a reboot and restarts the browser if it ever closes.
SSH, the web UI and the other consoles (Ctrl+Alt+F2) are unchanged.

On the **Proxmox host** shell (web UI → your node → Shell), as root:

```bash
wget -qO /tmp/kiosk.sh https://raw.githubusercontent.com/mrenfro/homelab-dashboard/main/deploy/kiosk/setup-proxmox-kiosk.sh
bash /tmp/kiosk.sh http://<dashboard-vm-ip>:8080
```

If the picture is sideways (some 1280×400 panels report as 400×1280), run it again with a
rotation: `bash /tmp/kiosk.sh http://<dashboard-vm-ip>:8080 1` (1 = 90°, 2 = 180°, 3 = 270°).

The dashboard picks its layout from the screen shape: a one-row strip on very wide, short
screens like a 1280×400 rack display, a compact two-row view on 1024×600, and the full layout
on phones and desktops.

Undo with `bash /tmp/kiosk.sh --remove`. Open screens reload themselves when a new version
is deployed, so the kiosk never needs touching.

## How updates reach the VM

```
Claude / you  --push-->  GitHub (main)  <--pull every 2 min--  Ubuntu VM (Proxmox)
```

A systemd timer fetches `main`; when there's a new commit it runs `npm ci`, builds the
web app and restarts the dashboard. If a build fails, the next run tries again.
Nothing on the home network has to be reachable from the internet.

| Task | Command |
|---|---|
| Dashboard logs | `journalctl -u homelab-dashboard -f` |
| Update logs | `journalctl -u homelab-dashboard-update -n 50` |
| Pull right now | `sudo systemctl start homelab-dashboard-update` |
| Which commit is running | `git -C /opt/homelab-dashboard log -1 --oneline` |

Make code changes through GitHub, not on the VM: each update resets tracked files to
match `main`. Local-only files such as `.env` and `data/` are kept.

## Developing

```bash
npm install
npm run demo        # API with fake data on :8080
npm run dev:web     # Vite dev server, proxies /api to :8080
npm run build       # production build into web/dist
```

## Layout

- `server/` – Express API (`/api/status`) and collectors (`proxmox`, `router`, `ups`, `devices`, `demo`)
- `web/` – React + Vite frontend
- `deploy/` – VM setup, update job and systemd units
- `deploy/kiosk/` – kiosk setup for the Proxmox host's HDMI screen
- `deploy/nut/` – UPS (NUT server) setup for the Proxmox host
