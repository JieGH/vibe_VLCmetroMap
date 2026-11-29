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
| Walk | OSM streets only, by decision, to cut data and work (living_street, pedestrian, residential, unclassified, tertiary, secondary, primary and their links, service; no footway, path, steps or cycleway). Kept within 1.2 km of a Station or EMT stop. 182 lazy tiles of 0.02°, 2.0 MB total, largest 57 KB, in `src/data/walk-graph/`, built by `npm run build:walk-graph` from a cached Overpass download (`data/walk_graph_raw/`, git-ignored). A* runs on the device: 14 ms for Xàtiva to Colón, capped at 20k nodes, with a 200-entry memo | `src/services/journeyPlanner/walkRoute.js` | both ends snap to a street within 150 m | straight dashed line |

- The Metro Ride Leg is drawn in the chosen departure's Line colour (it switches live when the user picks another Line's departure), falling back to `leg.lines[0]`. EMT is red `#D62828`. Walks are dashed.

### Markers and labels
- White ring dots with a line-coloured border at the board, alight and Transfer stops. Small filled dots at intermediate stops.
- Every label is one pill (`journey-label-pill`) and carries `signs`: the vector exit and entry signs (`EntryExitSigns.jsx`, green exit, yellow entry; colours from `--exit-sign` and `--entry-sign`). A destination label has no sign unless it is also the last alighting.
- **Metro boarding: entry sign + `MetroMark` + station name. Metro alighting: exit sign + mark + name.**
- **EMT boarding: entry sign + `EmtMark` + every line of the leg** (same `Badges` as the list row; 3+ lines stack), no stop name, because the line matters more and stop names blur together. **EMT alighting: exit sign + mark + the full stop name** (2-row clamp, never shortened).
- Every alighting has a label, including before a Transfer and before a final walk.
- **Transfer at the same place** (same kind and id, with or without a short walk between): one label with exit + entry signs. Metro: mark + name. EMT: the stop name, then the next lines' badges.
- **Transfer at different places closer than 150 m:** the exit label sits above its stop, the entry label prefers below its own stop (`below: true`). Farther apart: both prefer above. The placement below can override either.
- **Last alighting is the Destination** (same kind and id, or within 5 m): one `dest` label with the exit sign and the Destination border. A distinct last alighting within 150 m of the Destination is drawn below its stop.
- Name pills wrap to at most 2 rows at 160 px.
- **Placement (collisions).** Every label marker is anchored at its centre. `placeJourneyLabels` (pure core: `src/utils/labelPlacement.js`) places them greedily in priority order, trying above, below, right, left (the pill edge 20 px from the stop; `below: true` tries below first). It takes the first side that is free of already placed pills and fully inside the visible area (below the search bar, above the sheet, left of it in landscape); else the first free side; else it hides the pill (`visibility: hidden`). It runs on creation, `zoomend` and `moveend`, so a later zoom-in shows a hidden pill again. It reads screen positions only: no camera move, no rebuild on a live fix.
- **Priority:** labels of the current trip step's leg first (a walk step: the entry of the next ride), then the Destination, the first boarding, then the rest in journey order. Labels carry `legIndexes`, so a step change (which rebuilds the overlay) re-runs the placement.
- The blue User Location dot stays on top. **The app turns a GPS fix into a Map Ping, which the overlay hides, so the overlay must draw the live fix itself** (from the live fix channel), unless MapView already shows its own dot. Without this, the user's position vanished during the journey.

### Walk minutes and live updates
- `leg.minutes` stays the rounded planning and catch time. Every walk leg also has `exactMin` (unrounded). The UI shows `walkMinutesShown(leg)` = `Math.round(exactMin) + 1` for walk minutes only (4.1 -> 5, 4.5 -> 6, 4.9 -> 6). Every other displayed minute is a whole number.
- While navigating, an unmoved fix is republished every 10 s with the same coordinates reference (a heartbeat). It does not touch the movement time, the anchor or the pace history, so standing still does not count as walking, while a real GPS outage still ages the fix.
- The live clock ticks every 10 s. Arrival requests stay on the 20 s cadence.

### Camera and sheet (#179)
- Journey detail: fitBounds the whole Journey above the sheet. On trip: frame the current step.
- Padding: top 96, sides 92 (room for a 160 px pill centred on its stop), bottom = sheet height + 68.
- **Landscape and desktop: the sheet is on the right, so pad the right by the sheet width and the bottom by 68.**
- Sheet height 45% on detail and On trip; the list keeps its expanded height.

### Journey Option list (built as real code on this branch)
- **Ranked by live arrival, fastest first** (`byArrival` in `liveJourney.js`). Live and chosen departures re-time Journeys after planning; a stable sort keeps the plan's tie-breaks (transfers, walk).
- **Walking is always a Journey Option**, ranked by arrival among the rides (`plan.js`).
  - A Destination within the walk radius still gives the single walking Journey.
  - When nothing runs now (No service now), walking still shows only if it takes under 45 min.
- The walking Journey shows an exercise tag: a runner icon (Material Symbols `directions_run` path, Apache 2.0, because Lucide has none) plus a heart, with the caption "Walk all the way · good exercise" / "Todo a pie · buen ejercicio" / "Tot a peu · bon exercici". Icons, never emoji.

### Streets-only walking: known trade-off
- A walk cannot cut through a park or along a footpath, so some routes run around a block. Example: near Jardins d'Aiora, on the On trip walk step.
- Good enough to show the route. Walk minutes still come from the planner's own estimate, not from this route.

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
