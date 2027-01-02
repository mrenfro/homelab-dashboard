// CPU, memory, disk and uptime for Linux machines running node_exporter
// (sudo apt install prometheus-node-exporter  -> serves http://host:9100/metrics).
// SERVERS="Media Server=192.168.0.115, Web server=192.168.0.11:9100"

// Disks worth showing: the system disk plus anything mounted for data
// (for example the NAS once it is mounted at /srv/media).
const DATA_MOUNT = /^\/(srv|mnt|media|data|storage)(\/|$)/;
const SKIP_FS = /^(tmpfs|devtmpfs|overlay|squashfs|ramfs|autofs|nsfs|fuse\..*)$/;

export function createServers(cfg) {
  const configured = cfg.list.length > 0;
  const lastCpu = new Map(); // host -> { total, idle }

  async function pollOne(s) {
    const target = s.host.includes(':') ? s.host : `${s.host}:9100`;
    let text;
    try {
      const res = await fetch(`http://${target}/metrics`, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      text = await res.text();
    } catch (err) {
      return { name: s.name, host: s.host, ok: false, error: explain(err, target) };
    }
    const m = parseMetrics(text);

    // CPU: share of non-idle time since the previous reading
    let total = 0;
    let idle = 0;
    const cpus = new Set();
    for (const r of m.get('node_cpu_seconds_total') || []) {
      total += r.value;
      if (r.labels.mode === 'idle' || r.labels.mode === 'iowait') idle += r.value;
      cpus.add(r.labels.cpu);
    }
    const prev = lastCpu.get(s.host);
    lastCpu.set(s.host, { total, idle });
    const dt = prev ? total - prev.total : 0;
    const cpu = prev && dt > 0 ? Math.max(0, Math.min(100, (1 - (idle - prev.idle) / dt) * 100)) : null;

    const one = (name) => m.get(name)?.[0]?.value;
    const memTotal = one('node_memory_MemTotal_bytes') ?? null;
    const memAvail = one('node_memory_MemAvailable_bytes') ?? null;

    const size = new Map();
    const avail = new Map();
    for (const r of m.get('node_filesystem_size_bytes') || []) {
      const { mountpoint: mp, fstype } = r.labels;
      if (!mp || SKIP_FS.test(fstype || '')) continue;
      if (mp === '/' || DATA_MOUNT.test(mp)) size.set(mp, { value: r.value, fstype });
    }
    for (const r of m.get('node_filesystem_avail_bytes') || []) avail.set(r.labels.mountpoint, r.value);
    const disks = [...size.entries()]
      .filter(([, v]) => v.value > 0)
      .map(([mp, v]) => ({
        mount: mp,
        label: mp === '/' ? 'System disk' : mp,
        network: /^(nfs|nfs4|cifs|smb3)$/.test(v.fstype || ''),
        total: v.value,
        used: v.value - (avail.get(mp) ?? 0),
      }))
      .sort((a, b) => (a.mount === '/' ? -1 : b.mount === '/' ? 1 : a.mount.localeCompare(b.mount)));

    const boot = one('node_boot_time_seconds');
    const nowSec = one('node_time_seconds') ?? Date.now() / 1000;
    const hostname = (m.get('node_uname_info') || [])[0]?.labels.nodename || null;

    return {
      name: s.name,
      host: s.host,
      ok: true,
      hostname,
      cores: cpus.size || null,
      cpu,
      load1: one('node_load1') ?? null,
      memTotal,
      memUsed: memTotal != null && memAvail != null ? memTotal - memAvail : null,
      disks,
      uptime: boot ? Math.max(0, Math.round(nowSec - boot)) : null,
    };
  }

  async function poll() {
    const servers = await Promise.all(cfg.list.map(pollOne));
    if (servers.every((s) => !s.ok)) {
      throw new Error(servers.length === 1 ? servers[0].error : 'No server answered. Is node_exporter installed? (sudo apt install prometheus-node-exporter)');
    }
    return { servers };
  }

  return { key: 'servers', title: 'Servers', configured, intervalMs: cfg.intervalMs, poll };
}

// Minimal Prometheus text-format reader: name{labels} value
export function parseMetrics(text) {
  const out = new Map();
  for (const line of text.split('\n')) {
    if (!line || line[0] === '#') continue;
    const m = line.match(/^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{(.*)\})?\s+(\S+)/);
    if (!m) continue;
    const value = Number(m[4]);
    if (Number.isNaN(value)) continue;
    const labels = {};
    if (m[3]) {
      for (const l of m[3].matchAll(/([a-zA-Z_][a-zA-Z0-9_]*)="((?:[^"\\]|\\.)*)"/g)) labels[l[1]] = l[2].replace(/\\(.)/g, '$1');
    }
    if (!out.has(m[1])) out.set(m[1], []);
    out.get(m[1]).push({ labels, value });
  }
  return out;
}

function explain(err, target) {
  const code = err?.cause?.code || err?.code;
  if (code === 'ECONNREFUSED') return `Nothing answering at ${target}. Install node_exporter there: sudo apt install prometheus-node-exporter`;
  if (err?.name === 'TimeoutError' || code === 'UND_ERR_CONNECT_TIMEOUT') return `${target} did not answer (firewall? powered off?)`;
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') return `${target} is unreachable`;
  return `${target}: ${err?.message || err}`;
}
