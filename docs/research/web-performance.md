# Website performance: what to measure, what we measured, and what each gain costs

Question: which performance numbers matter for a live transit map, how does xarxa.net score under different networks, devices and tasks, and which settings improve it at what cost?

Measured on 2026-12-25 against the v1.29.0 build (`a77be4c`). No app code was changed. This document holds evidence and options; the decisions and the implementation plan follow once the owner has chosen. Vocabulary follows `CONTEXT.md`. Arithmetic done here is marked **[derived]**.

## Summary

1. **A first visit on a slow network is the largest problem.** On slow 4G the map is usable after 8.0 s and complete after 15.2 s. The app sends 2.8 MB, and download time explains almost all of the wait.
2. **Repeat visits are already fast:** usable in 0.7 to 1.3 s on every network, and up to 1.8 s on a slow phone.
3. **Dragging the map is jerky on a slow phone** (about 20 frames per second) and smooth on a mid-range one. The roughly 325 stations and stops drawn as page elements cause about half of the processor load there.
4. **Three tasks have an avoidable wait:** the first route plan on slow 4G (4.1 s), the Renfe Nord board when Adif is silent (4.3 s), and the tap response on a slow phone (0.4 s).
5. **The best delivery setting found** is 64 KiB basemap parts, no early basemap request and an early request for the map code: usable in 5.6 s instead of 8.0 s, complete in 10.2 s instead of 15.2 s. It needs no change to what the user sees.
6. **The existing speed tool measures something that no longer happens.** `scripts/measure_latency.cjs browser` waits for the first live Vehicle, but since `1f9120a` the map draws Vehicles only once a Station, Line or pin is selected.

## 1. Which numbers matter

### The standard ones

Google's Core Web Vitals count as good at the 75th percentile of page loads, with mobile and desktop judged separately ([web.dev/vitals](https://web.dev/articles/vitals)):

