# Journey Overlay: prototype findings and implementation brief

Status: prototype validated on 2026-11-28. Branch `prototype/journey-overlay` (from `feat/visual-navigation` at `d449e0f`), local only.
Issues: #178 (overlay), #179 (camera and sheet), #180 (bus street shapes). Terms follow `CONTEXT.md`.

Run it: `npm run dev`, then `http://localhost:5173/?sim=metro-happy&speed=1&overlay=A` (also `sim=transfer`, `sim=bus-happy`; see `docs/testing/journey-emulation.md`). The `< A (Spec) >` pill or the arrow keys switch variants. DEV only.

## Verdict

**Variant A ("Spec") wins.** B (dimmed network, numbered step markers) and C (current-step focus, map callout, 15% peek) stay on this branch only, for reference.

## Settled design (implement this)

### When the overlay shows
- Journey detail and On trip only. Cleared on the Journey Option list and when the sheet closes.

### Map declutter
- Hide unrelated Lines, Stations and EMT Bus Stops while the overlay is active, and restore them on exit.
- **Hide every live Vehicle (trains and buses), including the Journey's own Lines, on detail and On trip.** This overrides #178's "keep own-Line Vehicles"; the user finds them irrelevant while planning or travelling. A one-line switch if that changes.
- Hide the dropped Map Ping while the overlay is active. The overlay's own Destination marker replaces it.

### Map gestures never interrupt the Journey
- From the moment any journey screen opens (list, detail or On trip) until it closes, a pan or zoom (drag, pinch or mouse wheel) must not move the centre pin. If it does, it drops a ping that swaps the sheet or Destination under the plan.
- On trip, a pan or zoom only pauses camera auto-follow. The trip, the On trip view and `tripId` stay. A deliberate map tap is still allowed.

### Route geometry (all real, all on device)
| Leg | Source | Module | Fit rule | Fallback |
|---|---|---|---|---|
| Metro Ride | Track Geometry: `metro_lines.json`, Return Tracks in `return_tracks.json`, L4 from `public/line4_osm.geojson` | `src/services/journeyPlanner/metroShape.js` | every stop within 60 m, in travel order; both orientations and Return Tracks tried | stop-to-stop (Off-Track Stations such as Machado) |
| EMT Ride | GTFS `shapes.txt`, simplified (Douglas-Peucker, 5 m) into per-line lazy chunks `src/data/emt-shapes/L*.json` (44 files, about 130 KB) by `npm run build:emt-shapes` | `src/services/journeyPlanner/busShape.js` | every stop within 40 m, in order. Tries the planned departure's line, then the leg's other lines | stop-to-stop |
| Walk | OSM walkable ways: streets (living_street, pedestrian, residential, unclassified, tertiary, secondary, primary and their links, service) plus footway, path, steps and track; no cycleway. Kept within 1.2 km of a Station or EMT stop; isolated fragments of under 100 edges are dropped (a stop that snapped to one would get no route), unless they hold a stop's only street. 185 lazy tiles of 0.02°, 4.3 MB total, largest 182 KB, in `src/data/walk-graph/`, built by `npm run build:walk-graph` from a cached Overpass download (`data/walk_graph_raw/`, git-ignored). A* runs on the device, capped at 20k nodes, with a 200-entry memo. A route is dropped only when it is both over 2x the straight line and over 400 m longer (`walkRouteOk`, `walkRoute.js`: the drawn line and the planned minutes use the same rule) | `src/services/journeyPlanner/walkRoute.js` | both ends snap to the graph within 150 m | straight dashed line |

- The Metro Ride Leg is drawn in the chosen departure's Line colour (it switches live when the user picks another Line's departure), falling back to `leg.lines[0]`. EMT is red `#D62828`. Walks are dashed.

