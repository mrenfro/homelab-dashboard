// UPS over the NUT network protocol (port 3493): battery, runtime, load, status.
// The NUT server runs on whatever the UPS USB cable is plugged into (NAS or Proxmox host).
import net from 'node:net';

const STATUS = {
  OL: 'Online',
  OB: 'On battery',
  LB: 'Low battery',
  CHRG: 'Charging',
  DISCHRG: 'Discharging',
  RB: 'Replace battery',
  OVER: 'Overloaded',
  TRIM: 'Trimming voltage',
  BOOST: 'Boosting voltage',
  BYPASS: 'Bypass',
  OFF: 'Off',
  CAL: 'Calibrating',
};

export function createUps(cfg) {
  const configured = Boolean(cfg.host);
  let upsName = cfg.name;

  async function poll() {
    if (!upsName) {
      const lines = await nut(cfg, 'LIST UPS');
      const first = lines.find((l) => l.startsWith('UPS '));
      if (!first) throw new Error('NUT server lists no UPS');
      upsName = first.split(' ')[1];
    }
    const lines = await nut(cfg, `LIST VAR ${upsName}`);
    const vars = {};
    for (const l of lines) {
      const m = l.match(/^VAR \S+ (\S+) "(.*)"$/);
      if (m) vars[m[1]] = m[2];
    }
    const flags = (vars['ups.status'] || '').split(/\s+/).filter(Boolean);
    const num = (k) => (vars[k] === undefined ? null : Number(vars[k]));
    return {
      name: upsName,
      model: [vars['ups.mfr'] || vars['device.mfr'], vars['ups.model'] || vars['device.model']].filter(Boolean).join(' '),
      status: flags.map((f) => STATUS[f] || f),
      onBattery: flags.includes('OB'),
      lowBattery: flags.includes('LB'),
      charge: num('battery.charge'),
      runtime: num('battery.runtime'), // seconds
      load: num('ups.load'), // %
      inputVoltage: num('input.voltage'),
      outputVoltage: num('output.voltage'),
      nominalWatts: num('ups.realpower.nominal'),
    };
  }

  return { key: 'ups', title: 'UPS', configured, intervalMs: cfg.intervalMs, poll };
}

function nut({ host, port }, command) {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host, port });
    let buf = '';
    const done = (err, val) => {
      sock.destroy();
      err ? reject(err) : resolve(val);
    };
    sock.setTimeout(4000, () => done(new Error(`NUT server ${host}:${port} timed out`)));
    sock.on('error', (e) => done(new Error(`NUT server ${host}:${port}: ${e.message}`)));
    sock.on('connect', () => sock.write(`${command}\n`));
    sock.on('data', (d) => {
      buf += d.toString();
      if (buf.startsWith('ERR')) return done(new Error(`NUT: ${buf.trim()}`));
      if (/^END LIST .*$/m.test(buf)) {
        sock.write('LOGOUT\n');
        done(null, buf.split('\n').map((l) => l.trim()).filter(Boolean));
      }
    });
  });
}
