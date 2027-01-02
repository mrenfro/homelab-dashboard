import { useEffect, useState } from 'react';
import { Card, Meter, Sparkline, Big, Pill, Env } from './ui.jsx';
import { bytes, bits, duration, ago, pct, level } from './format.js';

const POLL_MS = 3000;

const Icon = {
  router: (
    <svg viewBox="0 0 24 24"><rect x="3" y="13" width="18" height="7" rx="2" /><path d="M7 16.5h.01M11 16.5h.01M8 9a6 6 0 0 1 8 0M5.5 6.5a9.5 9.5 0 0 1 13 0" /></svg>
  ),
  power: <svg viewBox="0 0 24 24"><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg>,
  server: (
    <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="7" rx="2" /><rect x="3" y="13" width="18" height="7" rx="2" /><path d="M7 7.5h.01M7 16.5h.01" /></svg>
  ),
  net: (
    <svg viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="5" rx="1" /><rect x="2" y="17" width="6" height="5" rx="1" /><rect x="16" y="17" width="6" height="5" rx="1" /><path d="M12 7v5M5 17v-3h14v3" /></svg>
  ),
  home: <svg viewBox="0 0 24 24"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /></svg>,
  tv: <svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="12" rx="2" /><path d="M8 21h8M12 17v4" /></svg>,
  laundry: <svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2" /><circle cx="12" cy="13" r="4.5" /><path d="M8 6.5h.01M11 6.5h.01" /></svg>,
  other: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" /></svg>,
  box: <svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M3 15h18M7 6h.01M7 12h.01M7 18h.01" /></svg>,
};

function useStatus() {
  const [status, setStatus] = useState(null);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let timer;
    let alive = true;
    let firstBuild = null;
    const tick = async () => {
      try {
        const res = await fetch('/api/status', { cache: 'no-store' });
        if (!res.ok) throw new Error(res.statusText);
        const json = await res.json();
        // a new version was deployed: reload so wall screens pick it up on their own
        if (json.build && json.build !== 'dev') {
          if (firstBuild && json.build !== firstBuild) return window.location.reload();
          firstBuild ||= json.build;
        }
        if (alive) { setStatus(json); setOffline(false); }
      } catch {
        if (alive) setOffline(true);
      } finally {
        if (alive) timer = setTimeout(tick, POLL_MS);
      }
    };
    tick();
    return () => { alive = false; clearTimeout(timer); };
  }, []);
  return { status, offline };
}

