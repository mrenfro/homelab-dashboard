// Reads settings from environment variables (.env on the VM).
// Every collector is optional: leave its settings blank and the card shows "not set up".

const env = process.env;

const bool = (v, dflt = false) => (v === undefined || v === '' ? dflt : /^(1|true|yes|on)$/i.test(v));
const int = (v, dflt) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? dflt : Number(v));

// DEVICES="Switch=192.168.0.2, Wi-Fi AP=192.168.0.3, NAS=192.168.0.20"
function parseDevices(raw) {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const i = entry.indexOf('=');
      const name = i > 0 ? entry.slice(0, i).trim() : entry;
      const host = i > 0 ? entry.slice(i + 1).trim() : entry;
      return { name, host };
    })
    .filter((d) => /^[A-Za-z0-9.\-:]+$/.test(d.host));
}

export const config = {
  port: int(env.PORT, 8080),
  demo: bool(env.DEMO_MODE),

  proxmox: {
    url: (env.PROXMOX_URL || '').replace(/\/+$/, ''), // https://192.168.0.10:8006
    tokenId: env.PROXMOX_TOKEN_ID || '', // dashboard@pve!dashboard
    tokenSecret: env.PROXMOX_TOKEN_SECRET || '',
    insecure: bool(env.PROXMOX_INSECURE_TLS, true), // Proxmox ships a self-signed cert
    intervalMs: int(env.PROXMOX_INTERVAL_MS, 10000),
  },

  router: {
    host: env.ROUTER_HOST || '', // 192.168.0.1
    community: env.ROUTER_SNMP_COMMUNITY || 'public',
    wanInterface: env.ROUTER_WAN_INTERFACE || '', // name or ifIndex; blank = auto
    intervalMs: int(env.ROUTER_INTERVAL_MS, 5000),
  },

  ups: {
    host: env.NUT_HOST || '', // machine running the NUT server
    port: int(env.NUT_PORT, 3493),
    name: env.NUT_UPS_NAME || '', // blank = first UPS the server lists
    intervalMs: int(env.NUT_INTERVAL_MS, 10000),
  },

  devices: {
    list: parseDevices(env.DEVICES),
    intervalMs: int(env.DEVICES_INTERVAL_MS, 15000),
  },
};
