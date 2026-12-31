// Up/down and latency for any device on the network, using the system ping.
import { execFile } from 'node:child_process';

export function createDevices(cfg) {
  const configured = cfg.list.length > 0;
  const lastSeen = new Map();

  async function poll() {
    const results = await Promise.all(
      cfg.list.map(async (d) => {
        const ms = await ping(d.host);
        if (ms !== null) lastSeen.set(d.host, Date.now());
        return { name: d.name, host: d.host, up: ms !== null, latencyMs: ms, lastSeen: lastSeen.get(d.host) || null };
      }),
    );
    return { devices: results };
  }

  return { key: 'devices', title: 'Network devices', configured, intervalMs: cfg.intervalMs, poll };
}

export function ping(host) {
  return new Promise((resolve, reject) => {
    execFile('ping', ['-c', '1', '-W', '2', host], { timeout: 4000 }, (err, stdout) => {
      if (err?.code === 'ENOENT') return reject(new Error('ping is not installed (sudo apt-get install iputils-ping)'));
      if (err) return resolve(null);
      const m = String(stdout).match(/time[=<]([\d.]+)\s*ms/);
      resolve(m ? Number(m[1]) : 0);
    });
  });
}
