// The proposed strict matcher against every spelling of the census: equal after normalising, or in an explicit alias table per line and headsign.
import fs from 'node:fs'; import path from 'node:path'; import { json, ROOT } from './app.mjs';
const n = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const alias = json('src/data/emt-headsign-aliases.json').aliases; // the app's own data file (the audit proposed these five)
const hit = (line, heads, name) => heads.filter((h) => n(h) === n(name) || (alias[line]?.[h] ?? []).some((a) => n(a) === n(name)));
const end = (t) => { const s = t.lastIndexOf(' - '); return s >= 0 ? t.slice(s + 3) : t.slice(t.lastIndexOf('-') + 1); };
let no = []; let res = { sae: 0, gps: 0, two: 0 };
json('docs/research/live-tracking-audit/census.json').lines.forEach((l) => { const H = l.heads.map((x) => x.h); l.sae.forEach((s) => { const k = hit(l.line, H, s.name); if (k.length === 1) res.sae += 1; else if (k.length) res.two += 1; else no.push(`${l.line} SAE ${s.name}`); }); l.gps.forEach((g) => { const k = hit(l.line, H, end(g.name)); if (k.length === 1) res.gps += 1; else if (k.length) res.two += 1; else no.push(`${l.line} GPS ${g.name}`); }); });
console.log(res, 'unresolved', no); console.log('aliases', Object.values(alias).reduce((a, x) => a + Object.keys(x).length, 0)); void fs; void path; void ROOT;
