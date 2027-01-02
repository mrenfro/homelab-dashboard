// Phone alerts through ntfy (https://ntfy.sh): install the ntfy app, subscribe to your topic.
// Watches the collectors' state and sends a message when something changes and stays changed.
// While the internet is down, messages are queued and sent when it comes back.

const CONFIRM = 2; // a change must be seen this many times in a row before alerting

export function createAlerts(cfg, { log = console } = {}) {
  const enabled = Boolean(cfg.ntfyTopic);
  const conds = new Map(); // key -> { active, count, since }
  const queue = [];
  const laundryLast = new Map();
  let timer = null;

  async function send({ title, message, priority = 3, tags = [] }, queuedAt = null) {
    if (!enabled) return { ok: false, error: 'Alerts are off: set NTFY_TOPIC' };
    const body = queuedAt ? `${message}\n(Held while offline since ${clock(queuedAt)})` : message;
    try {
      const res = await fetch(`${cfg.ntfyServer}/${encodeURIComponent(cfg.ntfyTopic)}`, {
        method: 'POST',
        body,
        headers: {
          Title: title,
          Priority: String(priority),
          Tags: tags.join(','),
          ...(cfg.ntfyToken ? { Authorization: `Bearer ${cfg.ntfyToken}` } : {}),
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`ntfy ${res.status} ${res.statusText}`);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.cause?.code || err?.message || String(err) };
    }
  }

  // Everything goes through the queue so messages always arrive in order,
  // e.g. "Internet is down" (held during the outage) before "Internet is back".
  let chain = Promise.resolve();
  function notify(msg) {
    log.log?.(`[alert] ${msg.title}: ${msg.message}`);
    queue.push({ msg, at: Date.now(), tries: 0 });
    if (queue.length > 30) queue.shift();
    return flush();
  }

  function flush() {
    chain = chain.then(async () => {
      while (queue.length) {
        const item = queue[0];
        const held = item.tries > 0 ? item.at : null;
        const r = await send(item.msg, held);
        if (!r.ok) {
          if (item.tries === 0) log.warn?.(`[alert] couldn't send (${r.error}); will retry`);
          item.tries += 1;
          return;
        }
        queue.shift();
      }
    });
    return chain;
  }

  // Track a yes/no condition; call onOn/onOff once it has held for CONFIRM separate readings.
  // `stamp` is the collector's updatedAt, so the same reading is never counted twice
  // (evaluate runs after every collector, not just the one that changed).
  // Everything starts out "normal", so a "back" alert only ever follows a "down" alert.
  function track(key, stamp, isOn, onOn, onOff) {
    let c = conds.get(key);
    if (!c) {
      c = { active: false, count: 0, since: Date.now(), stamp: null };
      conds.set(key, c);
    }
    if (stamp == null || stamp === c.stamp) return;
    c.stamp = stamp;
    if (isOn === c.active) {
      c.count = 0;
      return;
    }
    c.count += 1;
    if (c.count === 1) c.pendingSince = Date.now();
    if (c.count >= CONFIRM) {
      // how long the previous state lasted, measured from when the change was first seen
      const duration = c.pendingSince - c.since;
      c.active = isOn;
      c.count = 0;
      c.since = c.pendingSince;
      (isOn ? onOn : onOff)?.(duration);
    }
  }

  // Called after any collector updates, with the whole state object.
  function evaluate(state) {
    if (!enabled) return;
    const router = state.router;
    const reach = state.reach;
    const ups = state.ups;

    // Internet: the ping check is the truth; the WAN link state backs it up
    if (reach?.configured && reach.data) {
      const down = reach.data.up === false || (router?.data?.wan && router.data.wan.up === false);
      track('internet', reach.updatedAt, down,
        () => notify({ title: 'Internet is down', message: 'Your home internet stopped responding.', priority: 4, tags: ['warning', 'globe_with_meridians'] }),
        (d) => notify({ title: 'Internet is back', message: `Connection restored after ${dur(d)}.`, priority: 3, tags: ['white_check_mark'] }));
    }

    if (ups?.configured && ups.data) {
      const u = ups.data;
      const left = u.runtime != null ? `, about ${Math.round(u.runtime / 60)} min left` : '';
      track('ups-battery', ups.updatedAt, Boolean(u.onBattery),
        () => notify({ title: 'Power outage: UPS on battery', message: `Running on battery at ${u.charge ?? '?'}%${left}.`, priority: 4, tags: ['zap', 'battery'] }),
        (d) => notify({ title: 'Power restored', message: `UPS back on wall power after ${dur(d)}. Battery ${u.charge ?? '?'}%.`, tags: ['electric_plug'] }));
      track('ups-low', ups.updatedAt, Boolean(u.lowBattery),
        () => notify({ title: 'UPS battery low', message: 'The Proxmox host is shutting down to protect your VMs.', priority: 5, tags: ['rotating_light'] }),
        null);
    }

    if (cfg.devices && state.devices?.data?.devices) {
      for (const d of state.devices.data.devices) {
        track(`dev:${d.host}`, state.devices.updatedAt, !d.up,
          () => notify({ title: `${d.name} is offline`, message: `${d.name} (${d.host}) stopped responding.`, priority: 3, tags: ['red_circle'] }),
          (t) => notify({ title: `${d.name} is back`, message: `${d.name} is online again after ${dur(t)}.`, priority: 2, tags: ['green_circle'] }));
      }
    }

    if (state.proxmox?.configured) {
      track('proxmox', state.proxmox.updatedAt, Boolean(state.proxmox.error),
        () => notify({ title: 'Proxmox not responding', message: state.proxmox.error || 'The dashboard lost contact with Proxmox.', priority: 4, tags: ['warning'] }),
        (d) => notify({ title: 'Proxmox is back', message: `Responding again after ${dur(d)}.`, tags: ['white_check_mark'] }));
    }

    // A server disk filling up (and recovering)
    if (cfg.diskPct > 0) {
      for (const srv of state.servers?.data?.servers || []) {
        for (const d of srv.disks || []) {
          const p = d.total ? Math.round((d.used / d.total) * 100) : 0;
          track(`disk:${srv.host}:${d.mount}`, state.servers.updatedAt, p >= cfg.diskPct,
            () => notify({ title: `${srv.name} disk almost full`, message: `${d.label} is ${p}% full (${gb(d.total - d.used)} free).`, priority: 4, tags: ['floppy_disk', 'warning'] }),
            () => notify({ title: `${srv.name} disk OK again`, message: `${d.label} is back under ${cfg.diskPct}% (${p}% used).`, priority: 2, tags: ['white_check_mark'] }));
        }
      }
    }

    // Washer/dryer finished: an entity listed in ALERT_DONE_ENTITIES goes from active to idle
    for (const row of state.homeassistant?.data?.entities || []) {
      if (!cfg.laundry.includes(row.id)) continue;
      const was = laundryLast.get(row.id);
      laundryLast.set(row.id, row.active);
      if (was === true && row.active === false) {
        notify({ title: `${row.name} finished`, message: `${row.name} is done.`, priority: 3, tags: ['basket'] });
      }
    }
  }

  function start() {
    if (enabled && !timer) timer = setInterval(flush, 30000);
  }

  return {
    enabled,
    evaluate,
    start,
    test: () => send({ title: 'Homelab dashboard', message: 'Test alert: notifications are working.', tags: ['tada'] }),
    queued: () => queue.length,
    flush,
  };
}

function dur(ms) {
  const s = Math.round(ms / 1000);
  if (s < 90) return `${s} seconds`;
  const m = Math.round(s / 60);
  if (m < 90) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

const gb = (b) => `${(b / 1024 ** 3).toFixed(b >= 100 * 1024 ** 3 ? 0 : 1)} GB`;
const clock = (t) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
