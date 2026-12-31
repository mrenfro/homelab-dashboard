# homelab-dashboard

Personal home lab rack dashboard: router, Wi-Fi, switch, servers, NAS and UPS at a glance.

## How updates reach the VM

```
Claude / you  --push-->  GitHub (main)  <--pull every 2 min--  Ubuntu VM (Proxmox)
```

The VM pulls from GitHub on a systemd timer, so nothing on the home network
has to be reachable from the internet.

### One-time setup on the VM

```bash
sudo apt-get install -y git
sudo git clone https://github.com/mrenfro/homelab-dashboard.git /opt/homelab-dashboard
sudo bash /opt/homelab-dashboard/deploy/setup-vm.sh
```

### Day to day

| Task | Command |
|---|---|
| See when it last checked | `systemctl list-timers homelab-dashboard-update.timer` |
| Read update logs | `journalctl -u homelab-dashboard-update -n 50` |
| Pull right now | `sudo systemctl start homelab-dashboard-update` |
| Which commit is running | `git -C /opt/homelab-dashboard log -1 --oneline` |

Make code changes through GitHub, not on the VM: each update resets tracked
files to match `main`. Local-only files such as `.env` and `data/` are kept.

## Files

- `deploy/setup-vm.sh` – one-time VM setup (service user, clone, timer)
- `deploy/update.sh` – fetches `main` and applies new commits
- `deploy/post-update.sh` – build and restart steps after each update
- `deploy/systemd/` – the update service and timer
