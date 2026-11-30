// Sequencing around the reveal, kept apart from the drawing (routeReveal.js) so it can be tested with fakes.
// open(journey): dim dots + camera fit while shapes load; wait at most shapeWaitMs after the fit; reveal what resolved
// (straight stop-to-stop for legs still missing); a leg that resolves later cross-fades into place.
// A journey id plays once: open() with the same id (back from On trip), update() (live tick, walk re-route) never replay.
// Identity is tripKey + journey id (walk-only journeys all have id 'w', so the caller passes the Origin and Destination, e.g. origin>destination). close() forgets it, so re-opening replays. No app imports: the app passes its own planner / layer / camera functions.
export function createRevealFlow({ map, makeReveal, resolveShape, build, putLayers, fitCamera, zoomMs = 200, shapeWaitMs = 600, idOf = (j) => j.id, legKeyOf = () => '' }) {
  let cur = null;
  const reveal = makeReveal(() => (cur && cur.phase === 'reveal' ? show(cur, cur.animated) : undefined));

  const show = (c, data) => { c.shown = data; return putLayers(data); };
  const sleep = (c, ms) => new Promise((res) => { const id = setTimeout(res, ms); c.timers.push(id); });
  const alive = (c) => cur === c;
  const dispose = (c) => { c.timers.forEach(clearTimeout); c.timers = []; c.offs.forEach((f) => f()); c.offs = []; };

  const fadeLate = async (c) => { // cross-fade each late leg from the straight line the layers show into its real shape
    if (c.fading) return; c.fading = true;
    try {
      while (alive(c) && c.late.size) {
        const legs = [...c.late]; c.late.clear();
        const next = build(c.journey, c.shapes); const old = c.shown?.lines ?? [];
        const sameCount = old.length === next.lines.length;
        const oldLines = legs.map((i) => (sameCount ? old[i] : null)).filter(Boolean);
        await reveal.crossfade(oldLines, () => show(c, next));
      }
    } catch { reveal.cancel(); } // the layers keep the picture they show
    c.fading = false;
    try { if (alive(c) && c.dirty) { c.dirty = false; show(c, build(c.journey, c.shapes)); } } catch { /* same */ } // a live tick arrived during the fade
  };

  const sameLine = (a, b) => a?.length === b.length && a.every((p, k) => p[0] === b[k][0] && p[1] === b[k][1]);
  const land = (c, i, coords, legKey) => { // a shape from resolveShape or setShape; an identical one is not news
    if (legKey !== undefined && legKey !== legKeyOf(c.journey.legs[i])) return; // it belongs to a superseded Leg (another Line)
    if (!alive(c) || !Array.isArray(coords) || coords.length < 2 || sameLine(c.shapes.get(i), coords)) return;
    c.shapes.set(i, coords);
    if (c.phase === 'live') { c.late.add(i); fadeLate(c); } else if (c.phase === 'reveal') c.late.add(i); // lands after the animated picture is fixed
  };

  const sequence = async (c) => {
    const straight = build(c.journey, new Map());
    reveal.preview({ dots: straight.dots });
    const onMove = (e) => { if (e?.originalEvent) c.skip = true; };
    map.on('movestart', onMove); c.offs.push(() => map.off('movestart', onMove));
    const fetches = c.journey.legs.map((leg, i) => { const k = legKeyOf(leg); return Promise.resolve().then(() => resolveShape(leg, i)).then((coords) => land(c, i, coords, k), () => {}); });
    try { await fitCamera(straight.frame, c.skip ? 0 : (typeof zoomMs === 'function' ? zoomMs() : zoomMs)); } catch { /* camera failed: reveal anyway */ }
    if (!alive(c)) return;
    c.phase = 'shapes';
    if (!c.skip) await Promise.race([Promise.all(fetches), sleep(c, shapeWaitMs)]);
    if (!alive(c)) return;
    c.animated = build(c.journey, c.shapes); // what the canvas draws and the layers will show: legs still missing stay straight
    c.late = new Set(); // collects only legs that resolve from here on
    const had = new Set(c.shapes.keys());
    c.phase = 'reveal';
    if (c.skip) { reveal.cancel(); await show(c, c.animated); } else await reveal.start(c.animated);
    if (!alive(c)) return;
    c.phase = 'live';
    // legs that resolved during the reveal, and a journey object that changed meanwhile
    c.shapes.forEach((_, i) => { if (!had.has(i)) c.late.add(i); });
    if (c.late.size) fadeLate(c); else if (c.dirty) { c.dirty = false; show(c, build(c.journey, c.shapes)); } // the layers already hold the animated picture
    dispose(c);
  };

  return {
    reveal,
    get id() { return cur?.id ?? null; },
    open(journey, tripKey = '') {
      const id = `${tripKey}|${idOf(journey)}`;
      if (cur && cur.id === id) { this.update(journey); return Promise.resolve(); }
      this.close();
      const c = { id, key: tripKey, journey, shapes: new Map(), late: new Set(), phase: 'zoom', timers: [], offs: [], skip: false, shown: null, animated: null, fading: false, dirty: false };
      cur = c;
      return sequence(c).catch(() => { if (cur === c) reveal.cancel(); }).finally(() => { if (cur !== c) dispose(c); });
    },
    update(journey) {
      if (!cur || `${cur.key}|${idOf(journey)}` !== cur.id) return;
      cur.journey.legs.forEach((leg, i) => { if (!journey.legs[i] || legKeyOf(leg) !== legKeyOf(journey.legs[i])) cur.shapes.delete(i); }); // a changed Line draws straight until its own shape lands
      cur.journey = journey;
      if (cur.phase === 'live' && !cur.fading) show(cur, build(journey, cur.shapes)); else cur.dirty = true; // applied when the reveal / fade ends
    },
    setShape(i, coords) { if (cur) land(cur, i, coords); }, // a shape the app got elsewhere (a re-routed walk)
    close() { if (cur) { const c = cur; cur = null; dispose(c); } reveal.cancel(); },
    destroy() { this.close(); reveal.destroy(); },
  };
}
