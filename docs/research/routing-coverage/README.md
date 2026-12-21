# Routing coverage simulation (2026-12-18)

Why "No journey found" shows for trips that are possible, measured on the real planner (`plan()` on the bundled network, walk lengths estimated as straight line x DETOUR).

## Setup

- 265 trip pairs x 7 times (Fri 08:00, 13:00, 21:00, 23:45, Sat 02:00, Sat 10:00, Sun 10:00) = 1,855 plans per variant.
- Far end: a random Renfe, Metro, EMT or MetroBus stop, moved 0 to 5,000 m in a random direction; the other end is in central Valencia. Half city-to-far, half far-to-city. Plus edge cases (same spot, sea point, both ends far, Teruel area, two far points in one town).
- Variants: `cur` (access/egress reach 800 m), `w2500` and `w5000` (reach widened, straight line).
- Regression test (#249): `src/services/journeyPlanner/routingCoverage.real.test.js` keeps three gates from this study in `npm test` (60 trips, seed 42, Fri 13:00). This harness stays for the wider measurements (7 times, reach variants, JSON report), which the test does not replace.
- Run: copy `routingSim.test.js.txt` to `src/services/journeyPlanner/routingSim.test.js`, then `SIM_OUT=<file> [SIM_BUS_FIX=1] npx vitest run src/services/journeyPlanner/routingSim.test.js`. Delete the copy afterwards.

## Findings

1. **EMT buses are out of the planner since 2026-12-17.** `src/data/stop-timetables/calendar.json` ends at `feedEnd` 20261216 and, unlike MetroBus and Renfe, has no `weekdays` fallback, so `servicesOnDay` returns no bus service. 0 of 1,855 plans used an EMT bus. With a weekday fallback patched in (`SIM_BUS_FIX=1`), 1,163 ride legs are EMT buses and every in-city "No journey found" with a stop nearby disappears.
2. **The 800 m reach is the main cause of "No journey found" at the edges.** With buses restored, 570 of 1,855 plans are `noJourney`. Widening to 2,500 m leaves 135; 5,000 m leaves 63.

   | Far end moved (m) | trips with a ride: 800 / 2,500 / 5,000 m reach | noJourney: 800 / 2,500 / 5,000 |
   |---|---|---|
   | 0 | 0.94 / 0.94 / 0.94 | 2 / 2 / 2 |
   | 900 | 0.88 / 1.00 / 1.00 | 4 / 0 / 0 |
   | 1,200 | 0.70 / 1.00 / 1.00 | 10 / 0 / 0 |
   | 1,600 (a Renfe village, 20 min walk) | 0.16 / 0.88 / 0.88 | 27 / 4 / 4 |
   | 3,000 | 0.81 / 0.97 / 1.00 | 6 / 1 / 0 |
   | 5,000 | 0.38 / 0.72 / 1.00 | 20 / 9 / 0 |

3. **Widen only as a fallback.** Always widening changes 292 of 1,271 plans that already work (257 faster through a long walk, 35 slower). As a fallback it only touches failed plans: it rescues 435, 3 of them slower than walking (the score already ranks walking first there). Rescued plans walk 2.1 km at the far end (median), 2.9 km at p90.
4. **Cost (desktop, Node):** a plan takes p50 18 ms, p95 59 ms at 800 m; 66 / 221 ms at 2,500 m; 125 / 593 ms at 5,000 m. A phone is slower, so the wider passes should run only when the narrower one found nothing.
5. **What stays unreachable:** regional-only stations (Benigànim, Montaberner, Sarrión, Barracas, Teruel area; ADR-0022 keeps regional-only trips out), points over 5 km from any stop, the sea. 80 `noJourney` plans had a 45 to 120 min walk that is hidden today because the walk fallback stops at 45 min.
6. Night: `noServiceNow` rises from ~3 (daytime) to ~70 (Sat 02:00) as expected; widening does not change it.
