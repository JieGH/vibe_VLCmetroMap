// Applies the sidebar Line filter to the metro layers and lays out side-by-side offsets.
// Per map: the latest requested filter wins, and one pending 'style.load' listener applies it
// when the layers are not there yet (a theme swap or a still-loading style, #190 M1).
const state = new WeakMap();

const tryApply = (map, filter, { lineFeatures, returnLegFeatures, lineRenderConfig }) => {
  try {
    // Not isStyleLoaded(): it stays false while any tile loads (see journeyMapLayers #178).
    if (!map.style || !map.getLayer('metro-fill') || !map.getLayer('metro-casing')) return false;
    let expr = null;
    if (Array.isArray(filter) && filter.length > 0) {
      expr = ['any', ...filter.map(f => ['==', ['get', 'line'], f])];
    } else if (filter && typeof filter === 'string') {
      expr = ['==', ['get', 'line'], filter];
    }
    map.setFilter('metro-fill', expr);
    map.setFilter('metro-casing', expr);

    // Compute side-by-side offsets when multiple lines are visible.
    // If no filter, reset offsets to 0.
    const allLines = lineFeatures.map(l => String(l.properties.line));
    const visible = Array.isArray(filter) && filter.length > 0 ? filter.map(String) : allLines;
    const spacing = (lineRenderConfig && Number.isFinite(lineRenderConfig.offsetSpacing)) ? lineRenderConfig.offsetSpacing : 6; // pixels
    const offsets = {};
    // Group visible lines by an approximate geometry key so identical/shared
    // geometries are not offset apart (they represent the same track).
    const geomKey = (id) => {
      const feat = lineFeatures.find(l => String(l.properties.line) === String(id));
      if (!feat || !feat.geometry || !feat.geometry.coordinates) return id;
      return feat.geometry.coordinates.map(c => `${c[0].toFixed(5)},${c[1].toFixed(5)}`).join('|');
    };
    const groups = {};
    visible.forEach(id => {
      const key = geomKey(id);
      groups[key] = groups[key] || [];
      groups[key].push(String(id));
    });
    // Standalone lines (like Line 4 running on its own dedicated tracks) MUST have offset 0
    // to prevent twisting, miter spikes, or self-intersecting loops on corners.
    // Only lines sharing the exact same track corridor receive a subtle side-by-side offset.
    for (const feat of lineFeatures) {
      offsets[String(feat.properties.line)] = 0;
    }
    for (const key of Object.keys(groups)) {
      const group = groups[key];
      if (group.length > 1) {
        for (let i = 0; i < group.length; i++) {
          const id = group[i];
          offsets[id] = (i - (group.length - 1) / 2) * Math.min(spacing, 4);
        }
      }
    }
    // apply offsets to features
    for (const feat of lineFeatures) {
      const id = String(feat.properties.line);
      feat.properties.offset = offsets[id] || 0;
    }
    // update source data so `line-offset` picks up new offsets
    const src = map.getSource('metro-lines');
    if (src && typeof src.setData === 'function') src.setData({ type: 'FeatureCollection', features: [...lineFeatures, ...returnLegFeatures] });
    return true;
  } catch (err) {
    console.warn('applyLineFilter suppressed error during style transition:', err);
    return false;
  }
};

/**
 * @param {object} map MapLibre map
 * @param {string|string[]|null} filter
 * @param {{ lineFeatures: object[], returnLegFeatures: object[], lineRenderConfig: object }} ctx
 * @returns {boolean} whether it applied straight away
 */
export const applyLineFilter = (map, filter, ctx) => {
  if (!map) return false;
  const st = state.get(map) || {};
  state.set(map, st);
  st.filter = filter;
  st.ctx = ctx;
  if (tryApply(map, filter, ctx)) {
    if (st.cb) { map.off('style.load', st.cb); st.cb = null; }
    return true;
  }
  if (!st.cb) {
    // One retry per map; later style.load events are covered by MapView's own handler.
    st.cb = () => { st.cb = null; tryApply(map, st.filter, st.ctx); };
    map.once('style.load', st.cb);
  }
  return false;
};
