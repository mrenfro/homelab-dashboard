// Home Assistant: TVs (media players) and washer/dryer status over the REST API.
// Needs a long-lived access token (HA: your profile > Security > Long-lived access tokens).
import { fetch } from 'undici';

const LAUNDRY = /(washer|dryer|laundry|washing)/i;
// helper sensors that a washer/dryer integration adds which aren't worth a row
const LAUNDRY_NOISE = /(temp|temperature|spin|rinse|soil|water|door_lock|child_lock|remote|energy|power|count|error|tub|cycles?_count|signal|rssi|firmware|update)/i;
const IDLE = new Set(['off', 'idle', 'standby', 'stop', 'stopped', 'end', 'finished', 'complete', 'completed', 'done', 'none', 'unavailable', 'unknown', 'power_off', 'ready', '0']);

export function createHomeAssistant(cfg) {
  const configured = Boolean(cfg.url && cfg.token);

  async function poll() {
    let res;
    try {
      res = await fetch(`${cfg.url}/api/states`, {
        headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
    } catch (err) {
      const code = err?.cause?.code || err?.name || '';
      if (code === 'ECONNREFUSED') throw new Error(`Nothing is listening at ${cfg.url}. Home Assistant uses port 8123.`);
      if (/Timeout|ETIMEDOUT/.test(code)) throw new Error(`No answer from ${cfg.url} (timed out).`);
      throw new Error(`Can't reach Home Assistant at ${cfg.url}${code ? ` (${code})` : ''}.`);
    }
    if (res.status === 401) throw new Error('Home Assistant rejected the token (401). Create a long-lived access token and set HA_TOKEN.');
    if (!res.ok) throw new Error(`Home Assistant API ${res.status} ${res.statusText}`);
    const states = await res.json();

    const picked = cfg.entities.length
      ? cfg.entities.map((id) => states.find((s) => s.entity_id === id) || { entity_id: id, state: 'missing', attributes: {} })
      : autoPick(states);

    return { entities: picked.map(toRow) };
  }

  return { key: 'homeassistant', title: 'Home', configured, intervalMs: cfg.intervalMs, poll };
}

function autoPick(states) {
  const tvs = states.filter((s) => s.entity_id.startsWith('media_player.') && s.state !== 'unavailable');
  const laundry = states.filter(
    (s) => /^(sensor|binary_sensor|switch)\./.test(s.entity_id)
      && LAUNDRY.test(s.entity_id + ' ' + (s.attributes?.friendly_name || ''))
      && !LAUNDRY_NOISE.test(s.entity_id),
  );
  return [...tvs.slice(0, 6), ...laundry.slice(0, 6)];
}

export function toRow(s) {
  const a = s.attributes || {};
  const domain = s.entity_id.split('.')[0];
  const name = a.friendly_name || s.entity_id;
  const kind = domain === 'media_player' ? 'tv' : LAUNDRY.test(s.entity_id + ' ' + name) ? 'laundry' : 'other';
  const raw = String(s.state);
  let active = !IDLE.has(raw.toLowerCase());
  let detail = '';

  if (kind === 'tv') {
    active = !['off', 'standby', 'unavailable', 'unknown'].includes(raw);
    detail = a.app_name || a.media_title || a.source || '';
  } else if (a.unit_of_measurement) {
    // e.g. remaining time "42 min": show the number with its unit, active when > 0
    const n = Number(raw);
    if (!Number.isNaN(n)) active = n > 0;
    detail = `${raw} ${a.unit_of_measurement}`;
  }

  return {
    id: s.entity_id,
    name: name.replace(/\s+(run state|current status|machine state|state|status)$/i, ''),
    kind,
    state: raw,
    label: a.unit_of_measurement ? detail : human(raw, kind, domain),
    detail: a.unit_of_measurement ? '' : detail,
    active,
    changed: s.last_changed || null,
  };
}

function human(state, kind, domain) {
  if (domain === 'binary_sensor') return state === 'on' ? (kind === 'laundry' ? 'Running' : 'On') : state === 'off' ? (kind === 'laundry' ? 'Idle' : 'Off') : cap(state);
  return cap(state.replace(/_/g, ' '));
}
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
