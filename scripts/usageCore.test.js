import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fetchEvents, runUsage, parseRows, readableReport, writeUsage, explain } from './usageCore.mjs';

const NOW = Date.UTC(2026, 11, 23, 12, 0); // Madrid day 2026-12-23, so 2026-12-22 is the last finished day
const ev = (id, day, extra = {}) => ({ id, at: `${day}T10:00:00Z`, day, session: `s${id}`, type: 'user_visit', name: null, platform: 'iOS', lang: 'en-GB', country: null, city: null, version: null, detail: null, ...extra });
const ROWS = [ev(1, '2026-12-20'), ev(2, '2026-12-20', { type: 'feedback', detail: '{"text":"Great <app> & more"}' }), ev(3, '2026-12-22')];
const page = (rows) => `[{"results":${JSON.stringify(rows)},"success":true,"meta":{}}]`;

// A fake wrangler over a list of rows: it answers the `id > N ... LIMIT n` query it is given.
const wrangler = (rows, calls = []) => async (args) => {
  const sql = args[args.indexOf('--command') + 1];
  calls.push(args);
  const [, last, limit] = sql.match(/id > (\d+) ORDER BY id LIMIT (\d+)/);
  return `\n ⛅️ wrangler 4\n${page(rows.filter((r) => r.id > +last).slice(0, +limit))}\nnpm notice New version available\n`;
};

let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-')); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const snapshot = () => fs.readdirSync(dir, { recursive: true }).sort().map((f) => [f, fs.statSync(path.join(dir, f)).isFile() ? read(f) : null]);

describe('fetchEvents', () => {
  it('pages by id until a short page, remote by default and local on request', async () => {
    const calls = [];
    const rows = Array.from({ length: 5 }, (_, i) => ev(i + 1, '2026-12-20'));
    expect((await fetchEvents(wrangler(rows, calls), { pageSize: 2 })).map((r) => r.id)).toEqual([1, 2, 3, 4, 5]);
    expect(calls).toHaveLength(3);
    expect(calls[0]).toContain('--remote');
    await fetchEvents(wrangler(rows, calls), { local: true });
    expect(calls.at(-1)).toContain('--local');
    expect(calls.at(-1)).not.toContain('--remote');
  });

  it('reads the JSON between wrangler banners and notices', () => {
    expect(parseRows(`npm warn x\n${page(ROWS)}\nnpm notice y`)).toHaveLength(3);
    expect(parseRows(page([]))).toEqual([]);
  });

  it('rejects an answer that is not rows', () => {
    expect(() => parseRows('nothing here')).toThrow();
    expect(() => parseRows('[{"error":{"text":"no such table"}}]')).toThrow();
  });

  it('does not take a failed query for an empty log', () => {
    expect(() => parseRows('[{"results":[],"success":false,"error":"overloaded"}]')).toThrow();
  });

  it('gives wrangler its own reason when it is none of the known ones, and points a trial run at the local database', () => {
    const err = Object.assign(new Error('Command failed: npx wrangler d1 execute'), { stderr: 'npm notice x\n✘ [ERROR] D1 is overloaded\n', stdout: '' });
    expect(explain(err)).toContain('D1 is overloaded');
    // What wrangler 4.177 prints with --json: the reason is on a line of its own.
    const json = Object.assign(new Error('Command failed'), { stderr: '', stdout: '{\n  "error": {\n    "text": "too many requests"\n  }\n}' });
    expect(explain(json)).toContain('too many requests');
    expect(explain(new Error('no such table: events'), { local: true })).toMatch(/--local/);
    expect(explain(Object.assign(new Error('EACCES'), { writing: true }))).toMatch(/write/);
  });

  it('says in plain words what went wrong', () => {
    expect(explain(new Error('You are not authenticated. Run wrangler login'))).toMatch(/logged in/i);
    expect(explain(new Error('D1_ERROR: no such table: events'))).toMatch(/migrations apply/);
    expect(explain(new Error('fetch failed ENOTFOUND api.cloudflare.com'))).toMatch(/network/i);
  });
});

describe('readableReport', () => {
  it('turns the Telegram HTML into Markdown and keeps the users words', () => {
    expect(readableReport('<b>Xarxa usage, 2026-12-22</b>\n\n<b>Feedback</b>\n• Great &lt;app&gt; &amp; more')).toBe('**Xarxa usage, 2026-12-22**\n\n**Feedback**\n- Great <app> & more');
  });
});

describe('writeUsage', () => {
  it('writes one event per line with detail as an object, and a report for each finished day, gaps included', async () => {
    await writeUsage(dir, ROWS, NOW);
    const lines = read('events.jsonl').trim().split('\n').map(JSON.parse);
    expect(lines.map((l) => l.id)).toEqual([1, 2, 3]);
    expect(lines[1].detail).toEqual({ text: 'Great <app> & more' });
    expect(lines[0].detail).toBeNull();
    expect(fs.readdirSync(path.join(dir, 'reports')).sort()).toEqual(['2026-12-20.md', '2026-12-21.md', '2026-12-22.md']);
    expect(read('reports/2026-12-20.md')).toContain('**Feedback:** 1 message'); // the count, not the text
    expect(read('reports/2026-12-20.md')).not.toContain('Great');
    expect(read('reports/2026-12-21.md')).toContain('No events were recorded');
    expect(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('makes no report for today, the unfinished day', async () => {
    await writeUsage(dir, [...ROWS, ev(4, '2026-12-23')], NOW);
    expect(fs.existsSync(path.join(dir, 'reports/2026-12-23.md'))).toBe(false);
  });

  it('takes the calendar day before, also when the clock changed', async () => {
    await writeUsage(dir, [ev(1, '2027-10-30')], Date.parse('2027-10-31T22:30:00Z')); // 23:30 on a day of 25 hours
    expect(fs.readdirSync(path.join(dir, 'reports'))).toEqual(['2027-10-30.md']);
    await writeUsage(dir, [ev(1, '2027-03-28')], Date.parse('2027-03-28T22:30:00Z')); // 00:30 after a day of 23 hours
    expect(fs.existsSync(path.join(dir, 'reports/2027-03-28.md'))).toBe(true);
  });

  it('rewrites events.jsonl, so a deleted event disappears, and never rewrites a report', async () => {
    await writeUsage(dir, ROWS, NOW);
    fs.writeFileSync(path.join(dir, 'reports/2026-12-20.md'), 'edited by hand');
    await writeUsage(dir, ROWS.filter((r) => r.id !== 2), NOW);
    expect(read('events.jsonl').trim().split('\n').map((l) => JSON.parse(l).id)).toEqual([1, 3]);
    expect(read('reports/2026-12-20.md')).toBe('edited by hand');
  });

  it('writes an empty events.jsonl and no reports for an empty log', async () => {
    await writeUsage(dir, [], NOW);
    expect(read('events.jsonl')).toBe('');
    expect(fs.existsSync(path.join(dir, 'reports'))).toBe(false);
  });

  it('keeps the old files byte-identical when the fetch fails or answers nonsense', async () => {
    await writeUsage(dir, ROWS, NOW);
    const before = snapshot();
    const bad = [async () => { throw new Error('fetch failed'); }, async () => 'garbage', async (a) => (a.join().includes('id > 0') ? page(ROWS) : 'garbage')];
    for (const run of bad) {
      await expect(runUsage(dir, run, { now: NOW, pageSize: 2 })).rejects.toThrow();
      expect(snapshot()).toEqual(before);
    }
  });
});
