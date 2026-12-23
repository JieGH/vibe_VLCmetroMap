// Incident recorder (#297, roadmap #291): reads FGV's `incidencias` feed in es, ca and en every 5 minutes and appends an answer to
// recordings/incidents/<lang>.jsonl (git-ignored) only when it differs from the last saved one of that language, so the start and the end of an incident are both kept.
//   node scripts/record_incidents.mjs          run until Ctrl-C (a restart continues from the files, nothing is overwritten)
//   node scripts/record_incidents.mjs --once   one read of each language, then exit (smoke run)
// Rows: { t, lang, body } for a saved answer; { t, lang, odd, status, raw } for an answer that is not the feed's shape (raw text kept, once per distinct text).
// A network failure or timeout is only logged. Nothing here ends the run except Ctrl-C or --once.
import fs from 'node:fs';
import { decide } from './incidentRecorderCore.mjs';

const DIR = 'recordings/incidents';
const LANGS = ['es', 'ca', 'en'];
const EVERY_MS = 5 * 60000;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const log = (...a) => console.log(new Date().toISOString(), ...a);

fs.mkdirSync(DIR, { recursive: true });
const file = (lang) => `${DIR}/${lang}.jsonl`;
const state = {}; // lang -> { last: text of the last saved answer or null, odd: raw text of the last odd answer }
for (const lang of LANGS) {
  const rows = fs.existsSync(file(lang)) ? fs.readFileSync(file(lang), 'utf8').split('\n').filter(Boolean) : [];
  let last = null; let odd = null;
  for (const l of rows) { try { const r = JSON.parse(l); if (r.body) last = JSON.stringify(r.body); else if (r.odd) odd = r.raw; } catch { /* a torn last line */ } }
  state[lang] = { last, odd };
}

async function poll(lang) {
  const url = `https://www.fgv.es/fgv/app/${lang}/api/v1/V/incidencias`;
  let res; let raw;
  try {
    res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
    raw = await res.text();
  } catch (e) { return log(lang, 'failed:', e.message); } // ordinary network failure: logged, nothing saved
  const s = state[lang];
  const d = res.ok ? decide(s.last, raw) : { save: false, odd: `HTTP ${res.status}` };
  const t = Date.now();
  if (d.odd) {
    log(lang, 'unexpected answer:', d.odd);
    if (raw !== s.odd) { fs.appendFileSync(file(lang), JSON.stringify({ t, lang, odd: d.odd, status: res.status, raw }) + '\n'); s.odd = raw; }
  } else if (d.save) {
    fs.appendFileSync(file(lang), JSON.stringify({ t, lang, body: d.body }) + '\n'); // sync append: a crash loses nothing
    s.last = d.text;
    log(lang, 'saved a changed answer:', d.text.slice(0, 120));
  } else log(lang, 'unchanged');
}

const round = () => Promise.all(LANGS.map(poll)).catch((e) => log('error:', e.message)); // a write error is logged, the next round tries again
await round();
if (process.argv.includes('--once')) process.exit(0);
log(`recording to ${DIR}/ every ${EVERY_MS / 60000} min, Ctrl-C stops`);
setInterval(round, EVERY_MS);
