// THROWAWAY prototype for #165 (Now | Timetable toggle). Delete after the design decision.
// Gate: ?proto165=A|B|C (dev only). Data: real GTFS slice (scripts/proto165_extract.cjs).
/* eslint-disable react-refresh/only-export-components */
import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import TT from '../data/proto165_timetable.json';
import { lineColor } from '../utils/lineColor';

const VARIANTS = ['A', 'B', 'C'];
const STATES = [['ok', 'ok'], ['fail', 'fetch failed'], ['empty', 'no trains'], ['expired', 'feed expired']];
const MSG = {
  fail: "Live times aren't loading. Check the timetable.",
  empty: 'No live trains right now. Check the timetable.',
};

// ---- tiny store: variant/state live in the URL, tab/filter in memory ----
const qs = () => new URLSearchParams(typeof window === 'undefined' || !window.location ? '' : window.location.search);
const read = () => {
  const v = (qs().get('proto165') || 'A').toUpperCase();
  return { variant: VARIANTS.includes(v) ? v : 'A', state: qs().get('proto165state') || 'ok' };
};
const fresh = () => {
  const n = nowInfo();
  return { tab: 'now', day: 0, min: n.min, sheet: false, open: false, nonce: 0 };
};
let mem = fresh();
let snap = { ...read(), ...mem };
const subs = new Set();
const emit = () => { snap = { ...read(), ...mem }; subs.forEach((f) => f()); };
const set = (p) => { mem = { ...mem, ...p }; emit(); };
const setUrl = (k, v) => {
  const u = new URL(window.location.href);
  u.searchParams.set(k, v);
  window.history.replaceState(null, '', u);
  emit();
};
const useP = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => snap, () => snap);

// ---- time helpers (service-day minutes, can exceed 1440) ----
const p2 = (n) => String(n).padStart(2, '0');
const fmt = (m) => `${p2(Math.floor(m / 60) % 24)}:${p2(m % 60)}`;
const key = (d) => `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}`;
function nowInfo() {
  const d = new Date();
  let min = d.getHours() * 60 + d.getMinutes();
  const base = new Date(d);
  if (min < 240) { base.setDate(base.getDate() - 1); min += 1440; } // 01:30 belongs to yesterday's Service Day
  return { base, min: Math.min(Math.ceil(min / 5) * 5, 1679), raw: min };
}
function getDays() {
  const { base } = nowInfo();
  const out = [];
  for (let i = 0; i < 8; i++) {
    const d = new Date(base); d.setDate(d.getDate() + i);
    if (TT.dates[key(d)]) out.push({ k: key(d), d }); // capped at the feed's end
  }
  return out;
}
const dayLabel = (days, i) => (i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : days[i].d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }));
function deps(name, k) {
  const st = TT.stations[name] || TT.stations.Ayora;
  return (TT.dates[k] || []).flatMap((s) => st[s] || []).sort((a, b) => a[0] - b[0]);
}
const chipValue = (id, name, days, day) => {
  const all = deps(name, days[day].k);
  if (id === 'first') return { day, min: all[0]?.[0] ?? 0 };
  // Last trains: from 23:30 to end of Service Day; at least the final 5 if service ends earlier.
  if (id === 'last') return { day, min: Math.min(23 * 60 + 30, all[Math.max(all.length - 5, 0)]?.[0] ?? 0) };
  return { day: 0, min: Math.min(nowInfo().min + 60, 1679) }; // In 1 hour
};

// ---- shared bits ----
const card = { border: '1px solid var(--border-color)', borderRadius: 10, background: 'var(--bg-hover)' };
const btn = (on) => ({
  padding: '6px 12px', borderRadius: 8, border: '1px solid var(--border-color)', cursor: 'pointer', whiteSpace: 'nowrap',
  fontWeight: 600, fontSize: '.84rem', fontFamily: 'inherit',
  background: on ? 'var(--surface-selected)' : 'transparent', color: on ? 'var(--accent-ui)' : 'var(--text-primary)',
});

