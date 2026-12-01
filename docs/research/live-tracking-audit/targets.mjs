// Which Journeys get live rows: targetsOf of useLiveJourney.js, taken from the source text (it is not exported), on a plan of 6.
import fs from 'node:fs'; import path from 'node:path'; import { ROOT } from './app.mjs';
const src = fs.readFileSync(path.join(ROOT, 'src/components/journey/useLiveJourney.js'), 'utf8');
const body = src.match(/const targetsOf = [\s\S]*?\n};/)[0];
const targetsOf = new Function('arrivalsKey', 'firstRide', 'LIST_LIVE_COUNT', `${body}; return targetsOf;`)((l) => `${l.mode}:${l.from.id}`, (j) => j.legs.find((l) => l.type === 'ride'), 3);
const ride = (id) => ({ type: 'ride', mode: 'bus', from: { id } });
const plan = { status: 'ok', journeys: [...'ABCDE'].map((x) => ({ id: x, legs: [ride(x), ride(`${x}2`)] })) };
for (const open of [null, 'A', 'D', 'E']) { const t = targetsOf(plan, open).map((l) => l.from.id); console.log('opened', open, 'asks SAE at', t.join(), open ? `own first stop asked: ${t.includes(open)}` : ''); }
