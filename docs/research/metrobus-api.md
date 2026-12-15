# MetroBus València data sources

Research date: 2026-12-14 (live calls 21:30–22:40, a Monday). Status: **verified live** for stops, lines, shapes, stop timetables and stop estimations; `/geoloc` answers but returns no vehicles.

MetroBus is the yellow metropolitan bus network of the Autoritat del Transport Metropolità de València (ATMV). Since 2024 it runs under the operator brand **Met Go** (`https://metgovalencia.com`, apps `com.softoursistemas.metgovalencia` and iOS `id6702027108`). The decisions taken from this research are in [ADR-0018](../adr/0018-metrobus-from-the-operator-web-api.md).

## Summary

| Source | What it gives | Access | Verdict |
|---|---|---|---|
| Softour Metrobus API (`api.softoursistemas.com/metrobus`) | stops, lines, shapes, stop timetables, live stop estimations with bus coordinates | **no token, no special header, `Access-Control-Allow-Origin: *`** | **use it** |
| Moverick API (`api.moverick.es`, behind GVA SUMA-T) | stops, real-time stop estimations, last bus positions | needs another app's identity headers (`X-Passenger-App-Code: vl`) | rejected |
| GVA open data `tra-hyr-atmv-horaris-i-rutes` (CC BY) | GTFS for intercity buses | open | **no MetroBus**: it excludes the ATMV concessions (checked `agency.csv`) |
| NAP (`nap.transportes.gob.es`) | national GTFS catalogue | not readable by our fetchers | no MetroBus entry found by web search; not checked by hand |
| ATMV site (`atmv.gva.es`) | no open-data or developer section | n/a | nothing usable |

## Softour Metrobus API

`metgovalencia.com` embeds `<iframe src="https://metrobus.softoursistemas.com/">`, an Angular/Ionic web app by Softour Sistemas (vendor of the Met Go apps). Its environment chunk sets `apiBaseUrl: "https://api.softoursistemas.com/metrobus"` and `apiBaseUrlOld: ".../metrobus/old"`. The widget attaches a Bearer token only when it holds one (anonymous devices register at `POST /anon-users`); **every read below worked without one**, from `curl` with a browser `User-Agent`. Responses carry `Access-Control-Allow-Origin: *`, so the web build and Capacitor can call it directly.

### Endpoints (all `GET` unless noted, relative to `/metrobus`)