function Pill({ tab, dot, small }) {
  return (
    <div role="tablist" style={{ display: 'flex', padding: 3, borderRadius: 999, background: 'var(--bg-hover)', border: '1px solid var(--border-color)', flexShrink: 0, ...(small ? {} : { margin: '10px 0 6px' }) }}>
      {[['now', 'Now'], ['tt', 'Timetable']].map(([id, label]) => (
        <button key={id} role="tab" aria-selected={tab === id} onClick={(e) => { e.stopPropagation(); set({ tab: id }); }}
          style={{ flex: small ? 'none' : 1, position: 'relative', padding: small ? '4px 10px' : '7px 0', borderRadius: 999, border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: small ? '.76rem' : '.86rem', fontFamily: 'inherit',
            background: tab === id ? 'var(--surface-selected)' : 'transparent', color: tab === id ? 'var(--accent-ui)' : 'var(--text-secondary)' }}>
          {label}
          {id === 'tt' && dot && <span style={{ position: 'absolute', top: 3, right: 5, width: 7, height: 7, borderRadius: '50%', background: '#ff9800' }} />}
        </button>
      ))}
    </div>
  );
}

function Hint({ kind, card: asCard, onTap }) {
  return (
    <button onClick={onTap} style={{ width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', color: '#ffb74d', fontSize: '.84rem', fontWeight: 600, lineHeight: 1.35,
      background: 'rgba(255,152,0,.14)', border: '1px solid rgba(255,152,0,.3)', borderRadius: asCard ? 12 : 8, padding: asCard ? '18px 14px' : '8px 12px' }}>
      {MSG[kind]} <span style={{ whiteSpace: 'nowrap' }}>Timetable →</span>
    </button>
  );
}

function List({ name, days, f, expired }) {
  if (expired) return <p style={{ padding: 24, textAlign: 'center', color: 'var(--text-secondary)', fontWeight: 600 }}>Timetable out of date</p>;
  const rows = deps(name, days[f.day].k).filter((r) => r[0] >= f.min).slice(0, 80);
  return (
    <div>
      {rows.length === 0 && <p style={{ padding: 20, textAlign: 'center', color: 'var(--text-secondary)' }}>No more trains this Service Day</p>}
      {rows.map((r, i) => (
        <div key={i} className="p165-row" style={{ display: 'flex', alignItems: 'center', gap: 10, height: 48, borderTop: '1px solid var(--border-color)', padding: '0 6px' }}>
          <span style={{ minWidth: 28, height: 28, padding: '0 6px', borderRadius: 8, background: lineColor(r[1]), color: '#fff', fontWeight: 800, fontSize: '1.1rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{r[1]}</span>
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600, fontSize: '1.05rem' }}>{r[2]}</span>
          <span style={{ fontWeight: 800, fontSize: '1.05rem', fontVariantNumeric: 'tabular-nums' }}>{fmt(r[0])}</span>
        </div>
      ))}
      {!TT.stations[name] && <p style={{ fontSize: '.7rem', color: 'var(--text-secondary)', padding: 8 }}>Prototype data covers Ayora, Xàtiva, Colón, Alameda only; showing Ayora.</p>}
    </div>
  );
}

