// The bus marker on the map (#192), variant D of the prototype: the approach line as map layers under the Journey line
// (the stop signs and markers, DOM, sit above it), the numbered disc, its leader and one label as DOM above everything.
// What is drawn comes from the estimate (estimateBus) and the motion (busMarkerMotion); this only draws it.
// A map move only projects and sets transforms: no layout reads, no rebuild.
import { pointAt, slice } from '../services/journeyPlanner/busRoute';
import { fixedObstacles } from './journeyMapLayers';
import { stepSide } from './busMarkerMotion';
import { placeLabel, rectAround } from './busMarkerPlace';

const BM_SOURCE = 'bus-marker-src';
const WINE = { light: '#8E1B3A', dark: '#E8708C' };
const CASING = { light: '#ffffff', dark: '#1d1d29' };
const DISC_STEP_PX = 32; // how far the disc steps aside beside the stop sign
const SIGN_HALF_PX = 20;
const YOU_HALF_PX = 14;
const FADE = 0.4;
// What each source draws: the approach line's style, and the disc's class.
const KIND = { disc: { line: 'solid', disc: '' }, dashed: { line: 'dash', disc: 'ring' }, last: { line: 'dash', disc: 'ring faded' }, hollow: { line: 'dot', disc: 'hollow' } };
const SEARCH_BAR = '.search-bar-container, .search-bar';
const TOP_BAR = '.sidebar-toggle-btn, .search-field, .quick-access, .ss-strip'; // lower on Android (under its status bar) than TOP_PX
const BADGES = '.journey-badges, .journey-disc';
const LABEL_GAP_PX = 26; // from the stop sign when the label stands in for a bus that is off the map
const BIG_RATIO = 0.2; // a fixed rect this much of the map is the sheet: a bus under it is not visible
const OBSTACLE_REFRESH_MS = 1000;
const TOP_PX = 72; // under the search and sidebar buttons
const textScale = () => Number(document.documentElement?.style.getPropertyValue('--font-scale')) || 1;

/**
 * @param {import('maplibre-gl').Map} map
 * @param {{isDark: () => boolean}} options
 * @returns {{draw: (frame) => void, remove: () => void}} `draw` with no position (est.along null) clears; after `remove` it does nothing.
 *   frame: { route, est, view, line, label, aria, position: [lng, lat]|null, sheetSize }
 */
