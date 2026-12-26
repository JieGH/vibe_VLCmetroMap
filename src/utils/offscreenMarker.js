// Station and bus stop markers outside the screen are hidden and left alone (#361). MapLibre writes a new position to every
// marker in every frame of a drag, and each marker is its own layer, so about 200 off-screen writes made the drag late.

// Measured in the build: half of the biggest marker (a bus stop badge with its line chips, at the biggest text size) is 81 px,
// 97 px with the nearby scale of 1.2, and about 102 px with its shadow. The margin is bigger, so nothing pops in at the edge.
export const OFFSCREEN_MARGIN = 120;

const sizes = new WeakMap(); // map -> {w, h}, read once and again on 'resize', never per marker or frame

const sizeOf = (map) => {
  let size = sizes.get(map);
  if (!size) {
    const read = () => { const c = map.getContainer(); size.w = c.clientWidth; size.h = c.clientHeight; };
    size = { w: 0, h: 0 };
    sizes.set(map, size);
    read();
    map.on('resize', read);
  }
  return size;
};

/**
 * Call before `marker.addTo(map)`. While the marker's position is more than OFFSCREEN_MARGIN outside the screen, its element
 * gets `display: none` and MapLibre does not update it; near the screen it gets its own display back and MapLibre updates it
 * as usual. The marker is checked at its position of that moment, so a fast move cannot leave a hole.
 * Wraps MapLibre's `_update` (a private arrow property that `addTo` registers on the map): there is no public hook
 * for "skip this marker". Without a function there (a MapLibre that renamed it) nothing changes and markers work as before.
 */
export function hideOffscreen(marker, map) {
  const update = marker._update;
  if (typeof update !== 'function') return marker;
  const el = marker.getElement();
  let own = null; // the element's own display while hidden
  marker._update = (e) => {
    const { w, h } = sizeOf(map);
    if (w > 0 && h > 0) {
      const { x, y } = map.project(marker.getLngLat());
      const o = marker.getOffset();
      const px = x + o.x, py = y + o.y;
      if (px < -OFFSCREEN_MARGIN || py < -OFFSCREEN_MARGIN || px > w + OFFSCREEN_MARGIN || py > h + OFFSCREEN_MARGIN) {
        if (own === null) { own = el.style.display; el.style.display = 'none'; }
        return;
      }
    }
    if (own !== null) { el.style.display = own; own = null; }
    update(e);
  };
  return marker;
}
