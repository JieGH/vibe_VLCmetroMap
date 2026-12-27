# 24. All-trains boards at València Nord and Joaquín Sorolla

Date: 2026-12-22

## Status

Accepted (grilling 2026-12-22; the owner asked for the recommended answers to be taken as given). Revised the same day: the owner chose Adif's public station-screen hub as the source, so every operator is shown (decisions 7 to 11). Not built yet; tracked in #266. Widens [ADR-0020](0020-renfe-trains-from-gtfs-rt.md) and [ADR-0021](0021-renfe-station-sheet-matches-metro.md) for two stations only, and replaces decision 1 of #212 ("no AVE/Alvia/Euromed") for their boards. [ADR-0022](0022-renfe-in-the-journey-planner.md) is unchanged: the planner stays Cercanías-only.

## Context

The two main Valencia stations are where people take long-distance trains: Estació del Nord (`65000`: Cercanías, Regional, Intercity, Euromed) and Joaquín Sorolla (`03216`: AVE, Avlo, Avant). The app's boards list only Cercanías trains, and Sorolla is not in `src/data/renfe/stations.json`.

Sources, checked 2026-12-22:
- Renfe `salidas/estacion/{id}.json` lists Cercanías/Rodalies only: Nord gives C1/C2/C6 rows, `03216` is a 404. No long-distance sibling endpoint was found.
- Adif's official board (`circulacion.api.adif.es`, info.adif.es) needs request signing with keys taken from Adif's app. It is unofficial and likely against its terms, so it is not used.
- The AV/LD static GTFS (`https://ssl.renfe.com/gtransit/Fichero_AV_LD/google_transit.zip`, already read by `scripts/build_renfe_timetables.cjs`) has both stations. On a weekday that means about 99 stop rows at Nord and 45 at Sorolla. `route_short_name` gives the product: Regional, Intercity, AVE, AVANT, AVLO, AVE Euromed.
- `trip_updates_LD.json` joins that GTFS by trip id (train number, route part and the start date of the timetable period, not the running day; see ADR-0025) and still sends `delay`. It only covers trains already running, and usually only for the next stop.
- Ouigo has a static GTFS on the NAP, behind a free API key (mirror: Mobility Database `mdb-2785`). Iryo has no public feed.
- Adif's station-screen hub `wss://info.adif.es/InfoStation` (SignalR, JSON protocol) needs no key and no special header. A test on 2026-12-22 with a plain client (`JoinInfo` + `GetLastMessage` on group `PRO-ECM-<code>`, codes `65000` and `03216`; since 2026-12-22 afternoon `3216` without the zero joins but gets no board) returned full boards: 38 departures at Sorolla (Renfe 23, Iryo 9, Ouigo 6) and 188 at Nord (Cercanías, Regional, Euromed, Intercity). Each row has the product and number, departure time, `delay_out`, `platform`, `status` and destination codes, and the board carries a code→name table. The open-source pantallas-estaciones client (`src/utils/stationHub.js`) connects to it from its own website. It is unofficial and undocumented, so Adif can change or block it at any time. See `docs/research/spanish-long-distance-realtime-sources.md`.

## Decisions

