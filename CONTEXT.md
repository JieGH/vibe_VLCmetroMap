# Metrovalencia Real-Time Transit Map

Real-time tracking and interactive transit visualization for the Metrovalencia railway network in Valencia, Spain.

## Language

### Network Infrastructure

**Line**:
A numbered transit corridor (metro or tram) characterized by an official brand color, set of stations, and geometric alignment.
_Avoid_: Route, branch, service line

**Station**:
A passenger transit stop along one or more Lines with geographical coordinates and platform designations.
_Avoid_: Stop, parada, depot, terminal (when referring generically to stops)

**Track Geometry**:
The geographic polyline (GeoJSON LineString) representing the physical rail alignment traversed by vehicles on a Line.
_Avoid_: Shape, track path, railway vector

### Operations & Tracking

**Vehicle**:
An active transit carriage (train or tram) moving along a Line's track geometry with a known or calculated position.
_Avoid_: Unit, engine, car

**Arrival**:
A calculated or live prediction of a Vehicle reaching a specific Station, with estimated countdown time and headsign.
_Avoid_: ETA, incoming train, arrival forecast

**Scheduled Departure**:
A time a Line is timetabled to leave a Station, taken from the GTFS Feed. Never live and never a prediction: it says what should run, not what is running. EMT Bus Stops have them too, from the EMT GTFS Feed. Kept apart from Arrival so a reader always knows which of the two a time is.
_Avoid_: Timetabled arrival, planned time, static arrival

**Feed Down**:
The state of an open list of one network (a Station board, a bus stop board, a Renfe board, or one card at a pin) that has no live times. On Metro, EMT and MetroBus that is whatever the reason: no answer, an error, or an answer without vehicles; every time in it is a Scheduled Departure of the next 2 hours, counted down like an Arrival, with a calendar sign (none in the two-column "All" view), under a line that follows the latest answer: "Feed is down" after no answer or an error, "No live trains" or "No live buses" after an empty answer, "You're offline" without a connection. On Renfe it is only no answer, an error or no connection, from every source the list uses (Departures: the GTFS-RT pair and `salidas`; Arrivals: GTFS-RT), and the board keeps its scheduled clock times without delays. At Nord and Joaquín Sorolla there is no line while the Adif rows show. A list enters it after one try, then retries 3 times 3 s apart, then once a minute; a refusal (429, block, backoff) and being offline get no quick retries. It ends with the first answer with live times. Live and timetable times of one network are never mixed in it (ADR-0038); at a Shared Stop one network can be in it beside the live rows of the other, and the line names it (ADR-0039). An empty answer once the timetable says service is over is End of service, not Feed Down. A line that EMT reports as diverted at a stop is not Feed Down: its timetable times carry a question mark instead of the calendar sign.
_Avoid_: Fallback mode, offline mode, stale mode