// ---- variant A: wheels in a bottom sheet ----
const H = 34;
function Wheel({ items, index, onChange }) {
  const ref = useRef(null);
  const t = useRef(0);
  useEffect(() => { ref.current.scrollTop = index * H; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={ref} onScroll={() => {
      clearTimeout(t.current);
      t.current = setTimeout(() => {
        const i = Math.max(0, Math.min(items.length - 1, Math.round(ref.current.scrollTop / H)));
        if (i !== index) onChange(i);
      }, 90);
    }} style={{ flex: 1, height: H * 5, overflowY: 'auto', scrollSnapType: 'y mandatory', scrollPaddingTop: H * 2, scrollbarWidth: 'none', textAlign: 'center' }}>
      <div style={{ padding: `${H * 2}px 0` }}>
        {items.map((l, i) => <div key={i} style={{ height: H, lineHeight: `${H}px`, scrollSnapAlign: 'start', fontWeight: i === index ? 800 : 500, fontSize: '1.1rem', opacity: i === index ? 1 : 0.45 }}>{l}</div>)}
      </div>
    </div>
  );
}

function Sheet({ name, days, f }) {
  const hours = Array.from({ length: 24 }, (_, i) => i + 4);
  const mins = Array.from({ length: 12 }, (_, i) => i * 5);
  const hi = Math.max(0, Math.min(23, Math.floor(f.min / 60) - 4));
  const mi = Math.round((f.min % 60) / 5) % 12;
  const pick = (v) => set({ ...v, nonce: mem.nonce + 1 });
  const pickChip = (id) => pick(chipValue(id, name, days, f.day));
  return (
    <div style={{ position: 'absolute', inset: 0, zIndex: 5, background: 'rgba(0,0,0,.45)', display: 'flex', alignItems: 'flex-end' }} onClick={() => set({ sheet: false })}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: '100%', background: 'var(--bg-panel-solid)', borderRadius: '16px 16px 0 0', padding: '8px 14px 12px', borderTop: '1px solid var(--border-color)' }}>
        <div className="sheet-drag-handle" style={{ margin: '0 auto 8px' }} />
        <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
          {[['first', 'First trains'], ['hour', 'In 1 hour'], ['last', 'Last trains']].map(([id, l]) => <button key={id} style={btn(false)} onClick={() => pickChip(id)}>{l}</button>)}
        </div>
        <div key={f.nonce} style={{ position: 'relative', display: 'flex' }}>
          <div style={{ position: 'absolute', left: 0, right: 0, top: H * 2, height: H, borderRadius: 8, background: 'var(--surface-selected)', opacity: 0.6, pointerEvents: 'none' }} />
          <Wheel items={days.map((_, i) => dayLabel(days, i))} index={f.day} onChange={(i) => set({ day: i })} />
          <Wheel items={hours.map((h) => p2(h % 24))} index={hi} onChange={(i) => set({ min: (i + 4) * 60 + (f.min % 60) })} />
          <Wheel items={mins.map(p2)} index={mi} onChange={(i) => set({ min: Math.floor(f.min / 60) * 60 + i * 5 })} />
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button style={{ ...btn(false), flex: 1, padding: 10 }} onClick={() => pick({ day: 0, min: nowInfo().min })}>Leave now</button>
          <button style={{ ...btn(true), flex: 1, padding: 10 }} onClick={() => set({ sheet: false })}>Done</button>
        </div>
      </div>
    </div>
  );
}

function VariantA({ name, days, f, s, hint, children }) {
  const arrivals = hint ? <Hint kind={s} card onTap={() => set({ tab: 'tt' })} /> : children;
  return (
    <>
      <div style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg-panel-solid)', paddingBottom: 6 }}>
        <Pill tab={f.tab} />
        {f.tab === 'tt' && (
          <button onClick={() => set({ sheet: true })} style={{ ...card, ...btn(false), width: '100%', textAlign: 'left', display: 'flex', justifyContent: 'space-between', padding: '10px 12px' }}>
            <span>{dayLabel(days, f.day)}, {fmt(f.min)}</span><span>▾</span>
          </button>
        )}
      </div>
      {f.tab === 'now' ? <div style={{ paddingTop: 4 }}>{arrivals}</div> : <List name={name} days={days} f={f} expired={s === 'expired'} />}
      {f.sheet && <Sheet name={name} days={days} f={f} />}
    </>
  );
}

