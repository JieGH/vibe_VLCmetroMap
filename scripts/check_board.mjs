// Board Check (#270, ADR-0024 decision 11): `npm run check:board -- <stopId>` builds the app's own Cercanías board for a Renfe stop
// (renfeBoardRows with the timetable, GTFS-RT and `salidas`, as useRenfeBoard does), reads the Adif board once, prints both and
// lists the differences. Exits 1 on differences, 2 when a board could not be read. One request per source (2 GTFS-RT, 1 salidas, 1 Adif socket).
// The app code is loaded through Vite (extensionless imports, import.meta.glob); the app's relative /api/renfe URLs are pointed at Renfe directly.
process.env.TZ = 'Europe/Madrid';
import { createServer } from 'vite';

const stopId = process.argv.slice(2).find((a) => /^\d{5}$/.test(a));
if (!stopId) { console.error('Usage: npm run check:board -- <5-digit Renfe stop id>, e.g. 65000'); process.exit(2); }

const UA = { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36' };
const realFetch = globalThis.fetch;
globalThis.fetch = (url, opts = {}) => {
  const u = String(url);
  if (!u.startsWith('/api/renfe/')) return realFetch(url, opts);
  const host = /^\/api\/renfe\/(renfe-visor|renfe-json-cutter)\//.test(u) ? 'tiempo-real' : 'gtfsrt';
  return realFetch(`https://${host}.renfe.com${u.slice('/api/renfe'.length)}`, { ...opts, headers: { ...opts.headers, ...UA } });
};

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
const load = (p) => server.ssrLoadModule(p);
const fail = async (msg) => { console.error(msg); await server.close(); process.exit(2); };

try {
  const [{ renfeBoardRows, BOARD_ROWS }, live, { loadRenfeTimetable }, adifSvc, { compareBoards }, { serviceDayOf }, { dateOfKey }, stations] = await Promise.all([
    load('/src/services/renfeBoard.js'), load('/src/services/renfeLiveService.js'), load('/src/services/stationTimetableData.js'),
    load('/src/services/adifBoardService.js'), load('/src/services/boardCheck.js'), load('/src/services/stationTimetable.js'), load('/src/utils/dayKey.js'),
    load('/src/data/renfe/stations.json'),
  ]);
  const station = stations.default.find((s) => s.id === `renfe:${stopId}`);
  if (!station) await fail(`Stop ${stopId} is not in src/data/renfe/stations.json`);
  const now = new Date();

  // Adif: wait for the first board, 15 s at most.
  const adifBoard = new Promise((resolve) => {
    adifSvc.subscribeAdifBoard(stopId, (b) => resolve(b), (s) => s === 'error' && resolve(null));
    setTimeout(() => resolve(undefined), 15000).unref();
  });
  const [timetable, trains, salidas] = await Promise.all([
    loadRenfeTimetable(station.lines), live.fetchRenfeTrains(), live.fetchRenfeSalidas(stopId),
  ]);
  const board = await adifBoard;
  adifSvc.resetAdifBoardService();
  if (!board) await fail(board === null ? 'Adif socket failed (connection error).' : `No Adif board for ${stopId} within 15 s.`);
  if (!trains.length && !salidas.length) console.warn('Warning: no GTFS-RT trains and no salidas rows answered; our board is timetable-only.');

  const rows = renfeBoardRows({ timetable, stationId: stopId, now, trains, salidas });
  if (!rows.length) await fail(`Our board for ${stopId} is empty (no timetable rows); nothing to compare.`);
  const day = dateOfKey(serviceDayOf(now).key).getTime();
  const ours = rows.map((r) => ({ ...r, scheduledMs: day + r.scheduledMin * 60000 }));
  const adif = adifSvc.adifBoardRows(board, now.getTime());
  // Our board is cut at BOARD_ROWS: past its last row we cannot tell a missing train from a cut one.
  const windowEndMs = rows.length >= BOARD_ROWS ? day + (rows.at(-1).min + 1) * 60000 - 1 : Infinity;
  const { differences, spelling } = compareBoards({ ours, adif, windowEndMs });

  const hm = (ms) => new Date(ms).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  const fmt = (r, n) => `${hm(r.scheduledMs)} ${(r.line ?? r.product ?? '').padEnd(8)} ${String(n ?? '').padEnd(12)} ${String(r.destination ?? '').padEnd(28)} +${r.delayMin}  pl ${r.platform ?? '-'}`;
  console.log(`Board Check ${station.name} (${stopId}) at ${now.toISOString()}`);
  console.log(`\nOURS (${ours.length} rows, GTFS-RT ${trains.length}, salidas ${salidas.length}${Number.isFinite(windowEndMs) ? '' : ', not cut'})`);
  ours.forEach((r) => console.log('  ' + fmt(r, r.numbers.join('|'))));
  console.log(`\nADIF (${adif.length} rows, ${adif.filter((r) => r.line).length} Cercanías)`);
  adif.forEach((r) => console.log('  ' + fmt(r, r.number)));
  console.log(`\nDIFFERENCES (${differences.length})`);
  for (const d of differences) {
    const what = d.kind === 'missing-ours' ? `on Adif, missing from ours: ${fmt(d.row, d.number)}`
      : d.kind === 'extra-ours' ? `on ours, not on Adif: ${fmt(d.row, d.row.numbers.join('|'))}`
        : `${d.kind} differs, ours ${d.ours}, Adif ${d.adif}`;
    console.log(`  ${hm(d.at)} ${d.number} ${what}`);
  }
  if (spelling.length) console.log(`\nNote: spelling only (accents/case): ${spelling.map(([a, b]) => `"${a}" vs "${b}"`).join(', ')}`);
  await server.close();
  process.exit(differences.length ? 1 : 0);
} catch (e) {
  await fail(`check:board failed: ${e.stack ?? e}`);
}