1. **Stations.** Only Estació del Nord and Joaquín Sorolla get the all-trains board. Every other Renfe Station keeps its Cercanías board.
2. **Place.** The existing Renfe station board shows the extra rows, with no new tab or layout, so the Variant A design stays as it is.
3. **Planner.** It stays Cercanías-only (ADR-0022). Sorolla has no Cercanías line, so it is not part of the planner network. It can still be the end of a walk, like any other place.
4. **Map.** Long-distance, high-speed and Regional-only trains get no live marker (owner, 2026-12-22; done in `2cfee76`). Cercanías trains keep live tracking.
5. **Departures only.** The board has no arrivals.
6. **Row.** It shows the time, the product and train number (`AVE 03063`), the destination, the platform when known and the delay when known, within `BOARD_ROWS`. (The cap goes with [ADR-0025](0025-cancelled-trains-and-service-notes.md), #284.)
7. **Source and operators.** Each user's device (browser or app) connects directly to Adif's station-screen hub while the Nord or Sorolla board is open, so no server of ours sits in between. The board shows every operator: Renfe, Iryo and Ouigo, with Cercanías at Nord too. The signed Adif app API is not used.
8. **Credit.** One footnote line: "Departures: Adif station boards." (Until v1.33.0 it added "(unofficial)"; the owner wants that word nowhere in the app, 2026-12-27.)
9. **No long-distance timetable build.** The hub gives the scheduled time of every train, so no long-distance timetable is bundled.
10. **Live and fallback.** The hub pushes updates. The client also asks again every 30 s while the board is visible and disconnects when the board closes or the page is hidden. While the first board is awaited (the first board arrived in about 0.5 s), the board shows the loading dots for up to 1 s, so a quick answer does not swap the list under the user (#358). If Adif has sent nothing after 1 s, the board shows today's Cercanías rows (timetable, GTFS-RT, `salidas`) and an Adif board that arrives later replaces them. Only if the hub fails or sends nothing within 4 s does the board add one line: "Long-distance trains unavailable right now." With no Cercanías rows to show (Joaquín Sorolla, or Nord late at night) the dots stay until the board arrives or the 4 s end, and the board never says End of service while Adif is pending (#340). A later stale board does not bring the dots back over rows already shown. After two quick reconnects the client keeps reporting an error but tries again every 30 s while the board is visible, so an open board recovers.
11. **Board Check.** The Adif board *is* the station screen, so it is the reference:
    - **Runtime.** At these two stations the board shows the Adif rows.
    - **Script.** `npm run check:board -- <stopId>` compares the app's own Cercanías board (timetable plus GTFS-RT, which every other station uses) with the Adif board and lists every difference: missing or extra trains, delay, platform, destination. That way the timetable path at the other stations is also checked against the real screen.
    - **Field test.** Compare both boards with the physical screens for 15 minutes.
12. **Sorolla station.** It gets a station marker that opens its board, at the basemap's station point (39.460045, -0.381206; Renfe's feed puts it 184 m away, so the map showed the station twice; the correction lives in `scripts/build_renfe_timetables.cjs`, #281), and it stays out of the planner and the Destination list (the rule for regional-only stations, ADR-0022 decision 11).
13. **No duplicates.** Adif lists each train once. On the fallback board, a Regional trip merged into a Cercanías twin (`24016|14410`) still shows once, as its C row.
14. **Badge.** A non-Cercanías row has a filled badge in its operator's colour (`company` from the hub) with the train name as plain text in the app font (#277). Renfe trains (AVE, Avlo, Avant, Euromed, Intercity, Regional) use `#5B064B`, Iryo `#E20613`, Ouigo `#E50A70`, all with white text (at least 4.5:1). Adif's codes `ICITY` and `REG` show as Intercity and Regional. An unknown operator keeps the grey badge with its product name. In the dark theme the purple badge has a thin light outline (box-shadow, so the size does not change). No logos or imitation of lettering. C rows keep their line colours.
15. **Rollout.** Built behind `?allTrains=1`, field-tested, then turned on by default, as with `?renfe=1`.
16. **Live mark.** An Adif row shows the live mark when `status` is `running`; a train that starts here (`class_stop: origin`) also needs a delay other than 0 or `announced: true`. Measured on the hub on 2026-12-22: Adif sends `running` for every train that starts at the station, even tomorrow's, so it proves nothing there; for `intermediate` stops it is `scheduled` until the train is under way and `running` after; `announced` is set only for trains the station is handling now. A row is also live when Renfe's own feeds track the train (`live` on the Cercanías rows, matched by commercial or technical number). The mark turns not-live 90 s after the last board, and the word "scheduled" shows exactly when the mark is not live.
17. **Operator block on the map (#282).** At Joaquín Sorolla only (marked by data: an all-trains station with no Cercanías line), the map shows from zoom 16.5 one block instead of the train icon: three tags stacked top to bottom (Renfe, Iryo, Ouigo) of equal width in the operator colours of decision 14 (read from `adifOperator.js`), white text in the app font, one white rim, and the station name to its right drawn in the same image. No logos. Below zoom 16.5 the train icon of #281 shows and the basemap prints the name as before. The two are separate layers split by `minzoom`/`maxzoom` at one constant (`OPERATOR_BLOCK_ZOOM`), because a zoom expression in a layer property only switches at a whole zoom. In the dark theme the basemap's own Sorolla label is left out from that zoom, so the name shows once; the light basemap prints no names, so the same image serves both themes (only text and halo colour differ). A tap on the block opens the board, the open station has a rounded outline around the block, and the block hides during a Journey and with `?allTrains=0` like the station.

## Consequences

- Every train at the two stations shows, with platform and delay where Adif has them, and no bundle grows.
- The source is unofficial. If Adif changes the protocol or blocks outside clients, the two boards drop back to Cercanías-only until the client is fixed.
- Each open board holds one WebSocket connection from the user's device to Adif, and our servers carry no load.
