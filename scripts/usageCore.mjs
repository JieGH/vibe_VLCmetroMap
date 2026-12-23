// The tested part of `npm run usage` (#324, ADR-0029): fetches the Usage Log from D1 through wrangler, then writes usage/events.jsonl and
// one usage/reports/YYYY-MM-DD.md for each finished day that has none, with the same report code as the Telegram message.
import fs from 'node:fs';
import path from 'node:path';
import { memoryD1 } from '../server/usage/memoryD1.js';
import { addDays, readDay, reportText } from '../server/usage/dailyReport.js';
import { madridDay } from '../src/utils/operatorNotices.js';

/** The rows of wrangler's `--json` answer. Wrangler prints banners and npm notices around it, so look for the line where the JSON starts. */
export function parseRows(stdout) {
  const text = String(stdout);
  const end = text.lastIndexOf(']') + 1;
  for (const m of text.matchAll(/^\[/gm)) {
    let answer;
    try { answer = JSON.parse(text.slice(m.index, end)); } catch { continue; }
    // A failed query can also carry an empty `results`, which must not pass for an empty log.
    if (Array.isArray(answer?.[0]?.results) && answer[0].success !== false) return answer[0].results;
    throw new Error(answer?.[0]?.error?.text ?? 'wrangler answered without rows');
  }
  throw new Error(`wrangler did not answer with JSON: ${text.trim().slice(0, 200)}`);
}

/** All rows, `pageSize` at a time, by id so a page never skips or repeats a row. `run(args)` returns wrangler's stdout. */
export async function fetchEvents(run, { local = false, pageSize = 1000 } = {}) {
  const rows = [];
  for (let last = 0; ;) {
    const sql = `SELECT * FROM events WHERE id > ${last} ORDER BY id LIMIT ${pageSize}`;
    const page = parseRows(await run(['wrangler', 'd1', 'execute', 'xarxa-usage', local ? '--local' : '--remote', '--json', '--command', sql]));
    rows.push(...page);
    if (page.length < pageSize) return rows;
    last = page.at(-1).id;
  }
}

/** One or two plain lines for the owner, from whatever wrangler or the network said. */
export function explain(err, { local = false } = {}) {
  if (err?.writing) return `Could not write the files: ${err.message}. Some of them may already be new; run it again.`;
  const said = `${err?.stderr ?? ''}\n${err?.stdout ?? ''}\n${err?.message ?? err}`;
  if (/no such table/i.test(said)) return `The database has no events table yet. Apply the migrations first: npx wrangler d1 migrations apply xarxa-usage ${local ? '--local' : '--remote'}`;
  if (/not authenticated|not logged in|wrangler login|authentication|API token/i.test(said)) return 'Wrangler is not logged in to Cloudflare. Run: npx wrangler login';
  if (/ENOTFOUND|ECONNRE|ETIMEDOUT|fetch failed|network/i.test(said)) return 'Could not reach Cloudflare. Check the network connection and run it again.';
  if (err?.killed) return 'Wrangler did not answer in time. Run it again.';
  // execFile's own message only repeats the command; the reason is in what wrangler printed.
  const printed = `${err?.stderr ?? ''}\n${err?.stdout ?? ''}`.split('\n').map((l) => l.trim()).filter((l) => /[a-z]{3}/i.test(l) && !l.startsWith('npm '));
  const reason = printed.find((l) => /^"text"/.test(l)) ?? printed.find((l) => /\berror\b/i.test(l)) ?? printed[0] ?? String(err?.message ?? err).split('\n')[0];
  return `Could not read the Usage Log: ${reason.slice(0, 300)}`;
}

/** The report as Markdown: Telegram HTML has only <b>, "• " lines and escaped &, < and >. */
export const readableReport = (html) => html
  .replace(/<b>(.*?)<\/b>/g, '**$1**').replace(/^• /gm, '- ')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const daysFrom = (first, last) => {
  const days = [];
  for (let day = first; day <= last; day = addDays(day, 1)) days.push(day);
  return days;
};

const writeAtomic = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
};

/** Writes events.jsonl and the missing reports of the finished days (the first day of the log up to yesterday in Madrid). Never rewrites a report. */
export async function writeUsage(dir, rows, now = Date.now()) {
  const jsonl = rows.map((r) => JSON.stringify({ ...r, detail: r.detail == null ? null : JSON.parse(r.detail) }) + '\n').join('');
  const reports = [];
  if (rows.length) {
    const db = memoryD1(rows);
    const yesterday = addDays(madridDay(now), -1);
    for (const day of daysFrom(rows.reduce((a, r) => (r.day < a ? r.day : a), rows[0].day), yesterday)) {
      const file = path.join(dir, 'reports', `${day}.md`);
      if (!fs.existsSync(file)) reports.push([file, `${readableReport(reportText(await readDay(db, day)))}\n`]);
    }
  }
  // Everything is built before the first write, so a failure above leaves the old files as they were.
  try {
    writeAtomic(path.join(dir, 'events.jsonl'), jsonl);
    for (const [file, text] of reports) writeAtomic(file, text);
  } catch (err) {
    throw Object.assign(err, { writing: true });
  }
}

export async function runUsage(dir, run, { local = false, now = Date.now(), pageSize } = {}) {
  await writeUsage(dir, await fetchEvents(run, { local, pageSize }), now);
}
