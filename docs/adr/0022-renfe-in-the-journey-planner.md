# 22. Renfe in the journey planner

Date: 2026-12-17

## Status

Accepted, on by default since 2026-12-18 (owner decision, before the #240 field ride); `?renfeRoute=0` turns it off on a device (#220, first slice #241). Follows the pattern of [ADR-0019](0019-metrobus-in-the-journey-planner.md). Builds on [ADR-0014](0014-plan-journeys-on-the-device.md), [ADR-0020](0020-renfe-trains-from-gtfs-rt.md) and [ADR-0021](0021-renfe-station-sheet-matches-metro.md).

## Decisions

Each question below was raised in a grilling pass on 2026-12-17 and answered with the recommended option.

1. **Scope.** Cercanías trips, including the Regional twins merged into them. Regional-only trips (every number tagged `R`) stay out, as on the boards.
2. **Identity.** Mode `renfe`, stop keys `renfe:<stop_id>`, `placeOf` gives `kind: 'station'` and `network: 'renfe'`. A Renfe Station is not merged with the Metro Station beside it. The line files hold bare ids and `stations.json` holds prefixed ones, so ids are made bare once, at load.
3. **Interchange.** Walk transfers only: `scripts/build_walk_transfers.mjs` includes Renfe stations, and there is no 0 m shared-station join.
4. **Scoring.** Like Metro: no network preference, the same Transfer cost, at most two Transfers, no fares, and `PLATFORM_MIN` on boarding a Renfe train.
5. **Calendar.** The bundled `calendar.json`; after its `feedEnd`, the matching weekday.
6. **Load.** Lazy, through the existing `loadRenfeTimetable`, on the first plan only. Without the flag, Renfe data is not loaded and no Renfe leg is returned.
7. **Route preview.** The per-direction `shapes.json` sliced between the boarding and alighting stations, with a stop-to-stop fallback. Drawn solid in the official line colour, like a Metro leg: colour and the red train icon tell the networks apart, and the only dashed journey line is walking (owner, 2026-12-18).
8. **Real time.** GTFS-RT delay matched by train number (reusing `renfeBoard`), 30 s cache, on demand; an unmatched train shows the same not-real-time icon as Metro and bus, with no extra text (owner, 2026-12-18); the platform from `salidas` when it answers.
9. **Walking.** `ACCESS_MAX_METRES` 800 on street routes; the Renfe station walk radius is 450 m, like Metro.
10. **On trip.** Progress along the Renfe shape like Metro; Renfe merges by train number, so no `MERGE_MARGIN` applies; a live marker for the one waited-for train through `snapTrain`, with no timetable-walk fallback.
11. **Destinations.** A Renfe Station is a Destination (To search, the 1 km rule, Get me here plans to the station). Only stations a Cercanías line serves: the ten regional-only stations (Teruel, Genovés, Benigànim and others) are left out, because the planner has no train to them (owner, 2026-12-18).
12. **Rollout.** On by default (owner, 2026-12-18). `?renfeRoute=0` turns it off on this device (kept in localStorage), `?renfeRoute=1` turns it back on.

## Consequences

- Journeys reach the coast and the south (Gandia, Xàtiva, Castelló) that Metro and EMT do not serve.
- The planner's bundle grows by the Renfe timetable, loaded lazily and only with the flag on.
- A Ride Leg departure carries its train `number` (the Cercanías number of a merged twin), which the result card shows beside the red train icon and the line chip.
- #241 covers planning and the card; #236 the route preview, #237 live re-timing, #239 destinations, #238 and #243 the On trip view (progress along shapes.json). #240 is the field ride; the owner turned the switch on by default ahead of it.