export const createBusMarkerLayer = (map, { isDark }) => {
  const host = document.createElement('div');
  host.className = 'bus-marker';
  host.style.pointerEvents = 'none';
  host.innerHTML = '<svg class="bus-marker-leader" aria-hidden="true" style="display:none"><line/><circle r="3"/></svg><div class="bus-marker-disc" aria-hidden="true" hidden></div><div class="bus-marker-label" aria-hidden="true" hidden></div>';
  map.getContainer().appendChild(host);
  const [leader, disc, labelEl] = [host.querySelector('.bus-marker-leader'), host.querySelector('.bus-marker-disc'), host.querySelector('.bus-marker-label')];
  const [leaderLine, leaderDot] = [leader.querySelector('line'), leader.querySelector('circle')];

  let alive = true;
  let features = [];
  let featuresKey = '';
  let geo = null; // what a move needs: lng/lat of the points, and what the label says
  let side = 0;
  let box = { w: 390, h: 800, fixed: [], search: [], badges: [], top: TOP_PX, at: 0, key: '' };
  let size = { key: '', w: 0, h: 0 };

  const ensure = () => {
    if (!alive) return false;
    try {
      if (map.getSource(BM_SOURCE)) return true;
      map.addSource(BM_SOURCE, { type: 'geojson', data: { type: 'FeatureCollection', features } });
    } catch { return false; } // the style is not ready: 'style.load' calls again
    const before = map.getLayer('journey-casing') ? 'journey-casing' : undefined;
    const add = (id, kind, paint) => map.addLayer({ id, type: 'line', source: BM_SOURCE, filter: ['==', ['get', 's'], kind], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'col'], 'line-opacity': ['get', 'op'], ...paint } }, before);
    add('bm-case', 'case', { 'line-width': 6.5 });
    add('bm-stretch', 'stretch', { 'line-width': 13 });
    add('bm-thin', 'thin', { 'line-width': 1.8 });
    add('bm-solid', 'solid', { 'line-width': 3.5 });
    add('bm-dash', 'dash', { 'line-width': 3.5, 'line-dasharray': [2, 2.2] });
    add('bm-dot', 'dot', { 'line-width': 3.5, 'line-dasharray': [0.01, 2.4] });
    return true;
  };
  const push = (next) => {
    features = next;
    const key = JSON.stringify(next);
    if (key === featuresKey && map.getSource(BM_SOURCE)) return;
    featuresKey = key;
    if (ensure()) map.getSource(BM_SOURCE)?.setData({ type: 'FeatureCollection', features });
  };

  // The fixed UI, the search bar, the sheet and the line badges change rarely: read them when the sheet size or the screen changes, else at
  // most once a second. A badge moves with the map in between: its rect is then a little stale, which the label's margin absorbs.
  const measure = (sheetSize) => {
    const c = map.getContainer();
    const key = `${sheetSize}|${c.clientWidth}|${c.clientHeight}|${textScale()}`;
    if (key === box.key && Date.now() - box.at < OBSTACLE_REFRESH_MS) return;
    const origin = c.getBoundingClientRect();
    const rects = (selector) => [...document.querySelectorAll(selector)].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0)
      .map((r) => ({ l: r.left - origin.left, r: r.right - origin.left, t: r.top - origin.top, b: r.bottom - origin.top }));
    const search = rects(SEARCH_BAR);
    box = {
      w: c.clientWidth || 390, h: c.clientHeight || 800, fixed: fixedObstacles(map, sheetSize), search, badges: rects(BADGES),
      top: Math.max(TOP_PX, ...[...search, ...rects(TOP_BAR)].map((r) => r.b + 4)), at: Date.now(), key,
    };
  };
  // On the map and not under the search bar or the sheet.
  const visible = ([x, y]) => x >= 0 && x <= box.w && y >= box.top && y <= box.h
    && !box.fixed.some((r) => (r.r - r.l) * (r.b - r.t) > BIG_RATIO * box.w * box.h && x >= r.l && x <= r.r && y >= r.t && y <= r.b);

  const hide = () => { disc.hidden = true; labelEl.hidden = true; leader.style.display = 'none'; host.removeAttribute('role'); host.removeAttribute('aria-label'); };

  const place = () => {
    if (!geo) return;
    const px = (p) => { const q = map.project(p); return [q.x, q.y]; };
    const area = { left: 4, top: box.top, right: box.w - 4, bottom: box.h - 4 };
    const stop = px(geo.stop);
    const you = geo.position ? px(geo.position) : null;
    const avoid = [...box.fixed, ...box.search, rectAround(stop, SIGN_HALF_PX)];
    if (you) avoid.push(rectAround(you, YOU_HALF_PX));
    const T = px(geo.dot ?? geo.mid);
    const show = (anchor, gap) => {
      if (!visible(anchor)) { labelEl.hidden = true; return; } // the text alternative stays
      const p = placeLabel({ anchor, gap, w: size.w, h: size.h, area, avoid });
      labelEl.hidden = false;
      labelEl.style.transform = `translate(${p.l.toFixed(1)}px, ${p.t.toFixed(1)}px)`;
    };
    if (!visible(T)) { // the bus is off the map: the label stands at the stop sign, which the camera does frame
      side = 0; disc.hidden = true; leader.style.display = 'none';
      avoid.push(...box.badges);
      show(stop, LABEL_GAP_PX);
      return;
    }
    if (!geo.dot) { side = 0; disc.hidden = true; leader.style.display = 'none'; show(T, 6); return; }
    const [a, b] = [px(geo.before), px(geo.after)];
    const n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const perp = [-(b[1] - a[1]) / n, (b[0] - a[0]) / n];
    const clear = (q) => (you ? Math.hypot(q[0] - you[0], q[1] - you[1]) : 0) + (q[0] > 20 && q[0] < box.w - 20 ? 500 : 0) + (q[1] > box.top + 20 && q[1] < box.h - 20 ? 500 : 0);
    const step = stepSide(side, Math.hypot(T[0] - stop[0], T[1] - stop[1]), (sgn) => clear([T[0] + sgn * perp[0] * DISC_STEP_PX, T[1] + sgn * perp[1] * DISC_STEP_PX]));
    side = step.side;
    const xy = [T[0] + side * perp[0] * DISC_STEP_PX * step.shift, T[1] + side * perp[1] * DISC_STEP_PX * step.shift];
    disc.hidden = false;
    disc.style.transform = `translate(${xy[0].toFixed(1)}px, ${xy[1].toFixed(1)}px)`;
    const open = step.shift > 0.05;
    leader.style.display = open ? '' : 'none';
    if (open) {
      leaderLine.setAttribute('x1', T[0].toFixed(1)); leaderLine.setAttribute('y1', T[1].toFixed(1));
      leaderLine.setAttribute('x2', xy[0].toFixed(1)); leaderLine.setAttribute('y2', xy[1].toFixed(1));
      leaderDot.setAttribute('cx', T[0].toFixed(1)); leaderDot.setAttribute('cy', T[1].toFixed(1));
      leaderDot.style.display = Math.hypot(T[0] - xy[0], T[1] - xy[1]) > 20 ? '' : 'none';
    }
    avoid.push(rectAround(xy, geo.ringed ? 22 : 15)); // the ring of an estimate reaches 22 px
    show(xy, (geo.ringed ? 22 : 15) + 6);
  };

  const draw = ({ route, est, view, line, label, aria, position, sheetSize }) => {
    if (!alive) return;
    if (view.along == null || !label) { push([]); geo = null; side = 0; hide(); return; }
    const dark = isDark();
    const col = dark ? WINE.dark : WINE.light;
    const B = route.boardAlong;
    const fade = view.faded ? FADE : 1;
    const feats = [];
    const add = (s, a, b, op, extra = {}) => { if (b - a > 1) feats.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: slice(route, a, b) }, properties: { s, col, op: op * fade, ...extra } }); };
    if (est.kind === 'stretch' && view.stretch) {
      add('stretch', view.stretch[0], view.stretch[1], 0.34); // where the bus may be, then a thin faint line so the two read as one object
      add('thin', view.stretch[1], B, 0.4);
    } else {
      if (est.kind === 'disc') add('case', view.along, B, 0.55, { col: dark ? CASING.dark : CASING.light });
      add((KIND[est.kind] ?? KIND.last).line, view.along, B, est.kind === 'last' ? 0.5 : 1);
    }
    push(feats);

    const dot = est.kind !== 'stretch';
    geo = {
      stop: pointAt(route, B), position, dot: dot ? pointAt(route, view.along) : null,
      before: pointAt(route, Math.max(0, B - 40)), after: pointAt(route, B + 40), mid: view.stretch ? pointAt(route, (view.stretch[0] + view.stretch[1]) / 2) : null,
      ringed: est.kind !== 'disc',
    };
    host.setAttribute('role', 'img');
    if (host.getAttribute('aria-label') !== aria) host.setAttribute('aria-label', aria);
    host.classList.toggle('is-held', Boolean(view.faded));
    if (disc.textContent !== String(line)) disc.textContent = String(line);
    disc.className = `bus-marker-disc ${KIND[est.kind]?.disc ?? ''}`.trim();
    labelEl.classList.toggle('is-dim', est.kind !== 'disc');
    if (labelEl.textContent !== label) labelEl.textContent = label;
    measure(sheetSize);
    const key = `${label}|${textScale()}`;
    if (key !== size.key) { labelEl.hidden = false; size = { key, w: labelEl.offsetWidth || label.length * 7 + 18, h: labelEl.offsetHeight || 22 }; }
    place();
  };

  const redraw = () => { featuresKey = ''; push(features); place(); }; // a style swap dropped the layers
  const onResize = () => { box.key = ''; place(); };
  map.on('move', place);
  map.on('resize', onResize);
  map.on('style.load', redraw);

  return {
    draw,
    remove: () => {
      alive = false;
      map.off('move', place);
      map.off('resize', onResize);
      map.off('style.load', redraw);
      try {
        ['bm-dot', 'bm-dash', 'bm-solid', 'bm-thin', 'bm-stretch', 'bm-case'].forEach((id) => { if (map.getLayer(id)) map.removeLayer(id); });
        if (map.getSource(BM_SOURCE)) map.removeSource(BM_SOURCE);
      } catch { /* style mid-swap: the new style has none of it */ }
      host.remove();
    },
  };
};