### Markers and labels (design D: signs + get-off names)
- White ring dots with a line-coloured border at the board, alight and Transfer stops; small filled dots at intermediate stops. They may sit under a disc.
- **Sign discs, centred on the stop.** A square 18 px `EntrySign` or `ExitSign` (green exit, yellow entry; `--exit-sign`, `--entry-sign`) in a small rounded disc with the panel background and a shadow. Stops closer than 34 px on screen and consecutive in journey order share one disc, which shows the signs of the group's first and last stop in travel order: the `TransferSign` at a Transfer (exit then entry; zoomed in, the two stops part and each shows its own sign), one sign when equal, entry + exit for a tiny hop. Grouping is recomputed on every placement (zoomend).
- **Line badges on the route**, at the midpoint by length of each Ride Leg's drawn path (the resolved shape when there is one). The existing `Badges`, no mode mark, the planned departure's line first, at most 3. Skipped when the leg is under 70 px on screen or the badge would hit a disc. A tiny hop that loses its badge still tells the line: on a trip, for the walk and board steps of that leg, the badge sits beside the entry disc.
- **Get-off names**: plain text with a halo in the panel colour, no pill, one per alighting that is not the Destination, max 160 px and 2 lines. EMT shows the text before " - "; when two names in the journey shorten to the same text, both keep their full names. Metro names are always whole. Boarding stops have no name.
- **Destination**: the existing pill with a 2 px Destination border, name only. When the last alighting is the Destination (same kind and id, or within 5 m) its exit disc shows and the pill sits beside it; the Destination ring dot stays.
- All sizes here are for the normal Font size: signs, discs, names, pill, gaps and the grouping and badge limits scale with that setting.
- Everything is click-through and the signs are `aria-hidden`; names stay readable text. The discs and labels are below the blue User Location dot (`.user-location-marker` has a higher z-index).
- **The blue dot.** The app turns a GPS fix into a Map Ping, which the overlay hides, so the overlay draws the live fix itself (from the live fix channel), unless MapView already shows its own dot. Without this the user's position vanished during the journey.

#### Placement
- `buildJourneyOverlay` stays pure: it returns `stops` (`{coord, sign, legIndex, mode}`), `badges`, `names` and `dest`. The screen logic is `src/utils/labelPlacement.js` (pure) and `createJourneyMarkers` in `journeyMapLayers.js` (the map wrapper).
- Names, badges and the Destination pill go through `placeLabels` in priority order. Candidates: above, below, right, left, then the four diagonals, about 14 px clear of the disc. A badge on the route has only its centre.
- **Obstacles:** the discs, the blue dot at placement time, and the measured rects of the fixed UI over the map (logo, search, feedback chip, locate button, the sheet), all relative to the map container. In portrait the sheet is taken at its target height, because it animates between sizes.
- **Outside the map:** a candidate outside the visible map is used only when its stop is itself outside. Otherwise the label hides. **The Destination never hides while its stop is on screen**: it falls back to the least overlapping candidate.
- **Priority:** on a trip, the current leg's get-off name, then the Destination, then line badges, then the other names. On detail: the Destination, the get-off names, the line badges. A walk step looks ahead to the next ride's leg.
- Runs on creation, `zoomend`, `moveend` and a sheet size change. Never on a live fix, and it never moves the camera. A later zoom-in shows a hidden label again.

### Walk minutes and live updates
- **Planned walk metres come from the walk graph, not straight x 1.3.** `planJourney` (`index.js`) runs one bounded Dijkstra from the Origin and one from the Destination over the tiles (path up to 1600 m, stops within 800 m straight) and passes them to `plan()` as `walks: { access, egress, direct }`. The walk-only Journey uses the routed length when the straight line is at most 3 km. Transfers (stops within 400 m) read `src/data/walk-transfers.json` (115 KB, each pair once under the smaller `mode:id` key, built by `scripts/build_walk_transfers.mjs` after the tiles). Any missing value, or a graph that fails to load, falls back to straight x 1.3 (`DETOUR`). The access seeds are the nearest 12 stops plus the nearest boardable stop of every other route that day; the direct scan boards at every access stop.
- **Live re-timing keeps the planned detour.** `walkTo` (`walkPace.js`) takes the planned walk Leg: with `s0` its straight line and `m0` its planned metres (`plannedMetres`, kept when `liveJourney` re-times the Leg), the remaining metres from a point at straight distance `s` are `min(s * m0 / s0, s * 1.3 + max(0, m0 - s0 * 1.3))`: `m0` at the start, 0 on arrival, and a short steep detour does not multiply far away. Without a planned Leg it is straight x 1.3. Other walk estimates in the app (station walk banners) are unchanged.
- `leg.minutes` stays the rounded planning and catch time. Every walk leg also has `exactMin` (unrounded). The UI shows `walkMinutesShown(leg)` = `Math.round(exactMin) + 1` for walk minutes only (4.1 -> 5, 4.5 -> 6, 4.9 -> 6). Every other displayed minute is a whole number.
- While navigating, an unmoved fix is republished every 10 s with the same coordinates reference (a heartbeat). It does not touch the movement time, the anchor or the pace history, so standing still does not count as walking, while a real GPS outage still ages the fix.
- The live clock ticks every 10 s. Arrival requests stay on the 20 s cadence.

### Camera and sheet (#179)
- Journey detail: fitBounds the whole Journey above the sheet. On trip: frame the current step.
- Padding: top 96, sides 92 (room for a 160 px pill centred on its stop; grows with the Font size setting, but keeps 120 px of map on a narrow screen), bottom = sheet height + 68.
- **Landscape and desktop: the sheet is on the right, so pad the right by the sheet width and the bottom by 68.**
- Sheet height 45% on detail and On trip; the list keeps its expanded height.

