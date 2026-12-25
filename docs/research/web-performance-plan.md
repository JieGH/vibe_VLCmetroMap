# Website performance: implementation plan

Based on the measurements and decisions in [web-performance.md](web-performance.md). Agreed with the owner on 2026-12-25 in two rounds of questions. Published as roadmap #369 with tickets #355 to #368 and #370; where they differ, the issues count. No app code has changed.

## Targets

| Measure | Today | Target |
|---|---|---|
| Map Usable, first visit, slow 4G | 8.0 s | 6 s, then 5 s if code is cut |
| Map Complete, first visit, slow 4G | 15.2 s | 10.5 s |
| Dragging, slow phone (frames over 34 ms in a 2 s drag) | 27 | at most 18 (proposed, not confirmed) |
| Tap to Arrivals, mid-range phone | operator time + 0.19 s | operator time + 0.2 s at most |
| Nord board, Adif silent | 4.3 s | 1.5 s |
| First route, slow 4G | 4.1 s | 1.5 s when the data had time to load |

**Corrected on 2026-12-25 after an independent audit.** The issues hold the full, corrected text; the short descriptions below are only an overview.

## Rules for every ticket

- Run the bench before and after with the same settings, and put both tables in the ticket. A change without a measurable gain is reverted, as in #79.
- No visible change, except where a ticket names one.
- No new requests to operators (ADR-0011).
- `npm test -- --run && npm run lint` pass. The owner approves each push.

## Release 1: loading

**1. Bench and size guard.** Move `docs/research/web-performance/bench.mjs` to `scripts/`, add `npm run bench`, and remove the `browser` and `render` modes of `measure_latency.cjs`, which wait for a Vehicle that no longer appears on a plain load. A check after the build fails when the code of a first visit (entry, its preloads, map code, map worker) grows more than 3 % over its size today.

**1b. Speed gate (#370).** Before every push of app code to `main`, the new version runs against the live one on the same Mac (catches a sudden loss) and against fixed limits in a committed file (catches slow drift). Only the owner can accept a loss.

**2. Basemap parts of 64 KiB with a versioned name.** `split_basemap.cjs` writes parts whose names carry a hash of the archive; the manifest keeps its fixed name and says which version to read (`chunkedSource.js`, `basemapProbe.js`). The old 512 KiB parts stay in the deploy for one release, so pages opened before it keep working.
*Check:* a page opened on the old build still loads new map areas after the deploy.

**3. Loading order and caching.** After 2. In `index.html`, drop the two early basemap requests and add an early request for the map code (its name is hashed, so the build must insert it). Versioned basemap parts are cached for a year, in both `public/_headers` and `netlify.toml`. The map worker gets its version in its path before it is cached that long: an old worker with new map code breaks the map. The font is cached for a week.
*Check:* Map Usable ≤ 6 s and Map Complete ≤ 10.5 s on slow 4G; not slower on good 4G beyond 0.1 s.

**4. Renfe boards wait 1 s for Adif.** `useAdifRows.js` has one 4 s limit that does two jobs. Split it: after 1 s Nord shows its scheduled Cercanías rows; only after 4 s does it say that long-distance trains are unavailable. Sorolla has no Cercanías rows, so it keeps its dots until then.
*Trade-off:* on a weak connection Adif often needs more than 1 s, so the list there can change once after it appears.
*Docs:* change decision 10 of ADR-0024.

**5. One basemap in the apps.** After 2. The apps already read the parts whenever the manifest exists, so the whole archive is unused weight (about 20 MB). Remove it from `dist/` after the build.
*Check:* the map works in flight mode on iOS and Android.

## Release 2: slow phones

**6. Keep bus stops instead of rebuilding them.** `syncBus` in `MapView.jsx` removes and recreates every stop on each `moveend`. Compare by stop, network, selection and language, and touch only what changed.
*Check:* late frames and busy time on the slow phone; taps, selection and language switch still work.

**7. Make the stops cheaper to draw.** Find out which part costs most while a Vehicle moves (shadows, transitions, number of elements, Metro or bus) by switching each off in the bench. Then change only that, without a visible difference.

**8. Prototype: bus stops drawn by the map.** Only if 6 and 7 miss the drag target. Side by side with today's look; the owner decides.

**9. Route data ahead of time.** When a Station sheet is open and its arrivals are shown, load the planner data in the background, not when the browser reports data saver. The planner must still work if this failed.
*Check:* no new long pause on the slow phone while the sheet is open.

**10. Page elements that pile up.** Each opened Station leaves about 58 elements and 29 listeners. Find the cause with a memory snapshot, fix it, and keep a test. Do this after 6, which may already remove part of it.

**11. Phone check by the owner, about 10 minutes,** before release: iPhone Safari, the iOS app and, if there is one, an Android phone. Steps are written with the release.

## Release 3: real visitors

**12. Privacy text.** Wording in Spanish, English and Valencian, in the app and in `docs/capacitor/privacy-policy.md` and `data-safety.md`. The owner approves it before 13 is built.

**13. Map Usable in the Usage Log.** One event per visit: the time, rounded to half a second, and first or repeat visit, worked out from whether the code came from the browser's cache, so nothing is stored on the device. Not sent when the page was in the background while loading. The daily report shows the median and the 75th percentile. Extend ADR-0029.

## Later, only if needed

**14. Less code at the start,** if slow 4G stays above 5 s: one language instead of all, then boards and planner on demand.

## Left out

- Drawing Vehicles less often: the owner keeps full smoothness.
- Offline support for the website: not asked for, and it makes updates riskier (#132).
- Network type in the Usage Log: Safari does not report it.
