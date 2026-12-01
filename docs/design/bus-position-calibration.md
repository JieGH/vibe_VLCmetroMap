# Bus marker: place a bus without GPS at the speed buses really drive

Status: DRAFT issue text, not posted. Labels: `enhancement`, `needs-triage`. Related: #192. Evidence: `docs/research/bus-calibration/`.

## Problem

Without GPS the bus marker turns the countdown into metres with the timetable's pace. In the recorded evening, buses over 2 min away took 1.3 to 1.4 times the timetable's time for the same metres. The marker is drawn about 380 m too far back at the median. The countdown is off by 25 to 63 s at the median; correcting it barely helps (422 to 380 m).

## Change

Sources `arrival` and `last`, inside 0 to the boarding stop:

```
metres to the stop = seconds left * max(3.3 m/s, 0.75 * the line's average timetable speed)
```

3.3 m/s holds for city lines. The 0.75 is for fast suburban lines: 23 (recorded) and 25 (8 m/s in the timetable, no GPS). Unchanged: the countdown, the GPS search and movement, the `timetable` source, the first-stop gate, colours, layout, requests. The error widths (`ARRIVAL_ERR_M`) become 186, 249, 366, 504 m, so the stretch is narrower.

The marker also waits for the first GPS answer (at most 4.5 s) before its first draw. Without it, the estimate drawn at opening blocked the GPS in up to 5% of GPS draws (found by `useBusMarker.test.js`).

## Evidence

The real `estimateBus`, no GPS given. Truth: the GPS of the same bus, identified by when its track passed the stop.

| | Evening, 241 buses (fitted here) | | 2026-11-30 15:33, up to 27 buses (not fitted) | | 2026-12-01 10:14, up to 26 buses (not fitted) | |
|---|---|---|---|---|---|---|
| | before | after | before | after | before | after |
| Median error | 393 m | 172 m | 261 m | 128 m | 246 m | 187 m |
| 80% within | 839 m | 350 m | 489 m | 247 m | 459 m | 278 m |
| Within 300 m, 5 min or less out (bar of #192: 80%) | 69% | 89% | 63% | 83% | 64% | 87% |
| Bias (minus = too far back) | -382 m | -98 m | -219 m | +8 m | -152 m | -8 m |
| Over 300 m ahead of the bus | 2% | 5% | 10% | 10% | 3% | 8% |

Selection, on the evening only: the lowest median among forms that keep every line better than 500 m and put at most 5% of dots over 300 m ahead. The held-out recordings were seen while choosing the FORM (the line average alone was dropped because it failed there), so they are a check, not a blind test. They have no line 23 and nothing beyond 10 min.

## Rejected

| Form | Why |
|---|---|
| Correct the countdown, keep the timetable | 380 m median |
| 10% timetable + 90% of 3.3 m/s (first proposal) | line 23 at 599 m, and would ruin line 25; 7% ahead |
| 0.82 * line average | 70% and 79% within 300 m on the held-out data, 18% ahead in the morning |
| Street speed borrowed from other lines' GPS | about the same (172 m), 44% of the street covered, much more code |

## Known costs and limits

- A dot over 300 m ahead cannot go back. The share grows (2 to 5%, 3 to 8%).
- A dot ahead blocks a GPS fix over 250 m behind it. Replay with GPS, evening: GPS used 2% less (5% less with GPS off half the time), 80% error 567 to 250 m, over 300 m ahead 0.6 to 1.7%, jumps over 300 m 200 to 144.
- The first live row moves a `timetable` dot forward by some hundred metres.
- No night, weekend or midday data. Buses may be faster there.
- Lines that never have GPS are assumed to drive like the ones that do.
- 37 of 285 evening passes had no clear match and are left out.
- Still weak: lines 23 and 95 (over 400 m).

## TDD

Seam: `estimateBus`. Unit tests in `busPosition.test.js`; acceptance in `busPosition.calibration.test.js`, on `replay-held-out.json` (bars: 80% within 300 m at 5 min or less, median 200 m, bias 75 m, 12% ahead) and `replay-evening.json` (regression only).

## Before release

- [ ] Owner: post this issue.
- [ ] A recording at midday or at night, and a weekend.
- [ ] A ride on a line without GPS (6 or 8).
