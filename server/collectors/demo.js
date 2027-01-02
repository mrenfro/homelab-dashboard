// Fake but realistic data, shaped exactly like the real collectors.
// Run with DEMO_MODE=true to see the dashboard before anything is configured.

const GB = 1024 ** 3;
const jitter = (base, spread) => Math.max(0, base + (Math.random() - 0.5) * 2 * spread);
const series = (n, base, spread) => Array.from({ length: n }, () => Math.round(jitter(base, spread)));

export function createDemoCollectors() {
  const cpuHist = series(40, 14, 8);
  const rx = series(40, 42e6, 30e6);
  const tx = series(40, 6e6, 4e6);
  const started = Date.now() - 6 * 86400e3;

  const proxmox = {
    key: 'proxmox', title: 'Proxmox', configured: true, intervalMs: 3000,
    async poll() {
      cpuHist.push(Math.round(jitter(14, 8))); cpuHist.shift();
      const up = Math.floor((Date.now() - started) / 1000);
      return {
        nodes: [{ name: 'pve', online: true, cpu: cpuHist.at(-1), cpuHistory: [...cpuHist], cores: 4, memUsed: jitter(9.4, 0.3) * GB, memTotal: 16 * GB, diskUsed: 61 * GB, diskTotal: 233 * GB, uptime: up }],
        guests: [
          { id: 100, name: 'homeassistant', kind: 'VM', node: 'pve', running: true, status: 'running', cpu: jitter(4, 2), memUsed: 2.6 * GB, memTotal: 4 * GB, uptime: up },
          { id: 101, name: 'dashboard', kind: 'VM', node: 'pve', running: true, status: 'running', cpu: jitter(2, 1), memUsed: 1.1 * GB, memTotal: 2 * GB, uptime: up },
          { id: 102, name: 'jellyfin', kind: 'CT', node: 'pve', running: true, status: 'running', cpu: jitter(9, 6), memUsed: 1.8 * GB, memTotal: 4 * GB, uptime: up - 3600 },
          { id: 103, name: 'adguard', kind: 'CT', node: 'pve', running: true, status: 'running', cpu: jitter(1, 0.5), memUsed: 0.2 * GB, memTotal: 0.5 * GB, uptime: up },
          { id: 110, name: 'win11-test', kind: 'VM', node: 'pve', running: false, status: 'stopped', cpu: 0, memUsed: 0, memTotal: 8 * GB, uptime: 0 },
        ],
        storage: [
          { name: 'local-lvm', node: 'pve', used: 61 * GB, total: 141 * GB, active: true },
          { name: 'nas-backups', node: 'pve', used: 412 * GB, total: 1800 * GB, active: true },
        ],
      };
    },
  };

  const router = {
    key: 'router', title: 'Router', configured: true, intervalMs: 3000,
    async poll() {
      const r = jitter(42e6, 30e6); const t = jitter(6e6, 4e6);
      rx.push(Math.round(r)); rx.shift(); tx.push(Math.round(t)); tx.shift();
      return {
        name: 'ER605', model: 'TP-Link Omada ER605', uptime: Math.floor((Date.now() - started) / 1000) + 86400 * 12,
        wan: { name: 'WAN1', index: 1, up: true, rxBps: r, txBps: t },
        history: { rx: [...rx], tx: [...tx] },
        clients: 23,
        clientList: [],
        interfaces: [{ index: 1, name: 'WAN1', up: true }, { index: 2, name: 'LAN1', up: true }],
      };
    },
  };

  const ups = {
    key: 'ups', title: 'UPS', configured: true, intervalMs: 3000,
    async poll() {
      return {
        name: 'cyberpower', model: 'CyberPower CP850AVRLCD', status: ['Online'], onBattery: false, lowBattery: false,
        charge: 100, runtime: Math.round(jitter(2640, 60)), load: Math.round(jitter(17, 2)), inputVoltage: Math.round(jitter(121, 1)), outputVoltage: 121, nominalWatts: 510,
      };
    },
  };

  const devices = {
    key: 'devices', title: 'Network devices', configured: true, intervalMs: 3000,
    async poll() {
      const d = (name, host, ms) => ({ name, host, up: ms !== null, latencyMs: ms === null ? null : +jitter(ms, ms / 3).toFixed(1), lastSeen: ms === null ? Date.now() - 7200e3 : Date.now() });
      return {
        devices: [
          d('ER605 router', '192.168.0.1', 0.6), d('UGREEN switch', '192.168.0.2', 0.8), d('Wi-Fi AP', '192.168.0.3', 1.4),
          d('Proxmox (Dell 1)', '192.168.0.10', 0.4), d('Web server (Dell 2)', '192.168.0.11', 0.5), d('NAS', '192.168.0.20', null),
        ],
      };
    },
  };

  const reach = {
    key: 'reach', title: 'Internet check', configured: true, intervalMs: 3000, hidden: true,
    async poll() { return { up: true, latencyMs: +jitter(14, 3).toFixed(1), downSince: null, targets: ['1.1.1.1', '8.8.8.8'] }; },
  };

  const washerStart = Date.now();
  const homeassistant = {
    key: 'homeassistant', title: 'Home', configured: true, intervalMs: 3000,
    async poll() {
      const left = Math.max(0, 38 - Math.floor((Date.now() - washerStart) / 60000));
      const row = (id, name, kind, state, label, detail, active) => ({ id, name, kind, state, label, detail, active, changed: null });
      return {
        entities: [
          row('media_player.living_room_tv', 'Living Room TV', 'tv', 'playing', 'Playing', 'Netflix', true),
          row('media_player.bedroom_tv', 'Bedroom TV', 'tv', 'off', 'Off', '', false),
          row('sensor.washer_run_state', 'Washer', 'laundry', 'running', 'Running', '', true),
          row('sensor.washer_remaining_time', 'Washer remaining', 'laundry', String(left), `${left} min`, '', left > 0),
          row('sensor.dryer_run_state', 'Dryer', 'laundry', 'end', 'Done', '', false),
        ],
      };
    },
  };

  const servers = {
    key: 'servers', title: 'Servers', configured: true, intervalMs: 3000,
    async poll() {
      const up = Math.floor((Date.now() - started) / 1000);
      return {
        servers: [
          { name: 'Media Server', host: '192.168.0.115', ok: true, hostname: 'mediaserver', cores: 6, cpu: jitter(7, 5), load1: 0.4, memTotal: 15.5 * GB, memUsed: jitter(2.9, 0.3) * GB, uptime: up,
            disks: [{ mount: '/', label: 'System disk', network: false, total: 228 * GB, used: 41 * GB }, { mount: '/srv/media', label: '/srv/media', network: true, total: 3600 * GB, used: 1290 * GB }] },
          { name: 'Web server', host: '192.168.0.11', ok: true, hostname: 'web', cores: 4, cpu: jitter(3, 2), load1: 0.1, memTotal: 7.6 * GB, memUsed: jitter(2.1, 0.2) * GB, uptime: up - 3600 * 30,
            disks: [{ mount: '/', label: 'System disk', network: false, total: 117 * GB, used: 96 * GB }] },
        ],
      };
    },
  };

  return [proxmox, router, reach, ups, devices, homeassistant, servers];
}