// Short, wide screens (like a 7" 1024x600 rack display) get a compact no-scroll layout
function useCompact() {
  const query = '(max-height: 680px) and (min-width: 760px)';
  const [compact, setCompact] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setCompact(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return compact;
}

function useClock() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function issues(s) {
  if (!s) return [];
  const out = [];
  for (const key of ['router', 'ups', 'proxmox', 'devices', 'homeassistant', 'servers']) {
    const sec = s[key];
    if (sec?.configured && sec.error) out.push(`${sec.title}: no data`);
  }
  if (s.router?.data?.wan && !s.router.data.wan.up) out.push('WAN link down');
  else if (s.reach?.data && !s.reach.data.up) out.push('Internet unreachable');
  if (s.ups?.data?.onBattery) out.push('UPS on battery');
  if (s.ups?.data?.lowBattery) out.push('UPS battery low');
  for (const d of s.devices?.data?.devices || []) if (!d.up) out.push(`${d.name} offline`);
  for (const n of s.proxmox?.data?.nodes || []) if (!n.online) out.push(`${n.name} offline`);
  for (const sv of s.servers?.data?.servers || []) {
    if (!sv.ok) { out.push(`${sv.name}: no stats`); continue; }
    for (const d of sv.disks || []) if (pct(d.used, d.total) >= 90) out.push(`${sv.name} disk ${Math.round(pct(d.used, d.total))}% full`);
  }
  return out;
}

export default function App() {
  const { status, offline } = useStatus();
  const now = useClock();
  const compact = useCompact();
  const problems = issues(status);

  return (
    <div className={`page${compact ? ' page--compact' : ''}`}>
      <header className="top">
        <div className="brand">
          <svg viewBox="0 0 32 32" className="brand__mark" aria-hidden="true"><path d="M16 2l12 7v14l-12 7-12-7V9z" /></svg>
          <h1>Homelab</h1>
          {status?.demo && <Pill tone="warn">Demo data</Pill>}
        </div>
        <div className="top__right">
          {offline ? (
            <Pill tone="bad">Dashboard server unreachable</Pill>
          ) : problems.length ? (
            <Pill tone="warn" title={problems.join('\n')}>{problems.length === 1 ? problems[0] : `${problems.length} issues`}</Pill>
          ) : status ? (
            <Pill tone="ok">All systems normal</Pill>
          ) : null}
          <time className="clock num">{new Date(now).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>
        </div>
      </header>

      <main className="grid">
        <RouterCard s={status?.router} reach={status?.reach} />
        <div className="stack">
          <UpsCard s={status?.ups} />
          <ServersCard s={status?.servers} compact={compact} />
        </div>
        <DevicesCard s={status?.devices} now={now} />
        <ProxmoxCard s={status?.proxmox} compact={compact} />
        <HomeCard s={status?.homeassistant} />
      </main>

      {problems.length > 1 && !compact && (
        <footer className="issues" aria-live="polite">
          {problems.map((p) => <span key={p}>{p}</span>)}
        </footer>
      )}
    </div>
  );
}

function RouterCard({ s, reach }) {
  const d = s?.data;
  const r = reach?.data;
  const rx = bits(d?.wan?.rxBps);
  const tx = bits(d?.wan?.txBps);
  return (
    <Card title="Internet" icon={Icon.router} section={s} meta={d?.name}>
      {{
        unset: <>Set <Env>ROUTER_HOST</Env> and turn on SNMP in the ER605 (System Tools → SNMP).</>,
        body: d && (
          <div className="router">
            <div className="router__status">
              {d.wan ? (
                <Pill tone={d.wan.up ? 'ok' : 'bad'}>{d.wan.up ? 'WAN up' : 'WAN down'} · {d.wan.name}</Pill>
              ) : (
                <Pill tone="warn">WAN port not found — set ROUTER_WAN_INTERFACE</Pill>
              )}
              {r && (r.up
                ? <Pill tone="ok">Online · {Math.round(r.latencyMs)} ms</Pill>
                : <Pill tone="bad">No internet</Pill>)}
              <span className="muted">Up {duration(d.uptime)}</span>
            </div>
            <div className="router__nums">
              <Big value={rx.value} unit={rx.unit} label="Download" tone="rx" />
              <Big value={tx.value} unit={tx.unit} label="Upload" tone="tx" />
            </div>
            <Sparkline series={[{ name: 'rx', tone: 'rx', values: d.history.rx }, { name: 'tx', tone: 'tx', values: d.history.tx }]} />
            {d.clients != null && (
              <div className="router__foot"><span className="num">{d.clients}</span> devices connected</div>
            )}
          </div>
        ),
      }}
    </Card>
  );
}

function UpsCard({ s }) {
  const d = s?.data;
  const tone = d?.lowBattery ? 'bad' : d?.onBattery ? 'warn' : 'ok';
  const watts = d?.nominalWatts && d?.load != null ? Math.round((d.nominalWatts * d.load) / 100) : null;
  return (
    <Card title="Power" icon={Icon.power} section={s} meta={d?.model}>
      {{
        unset: <>Set <Env>NUT_HOST</Env> to the machine the UPS USB cable is plugged into (running a NUT server).</>,
        body: d && (
          <div className="ups">
            <div className="ups__status">
              {d.status.map((st) => <Pill key={st} tone={tone}>{st}</Pill>)}
            </div>
            <div className="ups__nums">
              <Big value={d.charge ?? '–'} unit="%" label="Battery" tone={tone === 'ok' ? undefined : tone} />
              <Big value={d.runtime != null ? Math.round(d.runtime / 60) : '–'} unit="min" label="Runtime" />
            </div>
            <Meter label="Load" value={d.load} detail={watts != null ? `≈ ${watts} W of ${d.nominalWatts} W` : null} />
            {d.inputVoltage != null && <div className="muted small num">Input {d.inputVoltage} V</div>}
          </div>
        ),
      }}
    </Card>
  );
}

function ServersCard({ s, compact }) {
  const list = s?.data?.servers || [];
  const ok = list.filter((x) => x.ok).length;
  const num = (v) => (v == null ? '–' : `${Math.round(v)}%`);
  const tone = (v) => (v == null ? '' : ` t-${level(v)}`);
  return (
    <Card title="Servers" icon={Icon.box} section={s} meta={list.length ? `${ok}/${list.length} reporting` : null}>
      {{
        unset: <>Install node_exporter on each machine and list them in <Env>SERVERS</Env>, like <Env>Media Server=192.168.0.115</Env>.</>,
        body: compact ? (
          <table className="srvmini">
            <thead><tr><th /><th className="r">CPU</th><th className="r">RAM</th><th className="r">Disk</th></tr></thead>
            <tbody>
              {list.map((x) => {
                const ram = x.ok ? pct(x.memUsed, x.memTotal) : null;
                const disk = x.ok && x.disks.length ? Math.max(...x.disks.map((d) => pct(d.used, d.total))) : null;
                return (
                  <tr key={x.host}>
                    <td><span className={`dot dot--${x.ok ? 'ok' : 'bad'}`} /> {x.name}</td>
                    {x.ok ? (
                      <>
                        <td className={`r num${tone(x.cpu)}`}>{num(x.cpu)}</td>
                        <td className={`r num${tone(ram)}`}>{num(ram)}</td>
                        <td className={`r num${tone(disk)}`}>{num(disk)}</td>
                      </>
                    ) : <td colSpan={3} className="r muted">no stats</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="srv">
            {list.map((x) => (
              <div className="srv__one" key={x.host}>
                <div className="node__head">
                  <strong>{x.name}<small className="muted num">{x.host}</small></strong>
                  {x.ok ? <Pill tone="ok">Up {duration(x.uptime)}</Pill> : <Pill tone="bad">No stats</Pill>}
                </div>
                {x.ok ? (
                  <>
                    <Meter label={`CPU${x.cores ? ` · ${x.cores} cores` : ''}`} value={x.cpu ?? 0} detail={x.cpu == null ? 'measuring…' : null} />
                    <Meter label="Memory" value={pct(x.memUsed, x.memTotal)} detail={`${bytes(x.memUsed)} / ${bytes(x.memTotal)} · ${bytes(x.memTotal - x.memUsed)} free`} />
                    {x.disks.map((d) => (
                      <Meter key={d.mount} label={d.network ? `${d.label} (network)` : d.label} value={pct(d.used, d.total)} detail={`${bytes(d.total - d.used)} free of ${bytes(d.total)}`} />
                    ))}
                  </>
                ) : (
                  <div className="notice notice--bad">{x.error}</div>
                )}
              </div>
            ))}
          </div>
        ),
      }}
    </Card>
  );
}

function ProxmoxCard({ s, compact }) {
  const d = s?.data;
  const running = d?.guests.filter((g) => g.running).length ?? 0;
  if (compact) return <ProxmoxCompact s={s} d={d} running={running} />;
  return (
    <Card title="Proxmox" icon={Icon.server} section={s} wide meta={d ? `${running}/${d.guests.length} guests running` : null}>
      {{
        unset: <>Set <Env>PROXMOX_URL</Env>, <Env>PROXMOX_TOKEN_ID</Env> and <Env>PROXMOX_TOKEN_SECRET</Env> (a read-only API token).</>,
        body: d && (
          <div className="pve">
            <div className="pve__nodes">
              {d.nodes.map((n) => (
                <div className="node" key={n.name}>
                  <div className="node__head">
                    <strong>{n.name}</strong>
                    <Pill tone={n.online ? 'ok' : 'bad'}>{n.online ? `Up ${duration(n.uptime)}` : 'Offline'}</Pill>
                  </div>
                  <Meter label={`CPU · ${n.cores} cores`} value={n.cpu} />
                  <Sparkline series={[{ name: 'cpu', tone: 'accent', values: n.cpuHistory }]} height={36} max={100} />
                  <Meter label="Memory" value={pct(n.memUsed, n.memTotal)} detail={`${bytes(n.memUsed)} / ${bytes(n.memTotal)}`} />
                  <Meter label="Root disk" value={pct(n.diskUsed, n.diskTotal)} detail={`${bytes(n.diskUsed)} / ${bytes(n.diskTotal)}`} />
                </div>
              ))}
              {d.storage.length > 0 && (
                <div className="storage">
                  <h3>Storage</h3>
                  {d.storage.map((st) => (
                    <Meter key={`${st.node}-${st.name}`} label={st.name} value={pct(st.used, st.total)} detail={`${bytes(st.used)} / ${bytes(st.total)}`} />
                  ))}
                </div>
              )}
            </div>
            <div className="guests-wrap">
            <table className="guests">
              <thead>
                <tr><th>ID</th><th>Name</th><th>Type</th><th className="r">CPU</th><th className="r">Memory</th><th className="r">Uptime</th></tr>
              </thead>
              <tbody>
                {d.guests.map((g) => (
                  <tr key={`${g.node}-${g.id}`} className={g.running ? '' : 'off'}>
                    <td className="num muted">{g.id}</td>
                    <td><span className={`dot dot--${g.running ? 'ok' : 'idle'}`} /> {g.name}</td>
                    <td className="muted">{g.kind}</td>
                    <td className="r num">{g.running ? `${g.cpu.toFixed(1)}%` : '–'}</td>
                    <td className="r num">{g.running ? `${bytes(g.memUsed)} / ${bytes(g.memTotal)}` : bytes(g.memTotal)}</td>
                    <td className="r num muted">{g.running ? duration(g.uptime) : g.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        ),
      }}
    </Card>
  );
}

function DevicesCard({ s, now }) {
  const list = s?.data?.devices || [];
  const up = list.filter((d) => d.up).length;
  return (
    <Card title="Network" icon={Icon.net} section={s} meta={list.length ? `${up}/${list.length} online` : null}>
      {{
        unset: <>List devices in <Env>DEVICES</Env>, like <Env>Switch=192.168.0.2, NAS=192.168.0.20</Env>.</>,
        body: (
          <ul className="devices">
            {list.map((d) => (
              <li key={d.host} className={d.up ? '' : 'down'}>
                <span className={`dot dot--${d.up ? 'ok' : 'bad'}`} />
                <span className="devices__name">{d.name}<small className="muted num">{d.host}</small></span>
                <span className="devices__val num">{d.up ? `${d.latencyMs} ms` : `seen ${ago(d.lastSeen, now)}`}</span>
              </li>
            ))}
          </ul>
        ),
      }}
    </Card>
  );
}

function ProxmoxCompact({ s, d, running }) {
  return (
    <Card title="Proxmox" icon={Icon.server} section={s} wide meta={d ? `${running}/${d.guests.length} running` : null}>
      {{
        unset: <>Set <Env>PROXMOX_URL</Env>, <Env>PROXMOX_TOKEN_ID</Env> and <Env>PROXMOX_TOKEN_SECRET</Env>.</>,
        body: d && (
          <div className="pvec">
            {d.nodes.map((n) => (
              <div className="pvec__node" key={n.name}>
                <div className="node__head">
                  <strong>{n.name}</strong>
                  <Pill tone={n.online ? 'ok' : 'bad'}>{n.online ? `Up ${duration(n.uptime)}` : 'Offline'}</Pill>
                </div>
                <Meter label="CPU" value={n.cpu} />
                <Meter label="Memory" value={pct(n.memUsed, n.memTotal)} />
                <Meter label="Disk" value={pct(n.diskUsed, n.diskTotal)} />
              </div>
            ))}
            <ul className="chips">
              {d.guests.map((g) => (
                <li key={`${g.node}-${g.id}`} className={g.running ? '' : 'off'}>
                  <span className={`dot dot--${g.running ? 'ok' : 'idle'}`} />
                  <span className="chips__name">{g.name}</span>
                  <span className="chips__val num">{g.running ? `${Math.round(g.cpu)}%` : 'off'}</span>
                </li>
              ))}
            </ul>
          </div>
        ),
      }}
    </Card>
  );
}

function HomeCard({ s }) {
  const list = s?.data?.entities || [];
  const on = list.filter((e) => e.active).length;
  return (
    <Card title="Home" icon={Icon.home} section={s} meta={list.length ? `${on} active` : null}>
      {{
        unset: <>Set <Env>HA_URL</Env> and <Env>HA_TOKEN</Env> once the Home Assistant VM is running.</>,
        body: list.length ? (
          <ul className="ha">
            {list.map((e) => (
              <li key={e.id} className={e.active ? 'on' : ''}>
                <span className="ha__icon" aria-hidden="true">{Icon[e.kind] || Icon.other}</span>
                <span className="ha__name">
                  {e.name}
                  {e.detail && <small className="muted">{e.detail}</small>}
                </span>
                <Pill tone={e.active ? 'ok' : 'idle'}>{e.label}</Pill>
              </li>
            ))}
          </ul>
        ) : (
          <div className="notice">Connected. No TVs or washer/dryer found yet. List entities in <Env>HA_ENTITIES</Env>.</div>
        ),
      }}
    </Card>
  );
}
