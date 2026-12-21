// The strict terminus matcher (audit F0) against the census of the live spellings of 2026-12-01 and 2026-11-30
// (docs/research/live-tracking-audit/census.json: 90 SAE and 45 GPS spellings on 44 lines).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { sameTerminus } from './terminusName';
import { matchesDirection } from '../busGps';
import aliasData from '../../data/emt-headsign-aliases.json';

const fullCensus = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'docs/research/live-tracking-audit/census.json'), 'utf8'));
// Lines 8, 10 and 11 were in the census (recorded 2026-12-01) but the EMT feed of 2026-12-10 dropped them (#251): 6 SAE and 2 GPS spellings.
const REMOVED_LINES = ['8', '10', '11'];
const census = { ...fullCensus, lines: fullCensus.lines.filter((l) => !REMOVED_LINES.includes(String(l.line))) };
const timetable = (line) => JSON.parse(fs.readFileSync(path.resolve(process.cwd(), `src/data/stop-timetables/L${line}.json`), 'utf8'));
const headsOf = (line) => [...new Set(timetable(line).patterns.map((p) => p.h))];
const plain = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const old = (a, b) => { const x = plain(a); const y = plain(b); return Boolean(x && y && (x === y || (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x))))); };
const endOf = (t) => { const s = t.lastIndexOf(' - '); return s >= 0 ? t.slice(s + 3) : t.slice(t.lastIndexOf('-') + 1); };
const resolve = (line, name) => headsOf(line).filter((h) => sameTerminus(name, h, line));
const spellings = census.lines.flatMap((l) => [...l.sae.map((s) => ({ line: l.line, kind: 'SAE', name: s.name })), ...l.gps.map((g) => ({ line: l.line, kind: 'GPS', trayecto: g.name, name: endOf(g.name) }))]);

// What the five aliases are for: the spellings the old rule missed (or caught only by "contains": 67)
const EXPECTED = { '63|C. Burjassot': 'Campus de Burjassot', '63|Est. del Nord': 'Bailén - Ermita', '98|Est. Cabanyal': 'Estació del Cabanyal', '35|Ctat.Art i C.': 'C.Arts i Cièn', '67|El Pouet/Campanar': 'Campanar' };

describe('the census: every live spelling is exactly one timetable headsign of its line', () => {
  it('has the 90 SAE and 45 GPS spellings of the recordings, less those of the removed lines (84 and 43)', () => {
    REMOVED_LINES.forEach((l) => expect(fs.existsSync(path.resolve(process.cwd(), `src/data/stop-timetables/L${l}.json`)), `L${l} is back`).toBe(false));
    expect(fullCensus.lines.flatMap((l) => l.sae)).toHaveLength(90);
    expect(fullCensus.lines.flatMap((l) => l.gps)).toHaveLength(45);
    expect(spellings.filter((s) => s.kind === 'SAE')).toHaveLength(84);
    expect(spellings.filter((s) => s.kind === 'GPS')).toHaveLength(43);
  });

  it('resolves each to exactly one headsign, and never to another one than the old rule or the listed alias gave', () => {
    const bad = [];
    for (const s of spellings) {
      const got = resolve(s.line, s.name);
      const wanted = EXPECTED[`${s.line}|${s.name}`];
      const before = headsOf(s.line).filter((h) => old(h, s.name));
      if (got.length !== 1) bad.push(`${s.line} ${s.kind} "${s.name}" -> ${JSON.stringify(got)}`);
      else if (wanted ? got[0] !== wanted : !before.includes(got[0])) bad.push(`${s.line} ${s.kind} "${s.name}" -> wrong ${got[0]}`);
    }
    expect(bad).toEqual([]);
  });

  it('loses no match the old rule had right: the spellings it resolved to one headsign still do', () => {
    for (const s of spellings) {
      const before = headsOf(s.line).filter((h) => old(h, s.name));
      if (before.length === 1) expect(resolve(s.line, s.name)).toEqual(before);
    }
  });

  it('GPS: every trayecto of the census points the right way through matchesDirection with its line', () => {
    for (const s of spellings.filter((x) => x.kind === 'GPS')) {
      const hit = headsOf(s.line).filter((h) => matchesDirection(s.trayecto, h, s.line));
      expect(hit, `${s.line} ${s.trayecto}`).toHaveLength(1);
    }
  });

  it('the aliases are all used: each of the five spellings misses without them and none is needed twice', () => {
    for (const [k, head] of Object.entries(EXPECTED)) {
      const [line, name] = k.split('|');
      expect(sameTerminus(name, head, line)).toBe(true);
      expect(sameTerminus(name, head, undefined)).toBe(plain(name) === plain(head)); // the line is required for an alias
    }
    expect(Object.values(aliasData.aliases).reduce((n, a) => n + Object.keys(a).length, 0)).toBe(5);
  });
});

