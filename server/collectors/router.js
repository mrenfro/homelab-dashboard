// Omada ER605 (or any router) over SNMP v2c: WAN link state, live throughput, uptime.
// Turn SNMP on in the ER605 under System Tools > SNMP (standalone mode).
import snmp from 'net-snmp';

const OID = {
  sysDescr: '1.3.6.1.2.1.1.1.0',
  sysUpTime: '1.3.6.1.2.1.1.3.0',
  sysName: '1.3.6.1.2.1.1.5.0',
  ifDescr: '1.3.6.1.2.1.2.2.1.2',
  ifOperStatus: '1.3.6.1.2.1.2.2.1.8',
  ifInOctets: '1.3.6.1.2.1.2.2.1.10',
  ifOutOctets: '1.3.6.1.2.1.2.2.1.16',
  ifName: '1.3.6.1.2.1.31.1.1.1.1',
  ifHCInOctets: '1.3.6.1.2.1.31.1.1.1.6',
  ifHCOutOctets: '1.3.6.1.2.1.31.1.1.1.10',
  // ARP table: every device the router has seen recently (wired and Wi-Fi)
  arpPhys: '1.3.6.1.2.1.4.22.1.2',
  arpType: '1.3.6.1.2.1.4.22.1.4',
};
const CLIENTS_EVERY_MS = 30000;

export function createRouter(cfg) {
  const configured = Boolean(cfg.host);
  // Some routers (the ER605 included) only refresh their counters every 10-20 s.
  // Measure between counter changes so the rate doesn't flip between 0 and a spike.
  let last = null; // { t, rx, tx, index } when the counters last moved
  let rate = { rx: null, tx: null };
  const STALE_MS = 45000;
  const hist = { rx: [], tx: [] };
  let clients = { at: 0, count: null, list: [] };

  function session() {
    return snmp.createSession(cfg.host, cfg.community, { version: snmp.Version2c, timeout: 3000, retries: 1 });
  }

  function get(s, oids) {
    return new Promise((resolve, reject) => {
      s.get(oids, (err, vbs) => {
        if (err) return reject(err);
        resolve(vbs.map((vb) => (snmp.isVarbindError(vb) ? null : vb.value)));
      });
    });
  }

  function walk(s, oid) {
    return new Promise((resolve) => {
      const out = new Map();
      s.subtree(
        oid,
        20,
        (vbs) => {
          for (const vb of vbs) {
            if (snmp.isVarbindError(vb)) continue;
            out.set(Number(vb.oid.split('.').pop()), vb.value);
          }
        },
        () => resolve(out), // a missing table just comes back empty
      );
    });
  }

  // like walk(), but keeps the whole index (ARP rows are indexed by ifIndex.a.b.c.d)
  function walkFull(s, oid) {
    return new Promise((resolve) => {
      const out = new Map();
      s.subtree(oid, 50, (vbs) => {
        for (const vb of vbs) if (!snmp.isVarbindError(vb)) out.set(vb.oid.slice(oid.length + 1), vb.value);
      }, () => resolve(out));
    });
  }

  async function readClients(s, wanIndex) {
    const [phys, type] = await Promise.all([walkFull(s, OID.arpPhys), walkFull(s, OID.arpType)]);
    if (phys.size === 0) return { count: null, list: [] }; // router doesn't publish its ARP table
    const seen = new Map();
    for (const [idx, mac] of phys) {
      const parts = idx.split('.');
      const ifIndex = Number(parts[0]);
      const ip = parts.slice(1).join('.');
      if (ifIndex === wanIndex || type.get(idx) === 2) continue; // skip the WAN side and invalid entries
      const m = Buffer.isBuffer(mac) ? [...mac].map((b) => b.toString(16).padStart(2, '0')).join(':') : String(mac);
      if (!m || /^(00:){5}00$|^(ff:){5}ff$/i.test(m)) continue;
      seen.set(ip, m);
    }
    const list = [...seen].map(([ip, mac]) => ({ ip, mac })).sort((a, b) => ipNum(a.ip) - ipNum(b.ip));
    return { count: list.length, list };
  }

  async function poll() {
    const s = session();
    try {
      // system info is nice to have; a router that hides it still reports traffic
      const [descr, uptimeTicks, name] = await get(s, [OID.sysDescr, OID.sysUpTime, OID.sysName]).catch((e) => {
        if (/timed? ?out/i.test(e?.message || e?.name || '')) throw new Error(`No SNMP reply from ${cfg.host}. Is SNMP on and the community right?`);
        return [null, null, null];
      });
      const [ifDescr, ifName, ifOper, hcIn, hcOut] = await Promise.all([
        walk(s, OID.ifDescr), walk(s, OID.ifName), walk(s, OID.ifOperStatus), walk(s, OID.ifHCInOctets), walk(s, OID.ifHCOutOctets),
      ]);
      const useHC = hcIn.size > 0;
      const inOct = useHC ? hcIn : await walk(s, OID.ifInOctets);
      const outOct = useHC ? hcOut : await walk(s, OID.ifOutOctets);

      const interfaces = [...ifDescr.keys()].map((index) => ({
        index,
        name: text(ifName.get(index)) || text(ifDescr.get(index)) || `if${index}`,
        descr: text(ifDescr.get(index)),
        up: ifOper.get(index) === 1,
        rx: toBig(inOct.get(index)),
        tx: toBig(outOct.get(index)),
      }));

      const wan = pickWan(interfaces, cfg.wanInterface);
      const now = Date.now();
      if (wan) {
        if (!last || last.index !== wan.index) {
          last = { t: now, rx: wan.rx, tx: wan.tx, index: wan.index };
          rate = { rx: null, tx: null };
        } else {
          const moved = wan.rx !== last.rx || wan.tx !== last.tx;
          const dt = (now - last.t) / 1000;
          if (moved || now - last.t > STALE_MS) {
            const dRx = wan.rx - last.rx;
            const dTx = wan.tx - last.tx;
            if (dt > 0 && dRx >= 0n && dTx >= 0n) {
              rate = { rx: Number(dRx * 8n) / dt, tx: Number(dTx * 8n) / dt };
              push(hist.rx, rate.rx);
              push(hist.tx, rate.tx);
            }
            last = { t: now, rx: wan.rx, tx: wan.tx, index: wan.index };
          }
        }
      }
      const rxBps = rate.rx;
      const txBps = rate.tx;

      if (now - clients.at > CLIENTS_EVERY_MS) {
        try {
          clients = { at: now, ...(await readClients(s, wan?.index)) };
        } catch {
          clients.at = now;
        }
      }

      return {
        name: text(name),
        model: text(descr),
        uptime: uptimeTicks == null ? null : Math.floor(Number(uptimeTicks) / 100),
        wan: wan ? { name: wan.name, index: wan.index, up: wan.up, rxBps, txBps } : null,
        history: { rx: [...hist.rx], tx: [...hist.tx] },
        clients: clients.count,
        clientList: clients.list,
        interfaces: interfaces.map(({ index, name: n, up }) => ({ index, name: n, up })),
      };
    } finally {
      s.close();
    }
  }

  return { key: 'router', title: 'Router', configured, intervalMs: cfg.intervalMs, poll };
}