| Purpose | Path | Verified | Size / latency |
|---|---|---|---|
| All lines | `/old/routes` | yes: 102 lines | 37 KB |
| All stops | `/old/stops` | yes: 1,142 stops | 180 KB |
| Stops of a line, one direction | `/routes/{route_id}/stops?direction=0\|1&concesion={concesion}` | yes | 11 KB (line 150) |
| Shape of a line, one direction | `/routes/{route_id}/shapes/?direction=0\|1&concesion={concesion}` | yes: GeoJSON `LineString` | 9.5 KB (line 150) |
| Lines serving a stop | `/stops/code/{stop_code}/routes` | yes | 3.5 KB |
| Stop timetable for a day | `/stops/code/{stop_code}/times?date=YYYYMMDD` (date is required) | yes | 62 KB at a busy stop; 70 ms at a small one, 5-8 s at the busiest (98 KB: 7.6 s, #203) |
| Live estimations at a stop | `/estimacion/ocupacion/{stop_code}` | yes | 4 KB, 175 ms |
| Live positions of a line | `/geoloc?etraLine={code}` | answers 200, but `vehicles: []` for route ids, short names, estimation names and concession ids, including lines with buses running | — |
| Nearby stops | `POST /stops/near`, `POST /stops/near/routes-short` | not called | — |

### Shapes of the data

**Line** (`/old/routes`): GTFS-like.
```json
{"route_id":"150","agency_id":"1","route_short_name":"150","route_long_name":"Aeroport - Manises - València",
 "route_type":3,"route_color":"25D5FF","route_text_color":"425563","concesion":"CV106"}
```
102 lines over 6 concessions: CV103 (30), CV106 (21), CV102 (18), CV107 (17), CV108 (10), CV109 (6). Each line has its own colour (green, red, cyan, black…); the API has no single brand colour.

**Stop** (`/old/stops`): `{"stop_id":"3997","stop_code":"3997","stop_name":"Mas del Jutge - Carnissers","stop_lat":39.439348,"stop_lon":-0.499935}`. 147 of the 1,142 stops lie outside the app's map region (`src/data/map_region.json`); the network spans lat 39.23–39.82, lon −0.94 to −0.20.

**Stop timetable** (`/times?date=`): an object keyed by hour, `"05"` to `"29"`: hours past 23 belong to the same Service Day, as in GTFS. Each entry:
```json
{"minute":"18","route_short_name":"150","direction":"València","route_color":"25D5FF",
 "pickup_type":1,"drop_off_type":0,"direction_id":0,"stop_headsign":"València","isLastStop":false}
```
`pickup_type` is 1 on all 290 entries at stop 760, a normal boarding stop, so it does not mean "no pickup" here and must be ignored. Whole minutes only.

**Estimation** (`/estimacion/ocupacion/{code}`): one entry per line, buses in order.
```json
{"line":"170B","route":"València","estimations":[
  {"vehicleId":6318,"minutesToArrival":1,"ocupacion":"BAJA",
   "almex":{"bus":"6318","latitude":"39.467492","longitude":"-0.393229",
            "trip-id":"5-Inv L-J_170B_0_231_Lunes a Viernes Septiembre a Mayo2150_1",
            "position":31,"seats":81,"passengers":4,"DestStopName":"Cid - Aiora"}}]}
```
- `minutesToArrival` is a whole-minute countdown; `0` means arriving.
- `almex` can be missing: then there is a time but no position (seen on a `0`-minute bus).
- `almex.latitude/longitude` (strings) give the bus's live position, so a stop's estimation also places its approaching buses on the map.
- `ocupacion` is an occupancy level (`BAJA` seen).
- **Line names differ from `/old/routes`**: the estimation says `161A` where the line list has `161` (and `161C`, `161N`). Match exactly first, then by the name without its trailing letter.

### Coverage seen live (Monday 22:00–22:40)

| Concession | Stop tested | Live estimations |
|---|---|---|
| CV106 | 3075, 760 | yes, with positions |
| CV102 | 3472 | yes, with positions |
| CV108 | 3110 | yes, with positions |
| CV103, CV107, CV109 | 3550, 3288, 3968 | empty, **but their timetables end at 20:00–21:59**, so no bus was due |

Live coverage of CV103, CV107 and CV109 is therefore still unverified; check during the day.

### Stop codes shared with EMT

156 MetroBus stop codes are also EMT stop codes, and all of them are the same physical stop (within 50 m): inside the city MetroBus uses EMT's stop numbering. One of them (2164) differs only in name (MetroBus "Ctra del Riu 552", EMT "Càmping València Saler"), about 5 m apart: one place with two names. A stop's identity must therefore be its network plus code, and shared stops are one place served by both networks.

## Open points

1. **Permission.** Met Go/Softour publish no terms for this API. Ask Met Go or ATMV for permission or an official feed before shipping to production.
2. **Live coverage** of CV103, CV107, CV109 in daytime.
3. **`/geoloc`**: find whether any code returns vehicles in daytime. Not needed: estimations already carry positions.
4. **NAP**: a manual look at the catalogue for an official MetroBus GTFS.

## Sources

- Operator site: https://metgovalencia.com/ (iframe to `https://metrobus.softoursistemas.com/`)
- GVA SUMA-T web app: https://sumat.gva.es/ (`env-config.js` sets `API_HOST=https://api.moverick.es`)
- GVA open data: https://dadesobertes.gva.es/dataset/tra-hyr-atmv-horaris-i-rutes
- News on SUMA-T and the fleet (116 → 192 vehicles, stops with real-time panels): https://www.elperiodic.com/pvalencia/valencia-reune-todo-transporte-nueva-permite-hacer-gran-funcion-llegara_1092854
