// Loads the app's real modules in Node (vite SSR, no dev server, cache outside the repo).
import { createServer } from 'vite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
export const ROOT = path.resolve(import.meta.dirname, '../../..');
// ONROUTE=off: today's on-route boarding (tripProgress.js, uncommitted) taken out in memory, the file is untouched.
const noOnRoute = { name: 'no-on-route', transform: (code, id) => { if (process.env.ONROUTE !== 'off' || !id.endsWith('/tripProgress.js')) return null; const out = code.replace(/ \?\? onRoute\([^;]*?fromStop\)/g, ''); if (out === code) throw new Error('onRoute not found'); return out; } };
// ALIAS=on: the proposed aliases, in memory only, to measure what they regain (line-less here; the real fix is per line).
const aliases = { name: 'aliases', transform: (code, id) => (process.env.ALIAS === 'on' && id.endsWith('/terminusName.js') ? `${code.replace('export const sameTerminus', 'const same0')}\nconst AL = [['Campus de Burjassot', 'C. Burjassot'], ['Bailén - Ermita', 'Est. del Nord'], ['Estació del Cabanyal', 'Est. Cabanyal'], ['C.Arts i Cièn', 'Ctat.Art i C.']];\nexport const sameTerminus = (a, b) => same0(a, b) || AL.some(([x, y]) => (a === x && plainName(b) === plainName(y)) || (b === x && plainName(a) === plainName(y)));` : null) };
export const load = async (paths) => {
  const s = await createServer({ root: ROOT, configFile: false, logLevel: 'error', plugins: [noOnRoute, aliases], appType: 'custom', cacheDir: path.join(os.tmpdir(), 'lta-vite'), server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  const out = {};
  for (const p of paths) Object.assign(out, await s.ssrLoadModule(p));
  out.close = () => s.close();
  return out;
};
export const json = (p) => JSON.parse(fs.readFileSync(path.resolve(ROOT, p), 'utf8'));
export const timetables = () => fs.readdirSync(path.join(ROOT, 'src/data/stop-timetables')).filter((f) => f[0] === 'L').map((f) => json(`src/data/stop-timetables/${f}`));
