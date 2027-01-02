import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { createProxmox } from './collectors/proxmox.js';
import { createRouter } from './collectors/router.js';
import { createUps } from './collectors/ups.js';
import { createDevices } from './collectors/devices.js';
import { createReach } from './collectors/reach.js';
import { createHomeAssistant } from './collectors/homeassistant.js';
import { createServers } from './collectors/servers.js';
import { createDemoCollectors } from './collectors/demo.js';
import { createAlerts } from './alerts.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const webDist = path.join(root, '..', 'web', 'dist');

// changes whenever a new web build is deployed; open screens reload when they see it change
const indexHtml = path.join(webDist, 'index.html');
const build = fs.existsSync(indexHtml)
  ? crypto.createHash('sha1').update(fs.readFileSync(indexHtml)).digest('hex').slice(0, 12)
  : 'dev';

const collectors = config.demo
  ? createDemoCollectors()
  : [
      createProxmox(config.proxmox),
      createRouter(config.router),
      createReach(config.reach),
      createUps(config.ups),
      createDevices(config.devices),
      createHomeAssistant(config.homeassistant),
      createServers(config.servers),
    ];

const alerts = createAlerts(config.demo ? { ...config.alerts, ntfyTopic: '' } : config.alerts);
alerts.start();

// latest result per collector
const state = Object.fromEntries(
  collectors.map((c) => [c.key, { title: c.title, configured: c.configured, ok: false, error: null, updatedAt: null, data: null }]),
);

function schedule(c) {
  if (!c.configured) return;
  const run = async () => {
    const s = state[c.key];
    try {
      s.data = await c.poll();
      s.ok = true;
      s.error = null;
    } catch (err) {
      s.ok = false;
      s.error = err?.message || String(err);
      console.warn(`[${c.key}] ${s.error}`);
    } finally {
      s.updatedAt = Date.now();
      try {
        alerts.evaluate(state);
      } catch (err) {
        console.warn(`[alerts] ${err.message}`);
      }
      setTimeout(run, c.intervalMs);
    }
  };
  run();
}
collectors.forEach(schedule);

const app = express();
app.disable('x-powered-by');

app.get('/api/status', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(
    JSON.parse(
      JSON.stringify(
        { now: Date.now(), build, demo: config.demo, alerts: { enabled: alerts.enabled, queued: alerts.queued() }, ...state },
        (_k, v) => (typeof v === 'bigint' ? Number(v) : v),
      ),
    ),
  );
});

app.get('/api/health', (_req, res) => res.json({ ok: true }));

// Send a test notification: curl -X POST http://<vm-ip>:8080/api/alerts/test
app.post('/api/alerts/test', async (_req, res) => {
  const r = await alerts.test();
  res.status(r.ok ? 200 : 502).json(r);
});

if (fs.existsSync(webDist)) {
  app.use(express.static(webDist, { maxAge: '1h', index: false }));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(webDist, 'index.html')));
} else {
  app.get('/', (_req, res) =>
    res.type('text').send('Dashboard API is running. Build the web app with "npm run build" to see the dashboard.'),
  );
}

app.listen(config.port, () => {
  const on = collectors.filter((c) => c.configured).map((c) => c.key);
  console.log(`homelab-dashboard on :${config.port}${config.demo ? ' (demo mode)' : ''} — collecting: ${on.join(', ') || 'nothing yet (see .env)'}`);
});
