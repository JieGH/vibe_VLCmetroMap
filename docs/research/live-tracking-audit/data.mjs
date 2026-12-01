// The recorded answers: this audit's (records.json) and the older captures, one shape.
import { json } from './app.mjs';
export const tag = (b, t) => (b.match(new RegExp(`<${t}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${t}>`)) || [])[1]?.trim() ?? '';
export const saeToday = () => json('docs/research/live-tracking-audit/records.json').sae; // {t, s, rows: [[line, dest, min, clock, error]]}
export const gpsToday = () => json('docs/research/live-tracking-audit/records.json').gps; // {t, date, f: [[line, trayecto, fechaMs, lng, lat]]}
export const oldCapture = () => json('docs/research/bus-position/capture-2026-11-30.json');
