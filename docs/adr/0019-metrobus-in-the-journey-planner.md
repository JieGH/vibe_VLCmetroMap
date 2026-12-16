# 19. MetroBus in the journey planner

Date: 2026-12-15

## Status

Accepted for development. Replaces decisions 9 (no routing) and 10 (no bus markers) of [ADR-0018](0018-metrobus-from-the-operator-web-api.md). Builds on [ADR-0014](0014-plan-journeys-on-the-device.md). Production still waits on permission from Met Go or ATMV (#200).

## Decisions

Each question below was raised in a grilling pass and answered with the recommended option.

1. **Source.** The planner reads the bundled MetroBus timetable from #204 (patterns and trip starts in EMT's stop-timetable shape). Planning still makes no network request. #204 must emit patterns whose stop order matches the snapshot's line stops, with per-stop minute offsets.
2. **Identity.** MetroBus stops get their own `metrobus:<code>` keys in `buildNetwork`, because their codes overlap EMT's. A Shared Stop is joined to its EMT twin by a 0 m transfer.
3. **Destinations.** A MetroBus Stop is a Destination. Get me here works at MetroBus-only stops, and the 1 km rule for addresses and landmarks (ADR-0015, ADR-0016) counts MetroBus stops.
4. **Live re-timing.** A MetroBus Ride Leg is re-timed from MetroBus Estimations at its boarding stop, on demand with the existing 20 s cache (ADR-0011, ADR-0018 decision 2).
5. **Scoring.** MetroBus is scored like EMT: no network preference, the same Transfer cost, at most two Transfers, no fares.
6. **Walk transfers.** `scripts/build_walk_transfers.mjs` includes MetroBus stops.
7. **Calendar.** The bundled build week is used; after it, the matching weekday. Holidays can be wrong until live data re-times the first Ride Leg.
8. **No merged Ride Legs across networks.** An EMT line and a MetroBus line between the same two Shared Stops stay separate Ride Legs, because each has its own live source.
9. **Overlay and Bus marker.** A MetroBus Ride Leg is drawn in MetroBus yellow in the bus line style, from the snapshot shapes. The Bus marker uses the estimation's `almex` coordinates as GPS and falls back to the timetable walk (ADR-0017).
10. **Rollout.** Behind `?metrobusRoute=1` for a local field test; the default only when the user says so. The bundled MetroBus stop timetable on the board (#204) is not behind the flag; only routing, Get me here at MetroBus stops, MetroBus Destinations and landmarks are.

## Consequences

- Journeys reach the metropolitan towns that Metro and EMT do not serve.
- The planner's bundle grows by the MetroBus timetable, which must load lazily like EMT's.
- If the Softour API changes, live re-timing and the Bus marker fail for MetroBus legs; planning still works from the bundle.
