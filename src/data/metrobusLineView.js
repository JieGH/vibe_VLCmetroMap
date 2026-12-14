// The MetroBus line view (#198): the card, route ribbons and tappable stops of one line.
// Built like an EMT line for BusLineInspector; #199 (search) opens a line with this too.
import { getMetrobusLines, getMetrobusLineDetail, getMetrobusStops, getSharedStops, METROBUS_COLOR } from './metrobusData';
import { getAllBusStops } from './emtData';

/** `lineRef` is a short name ("161A") or a line id; resolves to a BusLineInspector line or null. */
export const getMetrobusLineView = async (lineRef) => {
  const ref = String(lineRef).toLowerCase();
  const lines = await getMetrobusLines();
  const meta = lines.find((l) => l.id === String(lineRef)) || lines.find((l) => l.shortName.toLowerCase() === ref);
  const detail = meta && (await getMetrobusLineDetail(meta.id));
  if (!detail) return null;

  const [mbStops, shared] = await Promise.all([getMetrobusStops(), getSharedStops()]);
  const byCode = new Map(mbStops.map((s) => [s.stopCode, s]));
  const emtByCode = new Map(getAllBusStops().map((s) => [String(s.stopCode), s]));
  const codes = [...new Set(Object.values(detail.stops).flat())];
  const stops = codes.map((code) => byCode.get(code)).filter(Boolean).map((s) => {
    const stop = shared.has(s.stopCode) && emtByCode.get(s.stopCode)
      ? { ...emtByCode.get(s.stopCode), metrobusLines: s.lines || [] }
      : { ...s, network: 'metrobus' };
    // A Shared Stop keeps the EMT name; only the code comes from the MetroBus stop.
    return stop.network === 'metrobus' ? { ...stop, code: s.stopCode, name: s.stopName } : { ...stop, code: s.stopCode };
  });
  const routes = Object.entries(detail.shapes)
    .filter(([, c]) => c?.length > 1)
    .map(([dir, coordinates]) => ({ id: `${meta.id}-${dir}`, name: meta.longName, color: METROBUS_COLOR, coordinates }));

  return { id: meta.shortName, number: meta.shortName, name: meta.longName, type: 'bus', network: 'metrobus', color: METROBUS_COLOR, stops, routes };
};
