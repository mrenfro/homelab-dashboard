// Is the internet actually reachable? The WAN link can be "up" while the ISP is down,
// so ping a couple of public servers; any reply counts.
import { ping } from './devices.js';

export function createReach(cfg) {
  const configured = cfg.targets.length > 0;
  let downSince = null;

  async function poll() {
    const results = await Promise.all(cfg.targets.map((h) => ping(h)));
    const ok = results.filter((ms) => ms !== null);
    const up = ok.length > 0;
    if (!up && !downSince) downSince = Date.now();
    if (up) downSince = null;
    return { up, latencyMs: up ? Math.min(...ok) : null, downSince, targets: cfg.targets };
  }

  return { key: 'reach', title: 'Internet check', configured, intervalMs: cfg.intervalMs, poll, hidden: true };
}
