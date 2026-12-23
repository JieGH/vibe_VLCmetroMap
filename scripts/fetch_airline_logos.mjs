// Downloads the airline logos the Flight Board shows into public/airlines/{code}.png, so the phone never contacts a third party.
// Source: Google Flights' public image server. Run `npm run fetch:airline-logos` when a new airline appears; extra codes can be given as arguments.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'airlines');
const RECORDING = path.join(ROOT, 'recordings', 'flights', 'aena.jsonl');
const API = 'https://xarxa.net/api/flights';
const MAX_BYTES = 50 * 1024;
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const CODE = /^[A-Z0-9]{2}$/;

/** The two-character airline codes of a /api/flights answer: the first two characters of every flight number, codeshares included. */
export const codesFromBoards = (boards) => {
  const codes = new Set();
  for (const kind of ['departures', 'arrivals']) {
    for (const f of boards?.[kind]?.flights ?? []) for (const no of [f.no, ...(f.also ?? [])]) codes.add(String(no).slice(0, 2));
  }
  return codes;
};

/** Codes from the lines of the recorder's aena.jsonl. A line that does not parse (the last one may be cut while it is written) is skipped. */
export const codesFromRecording = (text) => {
  const codes = new Set();
  for (const line of text.split('\n')) {
    let row;
    try { row = JSON.parse(line).row; } catch { continue; }
    if (!row) continue;
    for (const c of [row.iataCompania, ...String(row.codigosCompania ?? '').split(',')]) if (c?.length === 2) codes.add(c.toUpperCase());
  }
  return codes;
};

/** True for a real logo: the PNG signature and a small file. */
export const isLogo = (bytes) => bytes.length > PNG.length && bytes.length < MAX_BYTES && PNG.every((b, i) => bytes[i] === b);

const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

async function main() {
  const codes = new Set(process.argv.slice(2).map((c) => c.toUpperCase()));
  const boards = await (await fetch(API)).json();
  codesFromBoards(boards).forEach((c) => codes.add(c));
  if (existsSync(RECORDING)) codesFromRecording(readFileSync(RECORDING, 'utf8')).forEach((c) => codes.add(c)); // read only: a recorder appends to it
  mkdirSync(OUT, { recursive: true });
  const fetched = [];
  const present = [];
  const missing = [];
  for (const code of [...codes].filter((c) => CODE.test(c)).sort()) {
    if (existsSync(path.join(OUT, `${code}.png`))) { present.push(code); continue; }
    // No logo is a 404; a redirect is never followed, it could be a placeholder.
    const res = await fetch(`https://www.gstatic.com/flights/airline_logos/70px/${code}.png`, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; logo-fetch)' } });
    const bytes = res.status === 200 ? new Uint8Array(await res.arrayBuffer()) : null;
    if (bytes && isLogo(bytes)) { writeFileSync(path.join(OUT, `${code}.png`), bytes); fetched.push(code); } else missing.push(code);
    await pause(300);
  }
  console.log(`fetched (${fetched.length}): ${fetched.join(' ')}\nalready present (${present.length}): ${present.join(' ')}\nmissing (${missing.length}): ${missing.join(' ')}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