### Journey Option list (built as real code on this branch)
- **Ranked by score** (#184, `journeyScore.js`; `byScore` and `liveJourneys` in `liveJourney.js`): the arrival plus 5 min per Transfer, half the wait over 2 min, a quarter of the walk minutes and up to 2 min per tight Transfer. Live and chosen departures re-time Journeys after planning; a stable sort keeps the plan's tie-breaks (arrival, Transfers, walk).
  - Rows show the live walk but rank by the planned one, so GPS noise never reorders them. A row moves once its departure has left; stale Journeys go last.
  - The lowest score, the best direct ride (when faster than walking) and the earliest arrival always stay. At most 5 rides, plus walking.
  - `plan.js` also scans every direct ride in reach (`directScan`), and moves each Transfer to the stops with least walking and tightness (`moveTransfers`), never to ride out and back when a walk is cheaper (`ridesOutAndBack`).
- **Walking is always a Journey Option**, ranked by score among the rides (`plan.js`).
  - A Destination within the walk radius still gives the single walking Journey.
  - When nothing runs now (No service now), walking still shows only if it takes under 45 min.
- The walking Journey shows an exercise tag: a runner icon (Material Symbols `directions_run` path, Apache 2.0, because Lucide has none) plus a heart, with the caption "Walk all the way · good exercise" / "Todo a pie · buen ejercicio" / "Tot a peu · bon exercici". Icons, never emoji.

### Walking: known trade-off
- The graph has footpaths and steps now, but a walk still cannot cross a block or a river bed where OSM has no way. Such a route can be long (the rule above hides only the extreme ones), and the planned minutes follow the drawn route.

## Verified on 2026-11-28
- Phone 390x844, dark and light (light emulated through `prefers-color-scheme`): metro detail, On trip walk step, bus detail with a multi-line Transfer, walk-only street route, destination pill wrap. Landscape 1200x730: the route fits left of the sheet.
- A pan or mouse-wheel zoom on the list and on detail keeps the journey open, and no centre pin appears.
- Tests: `npm test -- --run` passes 126 files, 1553 tests, plus the 1 expected `it.fails`. `npm run lint` shows no errors, only the 2 existing `MapView.jsx` warnings.
- `npm run build`: the production bundle contains no prototype code. Checked by grepping `dist/` for `jo-pill`, `Current step focus` and the switcher. The shape, track and walk modules are not bundled yet, because only the DEV prototype imports them.
- Fixed while hardening: the flaky `ToField` debounce test (its fake clock also followed real time), and the prototype store, which read the URL at import time and leaked into the bundle.

## Not built in the prototype (open for implementation)
- A recenter control that resumes auto-follow after a manual pan (#179). The prototype only stops re-fitting until the step changes.
- `<` Back vs `✕` End on On trip (#179).
- The On trip peek height for variant A. Only C has a 15% peek.
- Live arrivals are fetched for the plan's top 3 Journeys, which can now differ from the top 3 shown after live re-ranking. They are usually the same.
- On trip the first Walk Leg starts at the live fix, so the walk is re-routed on every fix (memoised, 14 ms). Implementation should re-route only when the fix leaves the drawn route.
- The production centre-pin gate. The prototype gates it through its DEV-only store; production `JourneyUI` has the same bug on the list today.

## How the prototype is wired (do not copy as is)
- `src/prototype/journeyOverlay/`:
  - `store.js`: module store and `useJourneyOpen`.
  - `usePublishOverlay.js`: JourneyUI side; also forces the sheet height with inline `!important`.
  - `useJourneyOverlay.jsx`: imperative MapLibre layers and DOM markers.
  - `geometry.js`: pure overlay builder.
  - `OverlaySwitcher.jsx`
  - `index.js`: no-op stubs in production.
- The hooks into `MapView.jsx` and `JourneyUI.jsx` are 3 to 4 lines each.
- Implementation should replace the store with real props or state from App, turn `geometry.js` into a tested module, and drive the sheet height through the sheet's own state, not inline styles.

## Fold-in plan
| Keep as real code (cherry-pick onto `feat/visual-navigation`) | Prototype only (stays here) |
|---|---|
| `busShape.js` + tests, `scripts/build_emt_shapes.cjs`, `src/data/emt-shapes/` | `src/prototype/journeyOverlay/*` |
| `metroShape.js` + tests | variants B and C, the switcher |
| `walkRoute.js` + tests, `scripts/build_walk_graph.cjs`, `src/data/walk-graph/` | the `?overlay=` param, the guard-test allow-lists |
| `byArrival` ranking, always-listed walk, exercise tag (`JourneyUI.jsx`, i18n) | |

Screenshots: `docs/design/journey-overlay/`.
