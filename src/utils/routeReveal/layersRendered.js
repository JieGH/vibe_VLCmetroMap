import { JOURNEY_SOURCE } from '../journeyMapLayers';

// Resolves once the map has painted the journey source after a setData, so the reveal canvas never fades over a frame without a route.
// `waits` collects each pending wait's cancel (which resolves it), so closing leaves no listener, timer or frame behind.
export const layersRendered = (map, waits, safetyMs = 1500) => new Promise((resolve) => {
  let raf = 0; let raf2 = 0;
  const onSource = (e) => { if (e.sourceId === JOURNEY_SOURCE && e.isSourceLoaded) map.once('render', end); };
  const stop = () => { clearTimeout(timer); map.off('sourcedata', onSource); map.off('render', end); cancelAnimationFrame(raf); cancelAnimationFrame(raf2); waits.delete(stop); resolve(); };
  const end = () => { map.off('render', end); raf = requestAnimationFrame(() => { raf2 = requestAnimationFrame(stop); }); };
  const timer = setTimeout(stop, safetyMs); // the map never reported: the reveal also has its own net
  waits.add(stop);
  map.on('sourcedata', onSource);
});