describe('unknown and different names resolve to none', () => {
  it('a name not in the census resolves to no headsign of any line', () => {
    for (const l of census.lines) {
      for (const name of ['Zzz Terminus', 'Est.', 'Torrent', 'Campus', 'Nord', '']) expect(resolve(l.line, name), `${l.line} ${name}`).toEqual([]);
    }
  });
  it('a name is not a headsign by containing or being contained: strict', () => {
    expect(sameTerminus('Torrent', 'Torrent Avinguda', '1', 'metro')).toBe(false);
    expect(sameTerminus('Torrent Avinguda', 'Torrent', '1', 'metro')).toBe(false);
    expect(sameTerminus('Est.del Nord', 'Bailén - Est.del Nord', '67')).toBe(false);
    expect(sameTerminus('Campanar', 'Nou Campanar', '92')).toBe(false);
  });
  it('an alias belongs to its line and its headsign', () => {
    expect(sameTerminus('C. Burjassot', 'Bailén - Ermita', '63')).toBe(false);
    expect(sameTerminus('C. Burjassot', 'Campus de Burjassot', '62')).toBe(false);
    expect(sameTerminus('C. Burjassot', 'Campus de Burjassot', '63', 'metro')).toBe(false);
    expect(sameTerminus('Campus de Burjassot', 'C. Burjassot', '63')).toBe(true); // either order
  });
  it('equal after normalising: case, accents, dots, spaces', () => {
    expect(sameTerminus('P.Ajuntament ', 'P. AJUNTAMENT', '4')).toBe(true);
    expect(sameTerminus('Blasco Ibañez', 'Blasco Ibáñez', '81')).toBe(true);
    expect(sameTerminus('Tres Creus -  La Marina', 'Tres Creus - La Marina', '95')).toBe(true);
    expect(sameTerminus('', 'Torrent', '7')).toBe(false);
    expect(sameTerminus(undefined, undefined, '7')).toBe(false);
  });
});

describe('headsigns no live feed was seen to name (night and weekend workings)', () => {
  // every timetable headsign that none of the census spellings resolves to
  const unobserved = census.lines.flatMap((l) => headsOf(l.line)
    .filter((h) => !spellings.some((s) => s.line === l.line && sameTerminus(s.name, h, l.line)))
    .map((h) => ({ line: l.line, head: h })));

  it('are listed in the data file, nothing else is', () => {
    expect(unobserved.map((u) => `${u.line} ${u.head}`)).toEqual(['98 Pass. Marítim']);
    expect(Object.entries(aliasData.unseen).flatMap(([line, m]) => Object.keys(m).map((h) => `${line} ${h}`))).toEqual(['98 Pass. Marítim']);
  });
  it('keep the old "contains" rule as a fallback, only when no other headsign of their line matches the name', () => {
    expect(sameTerminus('Pass.Marítim - Hospital', 'Pass. Marítim', '98')).toBe(true);
    expect(sameTerminus('Pass. Marítim Av. Cid', 'Pass. Marítim', '98')).toBe(false); // it names another headsign of the line too
    expect(sameTerminus('Pass.Marítim - Hospital', 'Pass. Marítim', '93')).toBe(false); // line 93 has no unseen headsign
  });
  it('the data file names real headsigns: aliases and unseen rivals exist in the timetable of their line', () => {
    for (const [line, byHead] of Object.entries({ ...aliasData.aliases, ...aliasData.unseen })) {
      for (const [head, others] of Object.entries(byHead)) {
        expect(headsOf(line), `${line} ${head}`).toContain(head);
        if (aliasData.unseen[line]?.[head]) others.forEach((o) => expect(headsOf(line)).toContain(o));
      }
    }
  });
});

describe('Metro: strict equality, the recorded FGV rows keep their trains', () => {
  it('every destination of the recorded FGV answers is exactly one headsign of its line', () => {
    const rec = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'docs/research/live-tracking-audit/records.json'), 'utf8'));
    let rows = 0;
    for (const r of rec.fgv) {
      for (const [l, dest] of r.rows) {
        rows += 1;
        const d = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), `src/data/station-timetables/L${l}.json`), 'utf8'));
        const heads = [...new Set(d.patterns.map((p) => p.h))];
        expect(heads.filter((h) => sameTerminus(dest, h, String(l), 'metro')), `L${l} ${dest}`).toEqual(heads.filter((h) => plain(h) === plain(dest)));
        expect(heads.filter((h) => sameTerminus(dest, h, String(l), 'metro'))).toHaveLength(1);
      }
    }
    expect(rows).toBe(91);
  });
});

describe('R4: Metro keeps the contains rule for a name no headsign of the Line equals, only when exactly one headsign of the Line matches', () => {
  it('Torrent and Torrent Avinguda stay separate on L1; an abbreviation of L7\'s only Torrent headsign matches', () => {
    expect(sameTerminus('Torrent', 'Torrent Avinguda', '1', 'metro')).toBe(false);
    expect(sameTerminus('Torrent Avinguda', 'Torrent', '1', 'metro')).toBe(false);
    expect(sameTerminus('Torrent Av.', 'Torrent Avinguda', '7', 'metro')).toBe(true);
    expect(sameTerminus('Torrent Av.', 'Torrent Avinguda', '1', 'metro')).toBe(false); // ambiguous on L1: it contains "Torrent" too
    expect(sameTerminus('Torrent Av.', 'Torrent', '1', 'metro')).toBe(false); // ambiguous on L1, and not the "Torrent" headsign either
    expect(sameTerminus('Torrent Av.', 'Torrent Avin', '7', 'metro')).toBe(false); // neither is a headsign of the Line
    expect(sameTerminus('Torrent', 'Torrent Avinguda', '7', 'metro')).toBe(true); // equal to no headsign of L7, and one headsign only contains it
  });
  it('lists the metro headsigns of each Line as the timetables have them', () => {
    for (const [line, heads] of Object.entries(aliasData.metro)) {
      const d = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), `src/data/station-timetables/L${line}.json`), 'utf8'));
      expect([...new Set(d.patterns.map((p) => p.h))].sort()).toEqual([...heads].sort());
    }
  });
  it('the only nesting of headsigns on a Metro Line is L1 Torrent / Torrent Avinguda', () => {
    const nested = [];
    for (const [line, heads] of Object.entries(aliasData.metro)) heads.forEach((a) => heads.forEach((b) => { if (a < b && (plain(a).includes(plain(b)) || plain(b).includes(plain(a)))) nested.push(`L${line} ${a} | ${b}`); }));
    expect(nested).toEqual(['L1 Torrent | Torrent Avinguda']);
  });
});
