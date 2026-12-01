# Case study: placing a bus without GPS, calibrated on the buses that have it

2026-12-01. Result, formula and tables: `docs/design/bus-position-calibration.md`.

## Question

Buses with GPS have a known place and a live countdown. Use them to measure, and then improve, the place drawn for a bus that has only the countdown.

## Data

`capture-2026-12-01-evening.json`: 17:07 to 19:07, 2,400 arrival answers (1 per 3 s, 30 stops), 231 GPS requests (1 per 30 s), no errors, no refusals. Recorder and parser: `../live-tracking-audit/crawl.py`, `pack.py`; stops: `pick_stops.py`. Held out: `../bus-position/capture-2026-11-30.json`, `../live-tracking-audit/records.json`.

## Method

1. `extract.mjs` links GPS fixes into tracks and finds when a track passed the stop. The arrival row that ran out at that time is the same bus; its earlier rows are followed back. Unclear matches are dropped.
2. `model.mjs` scores each model at every GPS fix (row at most 90 s old), leave-one-line-out, plus 400 resamples by bus and by line, and fit on one half of the time, test on the other.
3. `replay.mjs` runs the estimator as the app does (memory, hold, gate), with each candidate patched in memory. It patches the code of before the change (`git show e65e5be:src/services/journeyPlanner/busPosition.js`), and stops if the line is not there.
4. `lines.mjs` lists the timetable speed of every line.

```
cd docs/research/bus-calibration && export TZ=Europe/Madrid
OUT=samples.json node extract.mjs capture-2026-12-01-evening.json && node model.mjs samples.json
```

`replay-evening.json` and `replay-held-out.json` are the packed samples the app test reads.

## Findings

- The map is wrong, not the countdown: with a perfect countdown the timetable map is still 372 m off at the median.
- Real seconds over timetable seconds for the same metres: 0.95 in the last minute, 1.15 at 1 to 2 min, 1.30 at 2 to 5, 1.39 at 5 to 10, 1.41 at 10 to 15.
- First proposal, leave-one-line-out: 422 to 165 m median. By bus 95% range 151 to 182 m, by line 144 to 201 m (today 309 to 537). Better for 200 of 241 buses.
- One speed for all lines fails on suburban line 23 (20 to 29 km/h on most tracks).
- Slow lines (10, 14, 99) are weak through the countdown's own errors as well: late rows of 100 s and more at a stop occur.
- The 8 min of 2026-11-30 alone pointed to a late countdown. That did not hold; the window is shorter than the countdown of a far bus.

## Limits

GPS place and time have their own error, not measured. Polls are 90 s apart here, 20 s in the app. One evening peak for the fit.