| Metric | Good | What it covers | What it misses here |
|---|---|---|---|
| LCP, largest contentful paint | ≤ 2.5 s | largest text or image | The map. The documented element types do not include `<canvas>` ([web.dev/lcp](https://web.dev/articles/lcp)), and in our runs LCP came at 4.2 s while the map was usable at 8.0 s. |
| INP, interaction to next paint | ≤ 200 ms | clicks, taps, keys | Panning and zooming: INP does not observe scrolling or zooming ([web.dev/inp](https://web.dev/articles/inp)). |
| CLS, layout shift | ≤ 0.1 | things that jump | Not measured in this study. |

A good score on these three can therefore hide a slow map. web.dev recommends custom metrics for such cases, preferably with the User Timing API ([custom metrics](https://web.dev/articles/custom-metrics)). Long Animation Frames (over 50 ms) would show jerky frames in the field, but Safari and Firefox do not support them ([Chrome docs](https://developer.chrome.com/docs/web-platform/long-animation-frames)), so iPhones would report nothing.

### Proposed set for Xarxa

| Group | Metric | Definition | Proposed target (not agreed yet) |
|---|---|---|---|
| Start | **Map Usable** | splash gone and Station markers on screen | ≤ 2.5 s good 4G, ≤ 6 s slow 4G |
| Start | Map Complete | last basemap drawing | ≤ 10.5 s slow 4G |
| Start | First-visit download | bytes until complete | ≤ 1.8 MB |
| Task | **Tap to Arrivals** | tap on a Station to the first live row | ≤ 200 ms + operator time |
| Task | Tap to route | "Nav" to the first Journey | ≤ 1.5 s good 4G |
| Response | INP | as defined by Google | ≤ 200 ms, also on a slow phone |
| Motion | **Pan frame time, p95** | time between frames in a scripted drag | ≤ 34 ms on a slow phone |
| Cost | Main thread busy | share of time, Station open | ≤ 15 % on a slow phone |
| Cost | Growth per Station opened | page elements left after cleanup | 0 |

The three in bold are the ones to watch if only three are kept.

## 2. Method

`scripts/bench.mjs` serves the real `dist/` over HTTP/2 with the cache headers read from `dist/_headers` and gzip (the live site sends zstd, with similar totals) and drives Chromium. The study changed one setting per variant, interleaved so drift affected them alike; since #355 the bench measures only what ships, so a setting is tested by changing the build. Tables show medians; the result files in `docs/research/web-performance/` hold every row, and the `.runs.jsonl` files every single run of the later sets.

| Condition | Round trip | Download | CPU |
|---|---|---|---|
| Wi-Fi | 20 ms | 50 Mbit/s | full speed |
| Good 4G | 60 ms | 12 Mbit/s | 4× slower ("mid-range phone") |
| Slow 4G | 150 ms | 1.6 Mbit/s | 4× slower ([Lighthouse mobile preset](https://github.com/GoogleChrome/lighthouse/blob/main/docs/throttling.md)) |
| Weak signal | 400 ms | 0.4 Mbit/s | 4× slower |
| Slow phone | as stated | as stated | 12× slower |

Operator answers were read once from the live site and replayed, so the runs put no load on FGV, and telemetry was not forwarded, so they left no Usage Log rows. Replayed answers took 150 ms in the first load runs (`load-slow4g`, `load-good4g-wifi`, `load-weak`) and 400 ms later. 400 ms is the real median: 60 requests through xarxa.net took 404 ms at p50, 516 ms at p90 and 1,861 ms at most, with no failures.

## 3. Results

### 3.1 First and repeat visits, today's site

| Condition | Usable, first visit | Complete, first visit | Usable, repeat | Complete, repeat |
|---|---|---|---|---|
| Wi-Fi | 0.8 s | 1.0 s | 0.7 s | 0.7 s |
| Good 4G | 1.6 s | 2.7 s | 0.9 s | 1.1 s |
| Slow 4G | **8.0 s** | **15.2 s** | 1.0 s | 1.4 s |
| Weak signal (2 runs) | **31.1 s** | **58.9 s** | 1.3 s | 2.6 s |
| Good 4G, slow phone | 2.3 s | 3.8 s | 1.7 s | 2.5 s |
| Slow 4G, slow phone | 8.5 s | 16.1 s | 1.8 s | 2.7 s |
| Desktop, Wi-Fi | 0.8 s | 1.0 s | 0.7 s | 0.7 s |

What the 2.8 MB is, compressed: basemap 1.57 MB (three parts of 512 KiB) **[derived]**, map code 346 kB, map worker 148 kB, app code 158 kB, React 128 kB, translations and timetable file list 52 kB, EMT stops 37 kB, and the rest fonts, styles and small data. All languages are sent to everyone.

### 3.2 Delivery settings, first visit on slow 4G

| Setting | Usable | Complete | Downloaded |
|---|---|---|---|
| Today | 8.0 s | 15.2 s | 2.82 MB |
| Long browser caching for basemap, worker, fonts | 8.0 s | 15.2 s | 2.82 MB |
| Early request for the map code | 7.1 s | 15.2 s | 2.82 MB |
| No early request for the basemap | 5.8 s | 15.6 s | 2.82 MB |
| Basemap parts of 256 KiB | 6.7 s | 12.6 s | 2.30 MB |
| Basemap parts of 128 KiB | 6.3 s | 10.9 s | 1.90 MB |
| Basemap parts of 64 KiB | 6.0 s | 10.2 s | 1.77 MB |
| 64 KiB, no early basemap | 5.8 s | 10.4 s | 1.77 MB |
| **64 KiB, no early basemap, early map code** | **5.6 s** | **10.2 s** | 1.77 MB |

- The gains shrink from 128 to 64 KiB, so 32 KiB was not tried.
- On a weak signal, 64 KiB parts alone cut usable from 31.1 to 22.4 s and complete from 58.9 to 38.3 s.
- On good 4G and Wi-Fi the usable time changes by 0.2 s or less.
- The whole planned setup (64 KiB parts, late basemap, early map code, long caching) was then measured on its own, 5 runs each (`load-planned.json`). First visit: usable 5.57 s and complete 10.16 s on slow 4G, 1.38 s and 2.15 s on good 4G (today 1.56 s and 2.68 s). Repeat visit: complete 0.3 s earlier on slow 4G, but **usable 0.07 s later on slow 4G and 0.12 s later on good 4G**. The Stations appear at the same moment; the splash goes later.
- Long caching helps only repeat visits: complete in 1.1 s instead of 1.4 s on slow 4G, and 1.4 s instead of 2.6 s on a weak signal (measured together with small parts). Today every visit asks the server again about each basemap part, the worker and the fonts, because they fall under Cloudflare's default `max-age=0, must-revalidate` ([Cloudflare](https://developers.cloudflare.com/workers/static-assets/headers/)).
- What remains after these settings is mostly code. About 1.25 MB is not basemap **[derived]**. At 1.6 Mbit/s each 100 kB costs 0.5 s **[derived]**, so going much below 5.5 s means sending less code at the start.

### 3.3 The main tasks

Time from the tap (or first key) to the answer:

| Task | Good 4G (5 runs) | Slow 4G (3) | Good 4G, slow phone (3) |
|---|---|---|---|
| Station: sheet opens | 0.19 s | 0.19 s | **0.39 s** |
| Station: live arrivals | 0.59 s | 0.59 s | 1.02 s |
| Search "colon" (0.48 s of it is typing) | 0.54 s | 0.55 s | 0.92 s |
| Flight Board | 0.85 s | 1.21 s | 1.04 s |
| First route plan | 1.05 s | **4.10 s** | 1.96 s |
| Renfe Nord, Adif silent | **4.34 s** | **4.32 s** | **4.40 s** |

- **Station:** nearly all of the wait on a mid-range phone is the operator. With a 1.9 s answer, arrivals take 1.98 s. The slowest interaction on a slow phone is 360 ms, above Google's 200 ms.
- **Route:** the first plan downloads all planner data, 453 kB in 171 files. On slow 4G a basemap part and a map font were still loading beside it, which makes the 4.1 s longer. A slow operator does not delay it.
- **Renfe Nord:** the board waits `ADIF_WAIT_MS` (4 s) for Adif before it shows the Cercanías rows. The bench cannot reach Adif, so this is the silent-operator case, not the usual one. The wait was a decision (ADR-0024, #340), not an oversight.

### 3.4 Motion and processor use

| | Mid-range phone | Slow phone |
|---|---|---|
| Dragging, p50 / p95 between frames | 16.7 / 16.8 ms | **50 / 83 ms** |
| Zooming, p50 / p95 | 16.7 / 16.8 ms | 16.7 / 50 ms |
| Main thread busy, nothing selected | 1 % | 2 % |
| Main thread busy, Station open, 7 Vehicles moving | 12 % | 32 % |

Settings tried on the slow phone:

| Setting | Busy, Station open | Drag p50 / p95 |
|---|---|---|
| Today | 32 % | 50 / 83 ms |
| Vehicles drawn 30 times a second | 20 % | 50 / 67 ms |
| Vehicles drawn 10 times a second | 13 % | 33 / 117 ms |
| No pulse animation | 26 % | 50 / 117 ms |
| No background blur | 32 % | 50 / 67 ms |
| Map drawn at 2× or 1.5× instead of 3× | 31 to 32 % | 50 / 83 ms |

Stations and stops hidden, on the slow phone (`render-markers-cpu12.json`, 3 runs each):

| Hidden | Busy, Station open | Drag p50 / p95 | Frames over 34 ms in a 2 s drag |
|---|---|---|---|
| Nothing | 31 % | 50 / 117 ms | 27 |
| Bus stops | 22 % | 33 / 83 ms | 20 |
| Metro Stations | 23 % | 33 / 67 ms | 20 |
| Both | **14 %** | 33 / 83 ms | **10** |
| Nothing, no Station open | 2 % | 33 / 100 ms | 24 |
| Both, no Station open | 1 % | 33 / 50 ms | 7 |

Stations and stops cause about half of the work while a Station is open, in about equal parts. This is an upper bound, because they must still be drawn somehow. Even with all of them hidden, dragging is not fully smooth.

*Correction:* a first version of this test hid the elements before the tap, so the tap missed the Station and opened an empty pin. It gave 8 % and is withdrawn. An independent audit found this.

The resolution rows say nothing about phones: this Mac's graphics chip is far stronger than a phone's. On a 120 Hz phone the Vehicle loop runs twice as often as here, so its cost there is probably higher.

### 3.5 Long use

Opening and closing 60 Stations in one session, measured after forced memory cleanup: memory grows from 18.1 MB (after 10) to 20.0 MB, page elements from 2,406 to 5,309 and event listeners from 1,841 to 3,293. That is about 58 elements, 29 listeners and 0.04 MB per Station **[derived]**, in a straight line. It is harmless in a short visit. The cause is not found yet.

## 4. What each gain costs

| Option | Gain | Cost or risk |
|---|---|---|
| A. 64 KiB basemap parts | −2.0 s usable, −5.0 s complete on slow 4G | About 300 files per deploy instead of 38 **[derived]**, and five more requests on a first visit. Static requests are free on Cloudflare ([limits](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)). |
| B. Later basemap, earlier map code | a further −0.4 s usable | On good 4G the late basemap alone made the full map 0.15 s later. |
| C. Long caching with a version in the file name | −0.3 s complete on repeat visits, −1.2 s on a weak signal | Repeat visits usable about 0.1 s later. Without a new name per basemap version, people keep an old map for up to a year. |
| D. Less code at the start (one language, planner and boards on demand) | about −0.5 s per 100 kB on slow 4G **[derived, not measured]** | More loading states and more parts that can fail to load. #79 tried deferring three components for processor time and gained nothing; download time was not its goal. |
| E. Vehicles drawn less often | busy 32 % → 20 % (30/s) or 13 % (10/s) on a slow phone | Less smooth trains. It undoes part of `ui-smoothness.md`, which removed a 30/s limit on purpose. |
| F. Stops drawn by the map instead of as page elements | bus stops only, at most: busy 31 % → 22 %, late frames 27 → 20 on a slow phone | The largest change here, and it touches the look of the stops. |
| G. Renfe rows before Adif answers | up to −4 s when Adif is silent | Rows can change when Adif arrives. Reopens a point of ADR-0024. |
| H. Planner data fetched ahead | up to −3 s on the first route on slow 4G | 453 kB for people who never plan a route. |
| I. Offline support (service worker) | opens without a network; not measured | Old versions can stay alive; it needs careful update handling (see #132). |
| J. Real-user timings in the Usage Log | shows what real phones experience | New data in the log, so the privacy text and ADR-0029 must change first. |

## 5. What this does not show

- **No real phone and no Safari.** Everything ran in Chromium on a Mac with a simulated network and processor. The slow-phone setting is a stand-in for a class of device, not a model. Graphics speed and battery use need a real phone.
- **No bus results.** EMT and Adif are called straight from the browser and were blocked, so bus arrivals, MetroBus and the usual Adif case are missing.
- **Few runs.** Most cells are 3 runs, weak signal 2. The load results varied little between runs (under 1 % on slow 4G), so the large differences are safe and those under about 0.1 s are not.
- **No field data.** We do not know how many visits come from slow networks or slow phones. The local Usage Log copy is empty and does not record it.
- The native iOS and Android apps load their files from the device, so sections 3.1 and 3.2 do not apply to them. Sections 3.3 to 3.5 probably do.

## 6. Decisions (owner, 2026-12-25)

Round 1:
1. First-time visitors on slow mobile networks come first, slow phones second.
2. The delivery settings (A, B, C) ship first. Code is cut (D) only if slow 4G still misses 5 s until the map is usable.
3. Bus stops may be drawn another way if they look the same; the owner approves a side-by-side prototype first. Metro Stations stay as they are.
4. Vehicles keep full smoothness. Drawing them less often is looked at again only if the bus stop work is not enough.
5. The Nord and Sorolla boards should show scheduled Cercanías rows before Adif answers. The timing is still open, because ADR-0024 decision 10 waits on purpose.
6. The Usage Log may record how long the map took to become usable, rounded, under the existing switch, once the privacy text says so.

Round 2:

7. Replaces 5: the boards wait 1 s for Adif instead of 4 s, then show the scheduled rows.
8. Bus stops in two steps: first stop rebuilding them and make them cheaper to draw; the prototype follows only below 30 frames per second on a slow phone.
9. The Usage Log records only the rounded time and first or repeat visit, not the network type, which Safari does not report.
10. Planner data loads when a Station is opened, unless data saver is on.
11. The apps keep one copy of the basemap.
12. The targets in [web-performance-plan.md](web-performance-plan.md), checked with the bench before each release, plus a size guard.
13. The owner checks on real phones before the bus stop change goes live.
14. One roadmap, three releases.

Found while checking these:
- Every map move removes and rebuilds all bus stop elements (`syncBus` in `MapView.jsx`, on `moveend`).
- The native apps hold the basemap twice, whole and in parts, about 20 MB each.
- A page that is open during a deploy with another part size cannot read the new parts, because `chunkedSource.js` checks the expected size. The parts therefore need a versioned name before their size changes.

## Reproduce

```
CI=true npm run build
npm run bench -- load    --reps 3 --nets slow4g
npm run bench -- tasks   --reps 5
npm run bench -- render  --reps 3 --cpu 12
npm run bench -- session --cycles 60
npm run bench -- record   # a fresh recording of the operators, when the old one no longer covers the app
```