**Station Timetable**:
Every Scheduled Departure at one Station over one Service Day, across all its Lines, in time order. Belongs to the Station, not to a Vehicle: the app never shows one train's run. The user can narrow it to a single Line, never to a chosen subset. An EMT Bus Stop has the same list, called a **Stop Timetable**. A Cercanias Renfe Station has one too, without Regional trips (ADR-0021). On the train boards it also lists the Train Arrivals, one list at a time; at Nord and Joaquín Sorolla it has Renfe's long-distance trains, and Sorolla has no other. There the user narrows it to one Line or one Product (ADR-0032). On these boards one row of buttons moves in the list: first departures, now, last departures, and a calendar with the day shown, for the day and hour (#524); the airport's timetable keeps a Now button and hour steps.
_Avoid_: Train timetable, schedule, horario, bus timetable

**Service Day**:
One operating day of the network, from its first train to its last, which may run past midnight. A train at 01:30 after Friday night belongs to Friday's Service Day, so "last train" means the last of that Service Day, not the last before 00:00. Follows the GTFS Feed, which states such times as 25:30 rather than 01:30.
_Avoid_: Calendar day, date, night

**Arrival Memory**:
The client-side cache and countdown state tracking predicted vehicle arrivals at each Station across navigation sessions without redundant network fetches.
_Avoid_: Local storage cache, arrival buffer

**Target Arrival Timestamp**:
The absolute wall-clock epoch timestamp (`fetchedAt + seconds * 1000`) when a vehicle is predicted to reach a Station. Enables autonomous client-side countdowns without calling the API.
_Avoid_: Due date, deadline, scheduled epoch

**Rate Budget**:
The restraint the app keeps on requests to FGV's live feed, managed by client-side TTL caching, request deduplication, a bounded number of requests in flight at once (8 on the web build behind the local server's shared cache, 4 on the Capacitor apps), and cooldown throttling. FGV has shown no rate limit (ADR-0005), so the budget is courtesy and headroom rather than a known ceiling; a hung request spends one hedged duplicate from it on the local server, or one retry on the native apps, which call FGV directly (ADR-0006); for every caller but an open Station board, a metro card and the map's request for the selected Station, a 5xx answer or a failed connection spends one retry after 2 s, and an open Station board asks a failed Station around it again every 15 s, once a minute after three failures (ADR-0005). The open Station itself, and each metro card at a pin, tries once, retries 3 times 3 s apart, then tries once a minute, and the map's request for the selected Station also makes one try (ADR-0038). An open Station panel, Dashboard, bus stop or Renfe board starts no new round while the page is hidden (a Dashboard sweep already running finishes) and runs one round when it shows again, unless its last round is younger than its refresh period (#341).
_Avoid_: Request ceiling, throttle counter

**Timetable Walk**:
The method of calculating a Vehicle's coordinate and heading: step back along the Station Chain from the Station it is due at, spending each Segment Interval in turn, until its time remaining ($T$) is used up. Replaced Kinematic Track Projection, which multiplied $T$ by a single Commercial Speed and so placed every Vehicle about 40% too far back. See ADR-0001.
_Avoid_: Kinematic track projection, coordinate mapping, vector estimation

**Station Chain**:
The Stations of one Line in track order, the sequence a Timetable Walk steps through. Holds only Stations that actually lie on that Line's Track Geometry — see Off-Track Station. A Line with a Return Track has one per direction, because the Stations it calls at differ.
_Avoid_: Stop list, route order

**Segment Interval**:
Median seconds from arriving at one Station to arriving at the next, distilled from the GTFS Feed into `segment_times.json`. Includes the Station Dwell at the origin.
_Avoid_: Segment time, run time, leg duration

**Station Dwell**:
The stationary duration a Vehicle remains paused at a Station platform before proceeding downstream. Carved out of the Segment Interval, since the GTFS Feed records arrival and departure as the same instant and so states no dwell of its own.
_Avoid_: Stop pause, platform wait

**Commercial Speed**:
A Line's median observed speed. Never used to place a Vehicle except where no Segment Interval covers a pair of Stations — that is ADR-0001, and it stands. It is, separately, the conversion from seconds of doubt to metres in Position Uncertainty, which is a measure of a position rather than a position, so a Line's speed is exactly the right scale for it.
_Avoid_: Max speed, cruise velocity

**Sighting**:
One prediction of one Vehicle at one Station. The same Vehicle is routinely sighted at several Stations at once; each is an independent constraint on where it is, and the nearest in time anchors the Timetable Walk because walk error grows with $T$.
_Avoid_: Observation, ping, report

**Propagation Lag**:
A fixed per-mode offset, in seconds, between the Target Arrival Timestamp the feed implies (response time + seconds) and the vehicle's true position in reality. Observed empirically (2026-09-09): metro lines run 15 s behind, tram lines run 10 s behind — measured on 4 and 6 and applied to all four tram Lines (4, 6, 8, 10). Applied by subtracting the lag from the Target Arrival Timestamp at fetch time so the Timetable Walk starts from the corrected epoch rather than the lagged one. Not a function of network age or Position Uncertainty — it is a systematic bias in the upstream data feed.
_Avoid_: Display delay, clock offset, Position Uncertainty (which is a walk-error term, not a feed-bias term)

**Position Uncertainty**:
Metres of doubt around a walked position. Two terms, both seconds of doubt converted at the Line's Commercial Speed: √(segments walked) × 30 s, because the GTFS Feed states every time to a whole minute so each Segment Interval carries ±30 s; plus a quarter-second per second unheard beyond one Network Sync interval, for the Vehicle drifting from what the API predicted. The first term is measured from the feed; the second is calibrated, not measured, and awaits the live watch in issue #4. Not a function of age alone — a Target Arrival Timestamp is absolute, so a prediction sitting in memory keeps counting down correctly.
_Avoid_: Error, margin, tolerance, accuracy

**Position Confidence**:
The scale a live Vehicle's marker is drawn at. A walked position runs from 1 down to 0.45 as Position Uncertainty goes from 200 m to 1 km; Dead Reckoning sits below all of it at 0.35. Two floors rather than one, because they are two different claims: however long the walk, it still rests on a prediction the API made. Floored rather than taken to zero — a Vehicle whose position is a guess must read as uncertain, not absent. Simulated Trains are excluded: hollow and dashed is a different claim, not a fainter one. The CSS opacity a marker is finally drawn with keeps its own name at the render boundary; "faint" and "fades" describe what the reader sees, but the quantity is this.
_Avoid_: Opacity, alpha, staleness

**Dead Reckoning**:
Placing a Vehicle past a spent countdown, once its Target Arrival Timestamp and Station Dwell have passed and the Timetable Walk has no prediction left to spend. The Vehicle is held at that platform rather than walked on: real dwells run far past the modelled one, so walking it out only drew it down the line for the next prediction to pull back. The sharpest loss of Position Confidence there is, and unrelated to age: a prediction fetched a second ago can already be in it. Sitting out a Station Dwell at the Station it was reported for is *not* this — that Vehicle is where the API said it would be.
_Avoid_: Extrapolation, coasting, projection

**Off-Track Station**:
A Station a Line serves that its Track Geometry cannot reach, because the geometry omits a branch — Lines 5 and 7 both run north to Machado, 2 km off their polylines. Held out of the Station Chain, since projecting it onto the nearest point of the wrong track corrupts every position computed through it. See ADR-0002.
_Avoid_: Missing station, unmatched stop

**Return Track**:
The Track Geometry a Line's Vehicles take back along a one-way section, where it differs from the way out. Lines 4 and 6 go out down the beach (Platja Malva-rosa, Platja les Arenes) and come back by Dr. Lluch and Cabanyal. Built from OSM, oriented like the outbound polyline so that going back is still decreasing track distance, and not drawn on the map. A Line without one has a single Track Geometry and a single Station Chain for both directions. See ADR-0007.
_Avoid_: Reverse track, west leg, second line

**Contradicting Sighting**:
A Sighting whose countdown puts a Station out of the order the Vehicle travels the Station Chain, such as FGV stating La Cadena before Beteró for a tram that reaches Beteró first. Dropped before the Vehicle is anchored or its direction voted on, keeping the largest consistent set, with ties broken by fit to the Segment Intervals. It is FGV's figure that is wrong, not the Station Chain.
_Avoid_: Bad sighting, outlier, misordered Station

**Simulated Train**:
A Vehicle generated from a headway guess for a Line with no live Arrivals. Never a reported train, and drawn hollow and dashed so it cannot be mistaken for one.
_Avoid_: Mock vehicle, fake train, ghost train

**Strategic Hub**:
One of a fixed 4-Station boot set, queried automatically when the map opens, as the first Stations of the first Network Sync: the Stations that together reach the most Lines, then the most live Vehicles, as measured by `npm run sweep`. Chosen for Lines rather than Vehicles because they are the whole map for the first few seconds, and a Line with no live Vehicle is drawn only with Simulated Trains. Also the first four Major Stations, so the Network Sync dispatches them first and the map has its whole-network picture as early as possible.
_Avoid_: Boot station, seed station

**Major Station**:
One of the fixed list a Network Sync fetches, chosen by measured coverage: the set of Stations that together see the most live Vehicles due within 20 minutes, across several sweeps (`npm run sweep`). Not chosen by how many Lines a Station serves — FGV answers each Station with at most 8 trains across all its Lines, so a busy interchange hears only one or two per Line (ADR-0005).
_Avoid_: Interchange, key station, hub (ambiguous with Strategic Hub)

**Network Sync**:
A sweep that fetches live Arrivals for every Major Station, Hubs first, a bounded number at a time, subject to the same Arrival Memory pause as any other fetch, building a fuller picture of Vehicle positions than the Strategic Hubs give at boot. Runs every two minutes while the map is visible, because Arrivals age out after about 18 minutes and without it the whole network decays into Simulated Trains.
_Avoid_: Refresh all, sync all, update all stations

### The Viewer

**User Location**:
The device's own geographic fix, read on demand when the viewer asks to be located. Deliberately not a "position": Position is spent on Vehicles in this glossary — see Position Uncertainty and Position Confidence — and one word doing both jobs would leave every mention of it ambiguous. A reading taken from the device, never an estimate this app computes.
_Avoid_: User position, current position, GPS position, my location

**Location Accuracy**:
Metres of doubt the device itself reports around a User Location. Stated by the operating system rather than derived, which is exactly what separates it from Position Uncertainty — a quantity this app computes from the Timetable Walk. The two measure different things and are never compared or combined.
_Avoid_: Position uncertainty, GPS error, precision, margin

**Nearest Station**:
The Station lying the smallest straight-line distance from a User Location. Straight-line rather than along the network, because a viewer walks to a Station rather than riding to it. Undefined beyond a threshold distance: away from the network there is no nearest Station worth naming, only a far one.
_Avoid_: Closest stop, local station, nearest stop, my station

**Auto-locate**:
Taking a User Location at launch, and on a native resume after 5 minutes hidden, without being asked. It runs only where permission is already granted, with one system prompt for life on native and none on the web, and it yields to anything the viewer does first. Silent when it fails. See ADR-0008.
_Avoid_: Autolocate, background location, geofencing

**Device Heading**:
The compass direction the top of the screen points to, as the phone reports it. It says where the viewer faces, not where they are going, and is known while standing still.
_Avoid_: Bearing, course, direction of travel, direction (that is a Line's)

**Heading-up**:
The state in which the map follows the User Location and turns so that the Device Heading is at the top of the screen. The opposite is north up. The map stays flat in both (ADR-0036).
_Avoid_: Compass mode, navigation mode, 3D view

### Data Sources

**GTFS Feed**:
Official General Transit Feed Specification dataset providing scheduled trips, calendar dates, stop times, and station positions. Refetched rather than committed (`npm run fetch:gtfs`), because a feed carries a service calendar that expires — a lapsed one lists no trips for today. See ADR-0003.
_Avoid_: Timetable dump, static schedule

**OSM Rail Geometry**:
Geospatial railway alignment data extracted from OpenStreetMap via Overpass API queries.
_Avoid_: Map extract, raw coordinates

### Build & Platforms

**iOS Sync**:
The synchronization of compiled web distribution assets (`dist/`) into the native Capacitor iOS container (`ios/App/App/public`). Configured as an automatic `postbuild` lifecycle step so every local production build (`npm run build`) automatically updates the native iOS app bundle without a separate manual step. Skipped on CI build hosts (`CI=true`, e.g. Netlify) since those environments deploy the web build only and have no iOS toolchain to sync into.
_Avoid_: Manual sync, Xcode copy

**Capacitor Sync**:
The synchronization of compiled web distribution assets (`dist/`) into the Capacitor container (`android/app/src/main/assets/public`), triggered on demand via `npm run capacitor:sync` (`npm run build && npx cap sync android`) before building the APK (`npm run apk`) or running from Android Studio.
_Avoid_: Manual copy, Android Sync

**Test & Sync Protocol**:
The required completion protocol whenever an agent finishes changes: run tests, execute an **iOS Sync** via `npm run build`, and declare `test done` to the user. The user then launches or updates the native app on their physical phone using Xcode's Run (Play) button.
_Avoid_: Incomplete handoff, unsynced iOS build

### Multimodal Network & Bus Integration (EMT)

**EMT Bus Stop**:
A municipal surface transit stop in EMT València's 1,166-stop network, distinct from a Metrovalencia rail Station. Identified by a unique numeric `stopId` / `parada`.
_Avoid_: Metro station, rail stop, depot

**EMT SAE Feed**:
The open real-time arrival estimation service operated by EMT València (`getSAE`), returning XML predictions of incoming buses per stop. Requires a browser `User-Agent` header; CLI user-agents receive decoy errors. See ADR-0011.
_Avoid_: FGV feed, metro API, timetable scraper

**On-Demand Bus Fetching**:
Fetching live bus predictions strictly upon direct user selection of a bus stop, station feeder, or pin drop within range, rather than continuously polling the city's 1,166 stops. Protects the device battery and network rate budget.
_Avoid_: Network sync, bus polling, bulk sync

**Train-First Asynchronous Loading**:
The UX pattern where high-confidence train arrivals render with zero latency (from client Arrival Memory), followed by an asynchronous background fetch for connecting EMT bus arrivals, which pop in seamlessly when ready.
_Avoid_: Synchronous blocking wait, all-or-nothing render

**Spawn Radius (3-min Walk)**:
The spatial threshold (Metro stations within 450 m, EMT bus stops within 300 m) around a dropped pin or User Location within which multimodal transit stops spawn into the "Where you're at" sheet.
_Avoid_: Buffer zone, catchment area, 1km radius

**Bus GPS Stream**:
Municipal ArcGIS MapServer Layer 384 (`Seguimiento_EMT`) broadcasting live coordinates for all active buses in the city in a single periodic query (~130ms). Buses are positioned directly from this fix rather than walked along timetables.
_Avoid_: Bus timetable walk, GTFS bus estimate

### Metropolitan Buses (MetroBus)

**MetroBus**:
The yellow metropolitan bus network of ATMV, run by Met Go: 102 lines over 6 concessions linking Valencia with its metropolitan towns. Shown with the same features as EMT (ADR-0018), and planned in Journeys (ADR-0019). Written as one word.
_Avoid_: Metro bus, Met Go (the operator brand), interurban bus, EMT

**MetroBus Stop**:
A stop of the MetroBus network, identified by its network and numeric code. Inside the city most share an EMT Bus Stop's code and place; such a **Shared Stop** is one place with one board listing both networks' lines.
_Avoid_: Metro station, EMT stop (unless it is shared)

**MetroBus Estimation**:
One live prediction from the operator's API for one bus at one MetroBus Stop: line, whole minutes to arrival, and usually the bus's coordinates. Fetched On Demand, like the EMT SAE Feed. The stop timetable beside it loads from the same API with a 20 s timeout (busy stops answer in 5-8 s); live rows do not wait for it. The app also bundles a timetable built from one week (15–21 Dec 2026), shown at once until the API answer replaces it.
_Avoid_: GPS stream, MetroBus GPS, ETA

### Renfe Trains

**Renfe Station**:
A stop of Renfe Cercanias Valencia (nucleo 40: lines C1, C2, C3, C5, C6) or a stop that regional trains serve inside the same bounding box, keyed `renfe:<stop_id>` (ADR-0020). Built by `scripts/build_renfe_timetables.cjs` into `src/data/renfe/`. A Renfe Station is not a Metro Station, even when the two stand side by side. On the map every Renfe Station has one icon: a red front-view train on a white rounded square (`RenfeMark` in panels), and the basemap's own train icon is not drawn for it (#281). Joaquín Sorolla stands at the basemap's station point, not at Renfe's feed point 184 m away. From zoom 16.5 (`OPERATOR_BLOCK_ZOOM`) Joaquín Sorolla shows an **Operator Block** instead of the train icon: the Renfe, Iryo and Ouigo names stacked in that order, white text on the board colours (`adifOperator.js`), with the station name to its right. Below that zoom it shows the train icon; never both. Tapping the block opens the board, and an outline around it marks the open station (#282). Only a Renfe Station that a Cercanias line serves can be a Destination; the regional-only ones (no line) cannot (ADR-0022).
_Avoid_: Train stop, Cercanias station (it may be regional-only), Metro station

**Renfe Train**:
One Renfe Cercanias or regional (Media Distancia) train in service. It shows on the map from the GTFS-RT feed (real GPS fixes, polled every 30 s) in its line colour, and on the boards as a Scheduled Departure plus its live delay (worked out from the predicted arrival, else the `salidas` real time). Not a Vehicle of the Metro and not a Simulated Train.
_Avoid_: Cercanias vehicle, Renfe bus, Vehicle

**All-trains Board**:
The board of València Estació del Nord (`65000`) and Joaquín Sorolla (`03216`, Adif code `3216`). It lists every departure and every Train Arrival from Adif's station-screen hub (`info.adif.es`), which the user's device reads directly: Cercanías plus the long-distance **Products** (AVE, Avlo, Avant, Euromed, Intercity, Regional) and the Iryo and Ouigo trains, each of the non-Cercanías ones with a badge in its operator's colour (Renfe purple, Iryo red, Ouigo pink) and the train name in the app font, never a logo. If the hub fails, it falls back to the Cercanías board plus Renfe's bundled long-distance trains, without Iryo and Ouigo (ADR-0024, ADR-0032). A row has the live mark only when Adif or Renfe's feeds show the train is under way, not merely because Adif lists it as running. Long-distance trains appear only on these two boards, never on the map or in a Journey.
_Avoid_: Long-distance board, AVE board, station screen (that is the physical board it mirrors)

**Cancelled Train**:
A train that its operator says will not run today. It keeps its place on the board until its scheduled time, marked "Cancelled", and no Journey uses it. A train that only disappears from a list is not a Cancelled Train (ADR-0025).
_Avoid_: Suppressed train, missing train, removed train

**Service Note**:
A text the station operator (Adif) sends with one train on an All-trains Board, such as "Por carretera desde Xátiva" when the trip runs by road. Shown in the operator's own words (ADR-0025).
_Avoid_: Observation, alert, incident (those are about a station or a whole line)

**Train Arrival**:
A train that stops at a Renfe Station and did not start there, listed under its origin with the time it comes in, also when it goes on afterwards. On the Renfe boards it comes from the bundled timetable, on the All-trains Boards from Adif (ADR-0032). The Flight Board has the same list for Flights.
_Avoid_: Arrival alone (that is the prediction of a Metro Vehicle or bus reaching a Station), terminating train

**Scheduled Arrival**:
The time a Train Arrival or a Flight is planned to come in, from the operator's timetable. The counterpart of a Scheduled Departure, and like it never live. Only the Renfe boards and the Flight Board have them (ADR-0032).
_Avoid_: ETA, expected time (that is the live one)

**Board Check**:
How the app's own Cercanías board (timetable plus GTFS-RT) is compared with the Adif board, which is the station screen's data: the `check:board` script and the field test (ADR-0024).
_Avoid_: Validation, verification board

**Connecting Trains**:
The section of a Metro station board that lists Renfe Trains from Renfe Stations within the Metro walk radius (450 m, `src/utils/walkRadius.js`), as ConnectingBusSection does for buses.
It also fills the station sheet's **Train tab** (ADR-0021), which appears only when the list is not empty; a card opens its Renfe Station board.
_Avoid_: Renfe board, transfer list

### Layout

**Card**:
A surface in front of the map that holds content to read: a Side Panel, a bottom sheet, a dialog, a notice (ADR-0035).
_Avoid_: Panel (as a name for the layer), tile

**Floating Control**:
A button or group of buttons that lies directly on the map: the top bar, search, locate, zoom, north. The front layer, with an outline (ADR-0035).
_Avoid_: Widget, overlay, FAB

**Side Panel**:
The panel on the right that shows a board, "Todo", a Journey or the service status on a window 820 px wide or more, and on a Sideways Phone. An expanded board is at most 35rem wide (560 px at Font size M). What floats over the map, the locate button and the zoom buttons, stands beside it by measuring it (ADR-0031).
_Avoid_: Sidebar, drawer, sheet (the sheet is the bottom panel of an upright phone)

**Bottom Sheet**:
The panel at the bottom of an upright phone that shows what the Side Panel shows elsewhere. It ends on the screen edge, with no map below it, and its lists keep the safe area free after the last row.
_Avoid_: Floating card, drawer

**Back**:
The Android Back button or gesture. One press closes the layer on top, one step at a time, and always does something the user can see. With nothing open it leaves: the app goes to the background, the website goes to the page before (ADR-0009, addendum of 2026-12-29).
_Avoid_: Escape (the keyboard key on a computer), the back arrow inside a panel

**Sideways Phone**:
A window from 769 px wide and at most 500 px high. Its Side Panel starts at the top beside the top bar, takes the width that is left (at most 400 px) and stays clear of the notch (ADR-0031).
_Avoid_: Landscape, horizontal mode

### Service Status

**Operator Notice**:
A message an operator publishes about its own service: an incident, a change (works, detour, closed stop; a detour for now is worded "Diversion"), an accessibility fault or plain information. It is about lines, stations or a whole network, never about one train (a notice about one train is information and stays folded). Its kind, lines and dates are shown in the user's language, its text in the operator's words (ADR-0026).
_Avoid_: Alert, avís, Service Note (that is a text about one train)

**Network Status**:
The state of one network, shown in the Service Status sheet that a Board Status Button opens, worked out from its Operator Notices in force: Disrupted, New changes, Active notices, Normal or No data. There are five networks: Metrovalencia (metro and tram together), EMT, MetroBus, Renfe and the Airport (Aena's notices and the cancelled or diverted flights of today). The Airport tab is hidden while the Flight Board is switched off. No data means the operator could not be read; it never means Normal.
_Avoid_: Service level, traffic light, Network Sync

**Notice Line**:
The one line on the Line Card or a Journey that says which Operator Notice applies to the day, the lines or the stop shown there. It opens in place to the full notice. Where nothing applies there is none. Station, stop and airport boards have the Board Status Button instead (ADR-0037).
_Avoid_: Banner, alert, warning

**Board Status Button**:
The button at the right of a board's tabs that opens the Service Status sheet at the board's own network. Its word and colour are about the notices that count on this board, not about the whole network: on the Now tab all of today, on the Timetable tab the day shown. With none it says "Status" and has no colour, which does not mean Normal (ADR-0037).
_Avoid_: Notice block (its name before ADR-0037), network button, alert button

**Line Mark**:
The small sign on a line's badge that says a current Operator Notice is about that line. It is about the line, never about the stop where it is seen.
_Avoid_: Status dot, badge (that is the line's own sign)

**Direct Read**:
The app reading an operator's notices or the airport's Timetable itself, because our own server does not answer. Only then, and only in the native apps (ADR-0040). The live arrivals the app always asks the operators for are not Direct Reads.
_Avoid_: Emergency mode, offline mode, bypass

**Line Card**:
The card of one bus line, opened from its badge on a stop board: name, how often it runs, its buses and stops.
_Avoid_: Line inspector, ribbon

**All-night Service**:
A night in which the operator announces that lines run without a stop between two Service Days. It belongs to the first of the two: the night after 31 December is of 31 December.
_Avoid_: 24-hour service, night bus (an EMT night line runs every night)

### Usage

**Usage Log**:
The stored list of what people did in the app, one event per line, without IP address or exact position, kept for 90 days (ADR-0029).
_Avoid_: Telemetry log, `feedback.log.jsonl` (a local development file, not user feedback)

**Session**:
One stretch of use of the app, ending after 30 minutes without an event. It is not a person: the same person tomorrow is a new Session (ADR-0029).
_Avoid_: User, visitor

**Unmet Need**:
A moment when someone asked the app for something and it had no answer, such as "No journey found" or a search without results (ADR-0029).
_Avoid_: Error, incident

### Speed

**Map Usable**:
The moment after opening the app when the splash is gone and the Stations can be seen and tapped. The street map behind them may still be filling in.
_Avoid_: Loaded, ready, first live Vehicle (Vehicles show only after a selection)

**Map Complete**:
The moment after opening the app when the street map in view has also finished drawing.
_Avoid_: Fully loaded, idle

**Empty Map**:
A part of the map on screen that shows neither the street map nor the Region Picture, because its data is not ready yet.
_Avoid_: Loading, white tiles, blank

**Map Ground**:
The colour of the land on the street map, the layer furthest back. Cards and Floating Controls must stand out from it (ADR-0035).
_Avoid_: Background, canvas

**Region Picture**:
The rough picture of the whole region, without names, Lines or stops, that lies under the street map and shows until the sharp map is ready (ADR-0034).
_Avoid_: Preview, placeholder, thumbnail

**Tap to Arrivals**:
The time from tapping a Station to its first live arrival. It includes the operator's own answer time, which the app cannot shorten.
_Avoid_: Response time, sheet open time

### Journey Planning

**Journey**:
One way to get from an Origin to a Destination, leaving now: a chain of Legs with a departure and an arrival time. Uses Metro, EMT buses, MetroBus and walking (ADR-0019).
_Avoid_: Route (that is a Line), trip, itinerary, directions

**Journey Option**:
One Journey among the several offered for the same Origin and Destination, for the user to compare and pick. Ordered by score: the arrival plus what Transfers, waiting and walking cost.
_Avoid_: Route option, suggestion, result

**Leg**:
One part of a Journey. A **Walk Leg** is on foot. A **Ride Leg** is aboard one Line from a boarding stop to an alighting stop. When two Lines serve the same pair of stops in the same direction, they form a single Ride Leg. A Ride Leg can be a **Renfe Ride Leg** (a Cercanías train, keyed `renfe:<stop_id>`, on by default, off with `?renfeRoute=0`, ADR-0022): it is never merged with the Metro Station beside it, so changing between them is a Walk Leg.
_Avoid_: Segment (that is between two adjacent Stations), step, section

**Transfer**:
Leaving one Ride Leg and boarding the next, possibly across modes (Metro to bus), with a Walk Leg between them when the stops differ. A Journey has at most two.
_Avoid_: Change, connection, interchange

**Live Journey**:
A Journey that keeps itself current while the user looks at it: the walk is re-timed from each new User Location at the user's own measured walking pace, and Ride Legs from live Arrivals at their boarding stops. Ends when its sheet closes; one that is on a trip comes back after a restart of the app (ADR-0012). Not navigation, but on a trip it infers boarding and alighting from the User Location (good fixes moving along the Ride Leg's Line, or on it at its second stop or further, whatever the timetable says; or at its get-off stop) and falls back to the timetable when there is no good fix.
_Avoid_: Trip mode, GO mode, navigation

**Catchable Departure**:
A departure the user can still reach on foot, counting the platform time, from where they are now and at their own walking pace. A Journey always plans on the first Catchable Departure; earlier ones are shown as missed.
_Avoid_: Next departure (it may be uncatchable), connection

**Origin**:
Where a Journey starts: always the User Location.
_Avoid_: Start point, from, departure point

**Destination**:
Where a Journey ends: a Station (Metro, or Renfe when the Renfe routing switch is on), an EMT Bus Stop, a MetroBus Stop, a dropped pin, or a geocoded street address or a named landmark within 1 km of any of them (ADR-0015, ADR-0016, ADR-0019).
_Avoid_: Place, target

**Journey Overlay**:
The focused map state for one opened Journey: its Ride Legs, dashed Walk Legs, route stop markers, a step-framed camera and, when the bus marker is on, the one bus being waited for, with unrelated network layers hidden. It shows no live Vehicles of its Lines: they are hidden. The one exception is the **waited-for Renfe train** (off with `?renfeRoute=0`, #238): while the user previews, walks to or waits for a Renfe Ride Leg, the Renfe Train of that leg's departure (matched by train number from the 30 s GTFS-RT feed) is drawn as a train marker; with no live match there is none, and there is no timetable fallback. It goes once the user is on the train. On a trip, a Walk Leg already walked is not drawn. Never implies turn-by-turn guidance.
_Avoid_: Navigation map, route preview, GO map

**Bus marker**:
The one bus the Journey Overlay shows while the user previews, walks to or waits for a bus Ride Leg: a numbered disc with one label ("source · minutes") and an approach line to the boarding stop. Placed by the best source there is (GPS, arrival, last arrival, timetable) and says which; gone once the user is on the bus. The Renfe equivalent is the waited-for Renfe train of the Journey Overlay, a real GPS fix with no estimate. A position, not a Vehicle: it follows the Journey's departure (the one the Board card shows, earlier or later than the last followed) and never moves backwards. See ADR-0017.
_Avoid_: Live bus, tracker

**Route reveal**:
A 400 ms comet that runs from the Origin to the Destination over the Journey Overlay when a Journey first opens in the detail view, after a 200 ms camera zoom, then hands over to the real layers. It plays once per Origin, Destination and Journey id, and not in On trip or with reduced motion. If it fails, the Journey Overlay draws as before.
_Avoid_: Route animation, intro

### Workspace & Repository Heritage

**Variant A Prototype**:
The calibrated multimodal UX developed and fine-tuned by the user at commit `465201e` on branch `prototype/bus-roadmap` in repository `/Users/peterab/Documents/GitHub/vib_bus_prototype` (viewable at `http://localhost:5174/?variant=A`). Benchmark design for dedicated bus stop boards, 2-column stacked map bubbles, yellow selected station rim, and clean Metro-only station panels. Agents must never unilaterally redesign or discard this fine-tuned layout. The `?variant=` URL belongs to that prototype worktree only: the production app now ships Variant A as its sole UI, with the `?variant` switch and the B/C layouts removed (#139 branch, commit `3599c8d`). The Now | Timetable toggle in the station panel (#165) is a user-requested addition to Variant A, not a redesign of it.
_Avoid_: Redesigned variant, experimental UI, tabbed metro sheet

**Production Repo**:
The primary repository at `/Users/peterab/Documents/GitHub/vib_metroValencia` on branch `main`. Contains the shipping Metrovalencia application. Independent from the prototype worktree.

### Board colours

**Identity Colour**:
The colour that says who runs a train or flight: a line's colour, an operator's colour or an airline's logo. It stands only at the start of line 1 of a row, before the name, and never says how the trip is going (ADR-0028, ADR-0030).
_Avoid_: Brand colour, line highlight, status colour

**Status Colour**:
The colour that says what to do or what changed: where to go, go now, changed, hurry, cancelled, too late. Each has one meaning on the Flight Board and every Renfe board, and a word always says the same (ADR-0028). Only the place and Last call are filled boxes; the other statuses are coloured text (ADR-0030). Metro and bus countdowns use the Countdown Heat ramp instead.
_Avoid_: Heat, alert colour, accent

### Airport

**Board row**:
The one row of the Flight Board and the Renfe boards (`BoardRow`), in three columns: destination, place, time (ADR-0030). Line 1 of the destination is the identity and the name; line 2 is the number (quiet plain text), the status, then the Service Note. "On time" and "Scheduled" are not shown but a screen reader reads them. The time cell: line 1 is the scheduled clock, always, in normal text; line 2 is the new time (orange from 5 minutes late, quiet before that, red within 2 minutes of leaving), or for a train on time within 10 minutes its countdown, or nothing. Euromed, Intercity and Regional have two lines in their badge (ADR-0030).
_Avoid_: Arrival row (that is the Metro and bus row), card

**Board place**:
The platform, gate or belt, its own column headed Platform, Gate or Belt: the number alone, black on yellow, empty when unknown or cancelled. When Adif names the sector of the platform, its letter follows the number: "3C". A screen reader hears the heading word with it.
_Avoid_: Platform label, location; plain "place" outside a sentence about a Board row, because a Destination of a Journey is never a "place"

**Flight Board**:
The sheet with the list of departures and arrivals at Valencia Airport, one list at a time (ADR-0027), and the timetable of today and seven days, by the calendar day in Madrid (ADR-0032). It looks like a Station's board but it shows Flights, never metro trains. Its Nav button (a yellow circle with a route) starts a Journey to the metro station Aeroport.
_Avoid_: Terminal board, airport tab, FIDS

**Flight**:
One aircraft journey from or to Valencia Airport, under one operator's flight number. The numbers other airlines sell it under are its **Codeshares**, never Flights of their own.
_Avoid_: Vuelo row, service, trip

**Cancelled Flight**:
A Flight that Aena marks as cancelled. It has no delay and no expected time, whatever else the feed sends.
_Avoid_: Suppressed flight, very late flight

**Callsign** (on hold, #306):
What an aircraft calls itself on the radio, such as SWR245T for Flight LX2140. Often not the flight number, so it needs matching.
_Avoid_: Flight number, registration

**Tracked Aircraft** (on hold, #306):
The aircraft matched to a Flight, with the position it broadcasts itself (ADS-B). Always a real report, never estimated. A Flight without one is simply not tracked.
_Avoid_: Vehicle (metro only), simulated plane
