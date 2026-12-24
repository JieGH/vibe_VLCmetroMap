# 20. Renfe trains from GTFS-RT through our proxy, internal feeds as extras

Date: 2026-12-16

## Status

Accepted for development. Roadmap: #212. This ADR covers roadmap decisions 7 to 18; decisions 1 to 6 (scope, area, order, look, the Connecting Trains section, the `?renfe=1` flag) are in the roadmap issue.

The `?renfe=1` flag was removed on 2026-12-16 at the owner's request, before the field test; the Renfe view is on by default (#219).

## Context

The app shows Metro, EMT and MetroBus. The user wants Renfe Cercanias (C1, C2, C3, C5, C6; Valencia has no C4) and Media Distancia regional trains, with live positions, live departure boards and tracks on the map.

Renfe publishes an official real-time feed (`https://gtfsrt.renfe.com/{vehicle_positions,trip_updates,alerts}.json`, plus `vehicle_positions_LD` and `trip_updates_LD`), licensed CC BY 4.0, with real GPS positions. It sends no CORS header. Its static GTFS comes in two files: Cercanias (`fomento_transit.zip`, with shapes, fields padded with trailing spaces, `stop_times.txt` of 277 MB) and AV/LD (`google_transit.zip`, no shapes, regional trains marked by `route_short_name` = Regional). In the LD feed the header timestamp is about 3600 s off and its trip ids look like `1802422026-12-15`. Two internal feeds also exist (`tiempo-real.renfe.com/renfe-visor/flota.json` and `.../renfe-json-cutter/write/salidas/estacion/{stopId}.json`), undocumented and Cercanias-only. ADIF's site answers 403 and is not used.

## Decisions

1. **Live source (7).** The official GTFS-RT feed. The internal feeds are optional extras (the platform from `salidas`, `via` and `retrasoMin` from `flota.json`); nothing may depend on them, and the app works when they fail.
2. **Proxy (8).** GTFS-RT goes through the same path as FGV: the Vite dev proxy, Netlify and Cloudflare functions, `server/`, and CapacitorHttp on native.
3. **Positions (9).** One request for all trains every 30 s (`max-age=30`), while the map is visible and paused while it is hidden.
4. **Geometry (10).** Only the Cercanias `shapes.txt` (`40_C1`, `40_C1_INV`, and so on). Regional trains are drawn on the Cercanias shapes. There is no OSM pipeline.
5. **Stations (11).** The Cercanias stops of nucleo 40 plus regional-only stops inside the Cercanias bounding box, keyed `renfe:<stop_id>`.
6. **Board (12).** The static timetable plus the GTFS-RT delay. `salidas` adds the platform where it answers. A row with no live data is labelled "scheduled". Since 2026-12 `trip_updates` carries only the predicted arrival, no `delay`: the board, the markers and the train panel work the delay out against the timetable (`withTimetableDelay`, #253, #257); only the board then falls back to the `salidas` real time (#254). The worked-out delay is never below 0, because the feed predicts the arrival and the timetable holds the departure (#339). Both stay optional, so decision 1 holds.
7. **Delay propagation (13).** The delay at the next stop applies to every later stop. There is no recovery guess.
8. **Motion (14).** Snap the fix to the line shape and glide between fixes, reusing `busMarkerMotion.js`.
9. **Marker (15).** A glyph in the line colour, the line label, and a delay badge from 5 min. Tapping it shows the destination, the next station with its ETA, the delay and the platform.
10. **Stale data (16).** A fix older than 3 min (`STALE_MS`) fades on the map, and the board and the Journey ignore it: the row takes the `salidas` real time if there is one, else it is "scheduled" (#339). If the feed fails, markers fade and boards fall back to "scheduled". There is no new error UI.
11. **Timetables (17).** `scripts/build_renfe_timetables.cjs` filters the national GTFS into per-line JSON in `src/data/renfe/` (`stations.json`, `shapes.json`, `calendar.json`, `L<line>.json`, in the MetroBus timetable format). The zips are refetchable input (ADR-0003), cached in the gitignored `.cache/renfe/`, and only the filtered output is committed. Re-run it by hand before releases (`npm run build:renfe-timetables`).
12. **No layer toggle (18).** Whether to add one is a separate UX decision for the owner.

### Build details the roadmap left open

- **Cercanias box.** The bounding box of every nucleo 40 stop (about 38.88 to 40.47 N, 1.20 W to 0.46 E).
- **Regional trips.** Only routes named Regional, only their stops inside the box, and only trips with at least two such stops. Each is filed under the Cercanias line sharing most of its in-box stops (a tie goes to the line with fewer stops). A regional stop outside every Cercanias line is a station on that corridor line, for example Teruel and its neighbours on C5.
- **AVE, Avant and AVLO are not Regional.** Joaquin Sorolla (03216) is served only by those, so the roadmap's example of a regional-only stop does not exist in the data. It becomes a station only if the scope in decision 1 of the roadmap changes.
- **Calendar.** Dates run over the Cercanias feed's validity. Days with identical trips across both feeds share one service, so single-day Cercanias service ids collapse into a few services. `weekdays` holds the service of the last ordinary day of each weekday for dates past the feed. An ordinary day is neither a public holiday nor the eve of one; without one, the last eve, then the last date (#329, `scripts/lib/holidays.cjs`).
- **Regional trips on boards.** A Regional trip that twins a Cercanias trip (times match, any headsign) is merged into it and its number kept as an alternate (`30716|14016`). A Regional trip with no twin stays in the data, so its stops stay on the map, but the build writes its numbers as `R14407`, and `renfeBoardRows` never lists a trip whose numbers are all `R`. Board destinations use the live `salidas` name when the train is found there (live names are the standard), else the headsign.
- **Headsign.** The name of the trip's last stop, from the full trip (outside the box too).
- **Pattern stops** are bare `stop_id`s; the station is `renfe:` plus the id.

## Consequences

- Live positions and delays depend on one public feed; if it stops, the app shows the timetable and no markers.
- The timetable covers about four weeks (Cercanias validity) and goes stale like MetroBus's: re-run the script before each release.
- Regional trips that stop only inside the box at one place, or run mostly outside it, are dropped from the timetable.
- Keeping the 277 MB `stop_times.txt` out of the repo means a fresh clone can build and test without network; only regeneration needs it.

## Open points

1. (Closed 2026-12-22, see the note below.) Whether to verify the LD feed's timestamp offset and trip-id format.
2. Whether the trains' attribution line (CC BY 4.0) goes in the app's credits.

## Note 2026-12-22: no long-distance trains on the map

The app no longer fetches `vehicle_positions_LD` or `trip_updates_LD`, because the user does not want long-distance trains on the map. Only the two Cercanias feeds are read, so a Regional train that serves Cercanias shows once, under its C-line label, and the live `Regional` line and the `R` marker are gone. The static Regional timetable handling (decisions on regional trips above) is unchanged.
