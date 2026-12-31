import { level } from './format.js';

export function Card({ title, icon, section, wide, children, meta }) {
  const state = !section ? 'loading' : !section.configured ? 'unset' : section.error ? 'error' : section.data ? 'ok' : 'loading';
  return (
    <section className={`card${wide ? ' card--wide' : ''}`} aria-label={title}>
      <header className="card__head">
        <span className="card__icon" aria-hidden="true">{icon}</span>
        <h2>{title}</h2>
        <span className={`dot dot--${state === 'ok' ? 'ok' : state === 'error' ? 'bad' : 'idle'}`} />
        {meta && <span className="card__meta">{meta}</span>}
      </header>
      {state === 'unset' && <Notice>{children?.unset}</Notice>}
      {state === 'error' && <Notice tone="bad">{section.error}</Notice>}
      {state === 'loading' && <Notice>Waiting for the first reading…</Notice>}
      {(state === 'ok' || (state === 'error' && section.data)) && children?.body}
    </section>
  );
}

export function Notice({ tone, children }) {
  return <div className={`notice${tone ? ` notice--${tone}` : ''}`}>{children}</div>;
}

export function Meter({ label, value, detail }) {
  const v = Math.max(0, Math.min(100, value || 0));
  return (
    <div className="meter">
      <div className="meter__row">
        <span className="meter__label">{label}</span>
        <span className="meter__value num">{Math.round(v)}%</span>
      </div>
      <div className="meter__track" role="meter" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className={`meter__fill meter__fill--${level(v)}`} style={{ width: `${v}%` }} />
      </div>
      {detail && <div className="meter__detail num">{detail}</div>}
    </div>
  );
}

export function Sparkline({ series, height = 56, max }) {
  const w = 300;
  const all = series.flatMap((s) => s.values);
  if (all.length < 2) return <div className="spark spark--empty" style={{ height }}>Collecting history…</div>;
  const top = max ?? Math.max(...all, 1) * 1.15;
  const pts = (vals) =>
    vals.map((v, i) => `${(i / (vals.length - 1)) * w},${height - (v / top) * (height - 4) - 2}`).join(' ');
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" style={{ height }} aria-hidden="true">
      {series.map((s) => (
        <g key={s.name}>
          <polygon points={`0,${height} ${pts(s.values)} ${w},${height}`} className={`spark__area spark__area--${s.tone}`} />
          <polyline points={pts(s.values)} className={`spark__line spark__line--${s.tone}`} vectorEffect="non-scaling-stroke" />
        </g>
      ))}
    </svg>
  );
}

export function Big({ value, unit, label, tone }) {
  return (
    <div className="big">
      <div className={`big__value num${tone ? ` big__value--${tone}` : ''}`}>
        {value}
        {unit && <span className="big__unit">{unit}</span>}
      </div>
      <div className="big__label">{label}</div>
    </div>
  );
}

export function Pill({ tone = 'idle', children }) {
  return <span className={`pill pill--${tone}`}>{children}</span>;
}

export const Env = ({ children }) => <code className="env">{children}</code>;
