# 18. MetroBus from the operator's web API, on demand, without routing

Date: 2026-12-14

## Status

Accepted for development. Shipping to production waits on permission from Met Go or ATMV (open point 1).

## Context

The user wants the yellow metropolitan buses (MetroBus, run by Met Go for ATMV) in the app with the same features as EMT, minus routing: stops on the map, a stop board with live times and a timetable fallback, a line view, nearby stops and search. Navigation comes later.

[The research](../research/metrobus-api.md) found no open MetroBus feed: the Generalitat's open GTFS excludes the ATMV concessions, and the NAP and ATMV sites list none. The operator's own website embeds a widget whose API (`https://api.softoursistemas.com/metrobus`) answers without a token and with `Access-Control-Allow-Origin: *`. It serves stops, lines, shapes, a stop timetable per day and live estimations per stop, and each estimation carries the bus's coordinates. Its per-line GPS endpoint (`/geoloc`) returned no vehicles. The GVA SUMA-T backend (Moverick) has live data too, but only for callers presenting that app's identity headers, so it is not used.

MetroBus has 1,142 stops and 102 lines over 6 concessions; 147 stops lie outside the app's map region, and 155 stops are the same physical stop as an EMT stop with the same code.

## Decisions

Each question below was raised in a grilling pass and answered with the recommended option.

1. **Source.** The Softour API, called directly from the web and Capacitor builds (it allows any origin), with a browser `User-Agent` where the platform lets us set one. No proxy, no token, no Moverick.
2. **Rate.** On-Demand Bus Fetching, as for EMT (ADR-0011): a stop's estimations only when its board is open or it spawns in a walk radius, never a network sweep. 20 s cache and in-flight deduplication per stop, and its own refusal tracker, so a MetroBus outage never reads as an EMT one.
3. **Stops, lines and shapes** are a snapshot taken by a script (`npm run fetch:metrobus`) into `src/data/metrobus/`, like the EMT stop and shape data. They are refetchable input (ADR-0003): rerun the script when the network changes. Stops outside the map region are dropped; a line is kept while any of its stops is inside.
4. **Timetables come from the API, not the bundle.** `/stops/code/{code}/times?date=YYYYMMDD` for today's Service Day, fetched with the board and kept in memory for that stop and day. Hours 24–29 belong to the Service Day (as in GTFS). `pickup_type` is ignored: the feed sets it to 1 at ordinary boarding stops. Bundling all 1,142 stop timetables would need a calendar the API does not publish.
5. **Live first, then timetable.** A MetroBus line with estimations shows live rows; a line without them shows its Scheduled Departures, shown exactly as EMT's timetable fill rows are: under the "Timetable · next 2 h" divider, with no per-row mark (changed in b49d350 to follow main's EMT design). When both calls fail, the board shows the same failure banner as EMT.
6. **Line names.** Estimations name lines with a suffix the line list may lack (`161A` against `161`). Match the exact short name first, then the name without its trailing letter; an estimation that matches no line is still shown under its own name.
7. **Stop identity.** A stop is its network plus its code. A MetroBus stop with the same code as an EMT stop and within 50 m of it is the same place: one marker, one board listing both networks' lines. The 50 m check guards against a code reused for a different place; today every shared code passes it.
8. **Brand.** One MetroBus yellow for every MetroBus line, badge, stop marker and line shape; the API's per-line colours are ignored, as EMT's are. A `MetrobusMark` like `EmtMark`, a yellow pill with dark text. Metro Line 1 is already `#FFD100`, so MetroBus lines are told apart by being drawn in the bus line style (as EMT lines are), not by hue alone. The exact yellow is tuned on the device.
9. **No routing.** MetroBus lines are not in the journey planner, and a stop served only by MetroBus has no "Get me here". At a stop shared with EMT, Get me here keeps planning with EMT and Metro only.
10. **No bus markers yet.** The EMT line view shows no live buses outside a Journey, so neither does MetroBus. The estimation coordinates are kept in the parsed data for the later navigation work.
11. **The website is the reference.** Nothing platform-specific: the same UI on the web, iOS and the Capacitor app.

## Consequences

- MetroBus works with no server change, and costs one request per open board every 20 s plus one timetable request per stop and day.
- If Softour changes or closes the API, MetroBus loses live times and timetables together; the board then says live data is down. Stops, lines and shapes still draw from the snapshot.
- Using an API without published terms is a risk. Before production, ask Met Go or ATMV for permission or an official feed (GTFS / GTFS-RT); if one appears, it replaces decisions 1 and 4.

## Open points

1. Permission from Met Go or ATMV.
2. Live coverage of concessions CV103, CV107 and CV109, unverified because they had no service at the time of testing.
3. The exact MetroBus yellow and the `MetrobusMark` text, checked by the user on the device.
