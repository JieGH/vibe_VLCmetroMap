# Route reveal prototype: checkpoint notes

Decided: variant A (Comet), reveal 300 ms, camera zoom 150 ms, shape wait max 600 ms after the zoom, 150 ms fades, DPR cap 2.

## Files
- routeReveal.js: createRouteReveal(map, {durationMs, onHandover, isDark}) with start, preview, crossfade, cancel, destroy. Only imports revealMath.js.
- revealMath.js: pure maths. revealFlow.js: sequencing (600 ms shape wait, late-leg cross-fade, play once per journey id, live update, close).
- route-reveal.html/.js: page. A uses the modules; 0, B, C, D unchanged. Stress button added.
- *.proto.js tests + vitest.proto.config.js. Run: `npx vitest run --config prototype/vitest.proto.config.js`. Named .proto.js so `npm test` ignores them (default include is *.test.js).
- Build: vite builds from index.html only, so prototype/ is not bundled (config inspected, not built).

## Status per check (final state of this session)
Legend: REAL = headless Chrome 390x844 @3x (swiftshader software GL, desktop CPU, NOT phone timing); SIM = jsdom with fakes.
| # | Check | Result | How |
|---|---|---|---|
| 1 | gesture completes reveal at once | PASS | REAL: mouse drag at 250 ms of a 1500 ms reveal ended it at ~400 ms, canvas gone by ~600; wheel ends it (after adding wheel/pointerdown listeners, found missing). SIM: movestart with/without originalEvent. Pinch / rotate / pitch with real fingers: UNTESTED. Gesture during zoom skips the animation: SIM only |
| 2 | other ease, resize, rotation, DPR, sheet | PASS (partly) | REAL: easeTo mid-reveal keeps it running, canvas 1688 -> 1088 px high when the container shrank, width = 2x CSS (DPR cap on a DPR 3 page). SIM: DPR change, rotation. Real rotation / DPR change: UNTESTED |
| 3 | switching, close, re-open, 20 rapid | PASS | SIM (module + flow). REAL (page, 20 `run()` calls 40 ms apart): max 1 canvas at any time, 0 at the end, 0 pending rAF, 0 extra map listeners, final layers/markers/flow id belong to the last option only (stale results did not land) |
| 4 | theme flip, WebGL loss | PASS | REAL: setStyle flip at 250 ms: reveal kept running, ended, canvas gone, layers present. REAL: loseContext at 200 ms ended the reveal; after restoreContext the map loaded and layers were present. SIM: during loss the canvas stays opaque until layers report (or the safety net) |
| 5 | slow / partial / failed shapes | PASS | REAL, journey 4: slow (shapes at 1.2-2.4 s): reveal started 608 ms after the camera's moveend (600 ms wait + 8 ms poll), handover with the missing legs straight, then 4 sequential 190 ms cross-fades, final 0 straight 2-point legs; partial and failed: reveal starts 2 ms after moveend, one commit, no cross-fade. SIM: flow tests incl. null / empty shapes. Network offline is simulated by rejecting `resolveShape`, not a real offline browser |
| 6 | live refresh, play once | PASS | REAL: 3 `flow.update` calls while the reveal was running (t = 164, 207, 251 ms): 1 reveal only, handover drew the old colour, new colour applied right after the fade; walk re-route update after the reveal: no replay. SIM: same id does not replay, close() then open replays, walk-only ids with different trip keys replay |
| 7 | hidden tab, 5 fps rAF, 200 ms block, hard timeout | PASS | REAL: stalled rAF: handover 343 ms, canvas gone 535 ms; rAF at 5 fps: 342 / 532; 200 ms block during: 301 / 492 (limit 700). Real hidden tab: SIM only (visibilitychange) |
| 8 | degenerate data | PASS | SIM only (walk only, one stop, zero length, duplicates, 2 pts, 5000 pts, loop, NaN, off screen) plus 4164 points REAL for cost |
| 9 | reduced motion, contrast, aria | PASS | SIM only (incl. live toggle). Canvas has aria-hidden, pointer-events none in the unit test |
| 10 | memory / battery / cost | PASS | canvas exists only while animating (SIM + REAL observer). REAL, CPU throttled 4x, 390x844@3x: draw cost p95 1.1 ms (108 points), 2.3 ms (4164 points), max 2.7 ms. This is JS drawing time on a desktop CPU in software GL, not phone raster time |
| 11 | no 2D context | PASS | SIM only |
| 12 | no flash at handover | PASS for solid rides; dashed walk: residual, see numbers | REAL, last canvas frame vs real layers, max channel diff at points along the line, dark / light. Solid bus: core (n=56) median 0, p95 0, 0% over 16. Journey 5 rides (n=64) same. Dashed walk (n=234): median 0, p95 74 / 110, 28 / 29% of samples over 16: dash edges differ by about 1 px (canvas dashes now follow MapLibre's 2^(zoom-floor(zoom)) dash scaling; before the fix 42 / 44% over 16 and the period drifted). Glow zones, not excluded: last 125 px (tail + head), bus: dark median 41, p95 215, 88% over 16; light median 4, p95 24, 14%. Dashed walk tail: dark median 71, light 9. Stop-dot ring zone (24 px around a dot), bus: dark median 0, p95 189, 36% over 16; light p95 18, 6%. These are the bright glow elements that the real layers do not have; they fade out with the 150 ms canvas fade (a fade, not a snap), but the size of the difference is up to full white in dark mode |
| 13 | z-order with real markers | PASS | REAL: real createJourneyMarkers + syncLiveFix markers: 7 of 7 are after the canvas in the canvas container (canvas sits right after the GL canvas). Markers do not wait for the head (all visible from the start) |

## Findings
- Check-7 test failure was a test bug (negative tick count, wrong bound). Stalled-rAF timeline: handover at duration + 40 ms, canvas gone at duration + ~235 ms.
- Fixed: redundant second putLayers after every reveal; no wheel / pointerdown finish; unused `leg` lint warning. `npx oxlint prototype` clean. Unit tests 51/51 (`--maxWorkers=1`).
- Handover (changed): the canvas now stays fully opaque until `onHandover()`'s promise resolves (the map reports it rendered the real layers), with a safety net `handoverMaxMs = 2500` ms. Why 2500: the page's own render wait took 2438 ms once on a cold swiftshader load; warm runs 128 ms. REAL test with `setData` delayed 500 ms: handover started 476 ms, layers applied 978, fade started 1022 (44 ms after the layers rendered); canvas opaque the whole time, so no frame without a route. SIM: late 500 ms, never reports (ends at duration + 2500 + fade), context loss and gesture keep the canvas opaque until the layers report. Only a hidden tab drops the canvas without waiting. The page's `layersRendered` fallback went from 700 to 1500 ms (also used by variants B-D on their failure path only).
- Worst case when the map never reports: canvas present until duration + 2500 + 190 ms, showing the complete route.
- Old note on the 2438 ms handover (kept): not ours. It was `stats.handoverMs` of the page's `layersRendered()` on the first cold load under swiftshader (frames took seconds; it polls rAF). The module caps the wait at 150 ms and then fades. Warm runs measured 128 ms: close to the cap, so on a slow device the canvas can fade before the layers render (flash). Open: either raise handoverWaitMs to 250 (worst case canvas gone at duration + 330) or have the app resolve on the first `render` after setData.
- Old canvas fade frames of variants B, C, D unchanged.

## Integration spec (for a fresh agent; do after #184 is committed)
Scope: src only; no change to plan.js, journeyScore.js, option order, the journey layers (journeyMapLayers.js LAYERS, ensureJourneyLayers), sign markers (EntryExitSigns, createJourneyMarkers) or the camera framing, except the zoom duration of the first fit: 150 ms.

Files and hook points
1. Move `prototype/revealMath.js`, `routeReveal.js`, `revealFlow.js` to `src/utils/routeReveal/` unchanged except import paths. Port `*.proto.js` to `*.test.js` there (they use jsdom; vitest default include then picks them up).
2. `src/components/journey/useJourneyMapOverlay.js` is the only wiring point. Today: effect at lines 45-61 calls `setJourneyData(map, built)` + `createJourneyMarkers` and re-draws on `style.load`; effect at 90-101 fits the camera once per view / journey id with `fitJourneyFrame`; `useJourneyRoutes(journey, position)` supplies shapes (`routes` map) and rebuilds `built` when they arrive.
   - Create the flow once per map (`useMemo` / ref) with `makeReveal: (h) => createRouteReveal(map, { durationMs: 300, isDark: () => document.documentElement.dataset.theme === 'dark' /* use the app's theme source */, onHandover: h })`, `build` = `buildJourneyOverlay({journey, view:'detail', step:null, position}, shapes)`, `putLayers` = `setNetworkHidden(map,true)` + `setJourneyData` returning a promise that resolves on the first map `render` after the source reports loaded (see `layersRendered` in the prototype page), with its own 1500 ms fallback. The reveal keeps the canvas opaque until this promise resolves, `fitCamera` = `fitJourneyFrame` returning a promise on `moveend` (fallback timeout 150 + 900 ms) with duration 150 ms, `resolveShape` = the existing `resolveLegShape(leg)` (Line 4 OSM fetch only for Line 4 legs, as now).
   - Replace the `view === 'detail'` first draw by `flow.open(journey)`; `flow.update(journey)` on every new journey object (live tick, walk re-route); `flow.close()` in the cleanup that calls `removeJourneyOverlay`.
   - Keep `view === 'trip'` and any step change on the current direct draw (no reveal). The `routes` hook must feed `flow` through `resolveShape` (or the flow reads `routes`) so a shape is not fetched twice.
   - Create markers as today (they paint above the canvas); keep `place` on moveend / zoomend.
3. `src/index.css`: nothing. `journeyMapLayers.js`: nothing (the canvas inserts itself after the GL canvas).

Behaviour per case
- First open of a journey id (detail view): dim stop dots while the camera fits (150 ms) and shapes load; wait at most 600 ms after the zoom; reveal 300 ms with resolved shapes, straight stop-to-stop only for missing legs; real layers on at the handover; canvas fades 150 ms.
- Switching option (different id): cancels the previous run, no handover of the old one, new reveal for the new id. Back from On trip to detail with the same id: no replay (layers drawn directly).
- Late shape: after the handover, canvas redraws the old straight leg, layers swap, canvas fades 150 ms (cross-fade, never a snap). During the reveal the animated picture is not changed.
- Live update (new object each tick): never restarts; applied after the handover; colour change is instant. Walk re-route from a moving fix: same id, so no replay.
- Close: `flow.close()` cancels everything, no layer lands after it; opening the same journey again replays.
- Reduced motion (also toggled live): no canvas, layers at once. prefers-contrast: more: plain line, no glow.
- Dark mode: read per frame; a style swap (`style.load`) redraws in the new theme and the existing `style.load` draw restores the layers.
- Context loss / hidden tab / user gesture: reveal ends at once (layers on, short fade).
- Failed shapes (all legs, offline): reveal runs over straight lines; if the canvas cannot start, the result is today's drawing (straight lines at once, legs snap when shapes resolve = the old behaviour of variant 0), so keep that path for `getContext('2d') === null`.

Tests to port: revealMath, routeReveal, revealFlow `*.proto.js` (51 tests). Add one to `useJourneyMapOverlay.test.js`: open draws once, same-id re-render does not replay, unmount closes. Re-run the REAL checks above on the integrated build, then a phone.

Walk-only journeys (all id `w`): `flow.open(journey, tripKey)` keys on tripKey + id. The app must pass a trip key (destination place id + origin id or rounded origin coordinates; check the field names in plan.js / useLiveJourney `origin`) or call `flow.close()` before a new trip. Tested in revealFlow.proto.js.

Journey id stability (read from code)
- `plan.js:236`: id = legs joined as `w` for a walk and `mode:lines:from.id>to.id` for a ride. A walk leg is always `w`, so a walk re-route does not change it.
- `liveJourney.js:136` returns `{ ...journey, legs, ... }`, so a live tick keeps the id. `useLiveJourney` finds the open option by `j.id === selectedId` and `tripId`, i.e. the app already relies on this. Caveat: a re-plan that picks a different boarding stop or line produces a different id and would replay (acceptable: it is a different journey). Walk-only journeys all have id `w`: handled by the trip key above.

Files #184 also changes (`git diff --name-only 9378ac6` re-run on 2026-11-29: working tree vs that commit, 23 files; Stage 2 working-tree edits: journeyScore.js, plan.js, plan.test.js, planJourney.real.test.js)
src/components/journey/: EntryExitSigns.jsx, JourneyUI.jsx, JourneyUI.live.test.jsx, JourneyUI.test.jsx, OnTrip.jsx, PlanningTrain.jsx, journeyParts.jsx, useLiveJourney.js; src/i18n/translations/ca.js, en.js, es.js; src/index.css; src/services/journeyPlanner/: journeyScore.js (+test), journeyShape.js, liveArrivals.js, liveJourney.js (+test), plan.js (+test), planJourney.real.test.js; src/utils/journeyMapLayers.js (+test). Working tree now (Stage 2): plan.js, plan.test.js, journeyScore.js, planJourney.real.test.js. Not touched by #184: useJourneyMapOverlay.js, useJourneyRoutes.js, journeyOverlay.js. Overlap with the integration files, checked by grep of that list: journeyMapLayers.js (6 lines), index.css (50), JourneyUI.jsx (32), useLiveJourney.js are changed by #184; useJourneyMapOverlay.js, useJourneyRoutes.js and journeyOverlay.js are not. The integration edits only useJourneyMapOverlay.js plus new files under src/utils/routeReveal/, so merge conflicts are unlikely; re-run `git diff --name-only` before starting.

Open questions: dashed walk residual ~1 px dash-edge shift (zoom-dependent MapLibre dash scaling modelled, shift 0.3 w tuned at one zoom, validated at the fit zoom only); glow step size (above); markers appearing as the head reaches them (not implemented); real pinch / rotate / pitch and phone timing.
