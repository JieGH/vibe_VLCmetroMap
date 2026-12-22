# 24. All-trains boards at València Nord and Joaquín Sorolla

Date: 2026-12-22

## Status

Accepted (grilling 2026-12-22; the owner asked for the recommended answers to be taken as given). Not built yet. Widens [ADR-0020](0020-renfe-trains-from-gtfs-rt.md) and [ADR-0021](0021-renfe-station-sheet-matches-metro.md) for two stations only, and replaces decision 1 of #212 ("no AVE/Alvia/Euromed") for their boards. [ADR-0022](0022-renfe-in-the-journey-planner.md) is unchanged: the planner stays Cercanías-only.

## Context

The two main Valencia stations are where people take long-distance trains: Estació del Nord (`65000`: Cercanías, Regional, Intercity, Euromed) and Joaquín Sorolla (`03216`: AVE, Avlo, Avant). The app's boards list only Cercanías trains, and Sorolla is not in `src/data/renfe/stations.json`.

Sources, checked 2026-12-22:
- Renfe `salidas/estacion/{id}.json` lists Cercanías/Rodalies only: Nord gives C1/C2/C6 rows, `03216` is a 404. No long-distance sibling endpoint was found.
- Adif's official board (`circulacion.api.adif.es`, info.adif.es) needs request signing with keys taken from Adif's app. It is unofficial and likely against its terms, so it is not used.
- The AV/LD static GTFS (`https://ssl.renfe.com/gtransit/Fichero_AV_LD/google_transit.zip`, already read by `scripts/build_renfe_timetables.cjs`) has both stations. On a weekday that means about 99 stop rows at Nord and 45 at Sorolla. `route_short_name` gives the product: Regional, Intercity, AVE, AVANT, AVLO, AVE Euromed.
- `trip_updates_LD.json` joins that GTFS by trip id (train number + date) and still sends `delay`. It only covers trains already running, and usually only for the next stop.
- Ouigo has a static GTFS on the NAP, behind a free API key (mirror: Mobility Database `mdb-2785`). Iryo has no public feed.

## Decisions

1. **Stations.** Only Estació del Nord and Joaquín Sorolla get the all-trains board. Every other Renfe Station keeps its Cercanías board.
2. **Place.** The existing Renfe station board shows the extra rows, with no new tab or layout, so the Variant A design stays as it is.
3. **Planner.** It stays Cercanías-only (ADR-0022). Sorolla has no Cercanías line, so it is not part of the planner network. It can still be the end of a walk, like any other place.
4. **Map.** Long-distance, high-speed and Regional-only trains get no live marker (owner, 2026-12-22; done in `2cfee76`). Cercanías trains keep live tracking.
5. **Departures only.** The board has no arrivals.
6. **Row.** It shows the time, the product and train number (`AVE 03063`), the destination, the platform when known and the delay when known, within `BOARD_ROWS`.
7. **Operators.** Version 1 shows Renfe products: AVE, Avlo, Avant, Euromed, Intercity and Regional, plus Cercanías at Nord. Ouigo is a later issue that first checks the licence and the download. Iryo is left out until it has a public feed.
8. **Footnote.** Both boards carry one line: "Iryo and Ouigo trains are not shown."
9. **Static data.** `build_renfe_timetables.cjs` writes one more bundled file with every non-Cercanías departure at `65000` and `03216` (product, number, destination, time, service days). It is loaded only when one of those two boards opens.
10. **Live delay.** `trip_updates_LD` is fetched again, but only while the Nord or Sorolla board is open. It has the 30 s cache and in-flight dedup, and the map never uses it. The next-stop delay carries forward as on the Cercanías board (#212 decision 13). A row with no live data is marked scheduled.
11. **Double check.** It has three layers:
    - **Runtime.** Cercanías rows at Nord keep the `salidas` cross-check (#221). Long-distance rows are checked against `trip_updates_LD`: a cancelled trip shows as cancelled, and a live train missing from the timetable gets a row.
    - **Script.** `npm run check:board -- <stopId>` prints the app's board next to the live sources and lists every mismatch. It is run before a release and during field tests.
    - **Field test.** Compare both boards with the station screens for 15 minutes, as in #227.
12. **Sorolla station.** It gets a station marker that opens its board, and it stays out of the planner and the Destination list (the rule for regional-only stations, ADR-0022 decision 11).
13. **No duplicates.** A Regional trip that the build merged into a Cercanías trip (`24016|14410`) shows once, as its C row. Every other Regional trip at Nord gets its own row.
14. **Badge.** A non-Cercanías row has one neutral badge with the product name. C rows keep their line colours.
15. **Rollout.** Built behind `?allTrains=1`, field-tested, then turned on by default, as with `?renfe=1`.

## Consequences

- The bundle grows by one small lazy file. The long-distance live feed is requested only while one of two boards is open.
- A long-distance train with no live data shows only its timetable time, and the delay of a train that has not left yet is unknown.
- Iryo and Ouigo departures are missing until a later issue adds them, and the footnote says so.