function pickWan(ifs, want) {
  const real = ifs.filter((i) => !/(^|\/)lo$|^lo\b/i.test(i.name));
  if (want) {
    const n = Number(want);
    const hit = Number.isInteger(n)
      ? real.find((i) => i.index === n)
      : real.find((i) => i.name.toLowerCase() === want.toLowerCase() || i.descr.toLowerCase() === want.toLowerCase());
    if (hit) return hit;
  }
  const named = real.filter((i) => /wan/i.test(i.name) || /wan/i.test(i.descr));
  if (named.length) return named.find((i) => i.up) || named[0];
  // fall back to the busiest interface that is up
  return [...real].filter((i) => i.up).sort((a, b) => (b.rx + b.tx > a.rx + a.tx ? 1 : -1))[0] || null;
}

const ipNum = (ip) => ip.split('.').reduce((n, o) => n * 256 + Number(o), 0);

function push(arr, v) {
  arr.push(Math.round(v));
  if (arr.length > 60) arr.shift();
}

function text(v) {
  if (v == null) return '';
  return Buffer.isBuffer(v) ? v.toString('utf8').replace(/\0/g, '').trim() : String(v);
}

function toBig(v) {
  if (v == null) return 0n;
  if (Buffer.isBuffer(v)) return v.length ? BigInt(`0x${v.toString('hex')}`) : 0n;
  return BigInt(v);
}
