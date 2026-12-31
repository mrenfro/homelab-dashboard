// Proxmox VE: host CPU/RAM/disk, VMs and containers, storage.
// Uses one read-only API token (PVEAuditor role is enough).
import { fetch, Agent } from 'undici';

export function createProxmox(cfg) {
  const configured = Boolean(cfg.url && cfg.tokenId && cfg.tokenSecret);
  const dispatcher = new Agent({ connect: { rejectUnauthorized: !cfg.insecure }, headersTimeout: 8000, bodyTimeout: 8000 });
  const history = new Map(); // node -> cpu % samples

  async function api(path) {
    const res = await fetch(`${cfg.url}/api2/json${path}`, {
      dispatcher,
      headers: { Authorization: `PVEAPIToken=${cfg.tokenId}=${cfg.tokenSecret}` },
      signal: AbortSignal.timeout(9000),
    });
    if (res.status === 401) throw new Error('Proxmox rejected the API token (401)');
    if (!res.ok) throw new Error(`Proxmox API ${res.status} ${res.statusText}`);
    return (await res.json()).data;
  }

  async function poll() {
    const resources = await api('/cluster/resources');
    const nodes = resources
      .filter((r) => r.type === 'node')
      .map((n) => {
        const cpu = n.status === 'online' ? round(n.cpu * 100, 1) : 0;
        const h = history.get(n.node) || [];
        h.push(cpu);
        if (h.length > 60) h.shift();
        history.set(n.node, h);
        return {
          name: n.node,
          online: n.status === 'online',
          cpu,
          cpuHistory: [...h],
          cores: n.maxcpu,
          memUsed: n.mem,
          memTotal: n.maxmem,
          diskUsed: n.disk,
          diskTotal: n.maxdisk,
          uptime: n.uptime,
        };
      });

    const guests = resources
      .filter((r) => r.type === 'qemu' || r.type === 'lxc')
      .filter((g) => !g.template)
      .map((g) => ({
        id: g.vmid,
        name: g.name || `${g.type}-${g.vmid}`,
        kind: g.type === 'qemu' ? 'VM' : 'CT',
        node: g.node,
        running: g.status === 'running',
        status: g.status,
        cpu: round((g.cpu || 0) * 100, 1),
        memUsed: g.mem || 0,
        memTotal: g.maxmem || 0,
        uptime: g.uptime || 0,
      }))
      .sort((a, b) => Number(b.running) - Number(a.running) || a.id - b.id);

    const storage = resources
      .filter((r) => r.type === 'storage' && r.maxdisk > 0)
      .map((s) => ({ name: s.storage, node: s.node, used: s.disk, total: s.maxdisk, active: s.status === 'available' }));

    return { nodes, guests, storage };
  }

  return { key: 'proxmox', title: 'Proxmox', configured, intervalMs: cfg.intervalMs, poll };
}

const round = (n, d = 0) => Math.round(n * 10 ** d) / 10 ** d;