const COMPACT_CSS = `
.p165c [role=tablist]{margin:4px 0 4px!important;padding:2px!important}
.p165c [role=tab]{padding:4px 0!important;font-size:.8rem!important}
.p165c .p165-bar>div{padding-bottom:4px!important;gap:4px!important}
.p165c .p165-bar button{padding:4px 9px!important;font-size:.76rem!important;min-width:0!important}
.p165c .p165-bar button span{font-size:.62rem!important}
.p165c .p165-bar button span+span{font-size:.88rem!important}
.p165c .p165-bar>div>span{font-size:1.05rem!important}
.p165c .station-arrivals-table th{padding-top:2px!important;padding-bottom:2px!important}
.p165c .station-arrival-row,.p165c .p165-row{height:36px!important}
.p165c .station-arrival-row td{padding-top:2px!important;padding-bottom:2px!important}
.p165c .station-arrival-row td span,.p165c .p165-row>span{font-size:.95rem!important}
.p165c .station-arrival-row td:first-child span,.p165c .p165-row>span:first-child{min-width:24px!important;height:24px!important;border-radius:6px!important}
`;
// ---- variant B: always-visible filter ----
function VariantB({ name, days, f, s, hint, children }) {
  const step = (d) => set({ min: Math.max(0, Math.min(1679, f.min + d)) });
  const Step = ({ d, l }) => <button style={{ ...btn(false), flex: 1, padding: '8px 0' }} onClick={() => step(d)}>{l}</button>;
  return (
    <div className="p165c">
      <style>{COMPACT_CSS}</style>
      <div className="p165-bar" style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg-panel-solid)', paddingBottom: 4 }}>
        <Pill tab={f.tab} />
        {f.tab === 'tt' && (
          <>
            <div style={{ display: 'flex', gap: 6, overflowX: 'auto', scrollbarWidth: 'none', paddingBottom: 6 }}>
              {[['first', 'First trains'], ['hour', 'In 1 hour'], ['last', 'Last trains']].map(([id, l]) => <button key={id} style={btn(false)} onClick={() => set(chipValue(id, name, days, f.day))}>{l}</button>)}
              <button style={{ ...btn(false), marginLeft: 'auto' }} onClick={() => set({ day: 0, min: nowInfo().min })}>Leave now</button>
            </div>
            <div style={{ display: 'flex', gap: 6, overflowX: 'auto', scrollbarWidth: 'none', paddingBottom: 6 }}>
              {days.map((d, i) => (
                <button key={d.k} onClick={() => set({ day: i })} style={{ ...btn(i === f.day), flexDirection: 'column', display: 'flex', alignItems: 'center', minWidth: 54, padding: '4px 8px', lineHeight: 1.2 }}>
                  <span style={{ fontSize: '.68rem', opacity: 0.8 }}>{i === 0 ? 'Today' : d.d.toLocaleDateString(undefined, { weekday: 'short' })}</span>
                  <span style={{ fontSize: '1rem', fontWeight: 800 }}>{d.d.getDate()}</span>
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <Step d={-60} l="−1h" /><Step d={-5} l="−5" />
              <span style={{ flex: 1.4, textAlign: 'center', fontWeight: 800, fontSize: '1.2rem', fontVariantNumeric: 'tabular-nums' }}>{fmt(f.min)}</span>
              <Step d={5} l="+5" /><Step d={60} l="+1h" />
            </div>
          </>
        )}
      </div>
      {f.tab === 'now' ? (
        <>
          {hint && <div style={{ margin: '4px 0 8px' }}><Hint kind={s} onTap={() => set({ tab: 'tt' })} /></div>}
          {hint ? <p style={{ padding: 16, textAlign: 'center', color: 'var(--text-secondary)', fontSize: '.8rem' }}>No live trains to show</p> : children}
        </>
      ) : <List name={name} days={days} f={f} expired={s === 'expired'} />}
    </div>
  );
}

// ---- variant C: minimal, collapsed summary ----
function VariantC({ name, days, f, s, hint, children }) {
  const Row = ({ children: c }) => <div style={{ display: 'flex', gap: 6, overflowX: 'auto', scrollbarWidth: 'none', padding: '4px 0' }}>{c}</div>;
  return (
    <>
      {hint && f.tab === 'now' && (
        <div style={{ padding: '8px 0 2px' }}>
          <button onClick={() => set({ tab: 'tt' })} style={{ cursor: 'pointer', fontFamily: 'inherit', border: '1px solid rgba(255,152,0,.3)', borderRadius: 999, padding: '4px 12px', background: 'rgba(255,152,0,.14)', color: '#ffb74d', fontSize: '.76rem', fontWeight: 600 }}>
            {MSG[s]}
          </button>
        </div>
      )}
      {f.tab === 'tt' && (
        <div style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg-panel-solid)', padding: '6px 0' }}>
          <button onClick={() => set({ open: !f.open })} style={{ ...card, ...btn(false), width: '100%', display: 'flex', justifyContent: 'space-between', padding: '8px 12px' }}>
            <span>{dayLabel(days, f.day)}, {fmt(f.min)}</span><span>{f.open ? '▴' : '▾'}</span>
          </button>
          {f.open && (
            <div style={{ padding: '6px 0' }}>
              <Row>
                {[['first', 'First trains'], ['hour', 'In 1 hour'], ['last', 'Last trains']].map(([id, l]) => <button key={id} style={btn(false)} onClick={() => set(chipValue(id, name, days, f.day))}>{l}</button>)}
                <button style={btn(false)} onClick={() => set({ day: 0, min: nowInfo().min })}>Leave now</button>
              </Row>
              <Row>{days.map((d, i) => <button key={d.k} style={btn(i === f.day)} onClick={() => set({ day: i })}>{dayLabel(days, i)}</button>)}</Row>
              <Row>{[-60, -15, -5, 5, 15, 60].map((d) => <button key={d} style={btn(false)} onClick={() => set({ min: Math.max(0, Math.min(1679, f.min + d)) })}>{d > 0 ? '+' : '−'}{Math.abs(d) >= 60 ? `${Math.abs(d) / 60}h` : `${Math.abs(d)}m`}</button>)}</Row>
            </div>
          )}
        </div>
      )}
      {f.tab === 'now' ? (hint ? <p style={{ padding: 16, textAlign: 'center', color: 'var(--text-secondary)', fontSize: '.8rem' }}>No live trains to show</p> : children) : <List name={name} days={days} f={f} expired={s === 'expired'} />}
    </>
  );
}

// ---- switcher bar ----
function Switcher() {
  const p = useP();
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const el = document.activeElement;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      const i = VARIANTS.indexOf(p.variant) + (e.key === 'ArrowRight' ? 1 : -1);
      setUrl('proto165', VARIANTS[(i + VARIANTS.length) % VARIANTS.length]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [p.variant]);
  const go = (d) => setUrl('proto165', VARIANTS[(VARIANTS.indexOf(p.variant) + d + VARIANTS.length) % VARIANTS.length]);
  const b = { background: '#fff', color: '#000', border: 'none', borderRadius: 6, padding: '4px 10px', fontWeight: 800, cursor: 'pointer', fontSize: '.85rem' };
  return createPortal(
    <div style={{ position: 'fixed', bottom: 8, left: '50%', transform: 'translateX(-50%)', zIndex: 99999, display: 'flex', alignItems: 'center', gap: 8, background: '#000', color: '#fff', border: '2px solid #ffd100', borderRadius: 999, padding: '6px 10px', fontSize: '.8rem', fontWeight: 700, maxWidth: '96vw' }}>
      <button style={b} onClick={() => go(-1)}>←</button>
      <span style={{ whiteSpace: 'nowrap' }}>Variant {p.variant} · {STATES.find((x) => x[0] === p.state)?.[1] || p.state}</span>
      <button style={b} onClick={() => go(1)}>→</button>
      <select value={p.state} onChange={(e) => setUrl('proto165state', e.target.value)} style={{ background: '#222', color: '#fff', border: '1px solid #666', borderRadius: 6, padding: '3px 4px' }}>
        {STATES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>, document.body);
}

// ---- mount points used by StationPanel ----
export const proto165On = () => import.meta.env.DEV && typeof window !== 'undefined' && qs().has('proto165');

export function Proto165Header() {
  const p = useP();
  if (!proto165On() || p.variant !== 'C') return null;
  return <Pill tab={p.tab} small dot={p.tab === 'now' && (p.state === 'fail' || p.state === 'empty')} />;
}

export function Proto165Body({ name, children }) {
  const p = useP();
  useEffect(() => { mem = fresh(); emit(); }, [name]); // always opens on Now
  if (!proto165On()) return children;
  const days = getDays();
  const hint = p.state === 'fail' || p.state === 'empty';
  const V = { A: VariantA, B: VariantB, C: VariantC }[p.variant];
  return (
    <>
      <V name={name} days={days} f={p} s={p.state} hint={hint}>{children}</V>
      <Switcher />
    </>
  );
}
