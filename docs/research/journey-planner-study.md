# Journey planner: study of a reference recording, and how we could build it

Status: **planning draft, nothing built.** For brainstorming and grilling before any code.

Source: `ScreenRecording_11-28-2026 18-00-16_1.MP4` (40 s, iPhone, 2026-11-28 18:00). The app shown is Citymapper. We study its *behaviour* to decide what our app needs. We do not copy its look: the Variant A design stays ours (AGENTS.md guardrail).

Trip in the recording: **Current Location (Carrer dels Sants Just i Pastor 103) → Colón – Metro Colón.** The user tries two options: Metro 5/7, then bus 32.

---

## 1. What the video shows, second by second

| t (s) | Screen | What happens |
|---|---|---|
| 0–4 | iOS Spotlight | User types "Ci…" and opens the app. Not part of the app. |
| 5–6 | Home | Map with the user's dot and nearby stops. Bottom card: **Get Me Somewhere** search, **Get Me Home**, Work, Places. Mode grid (All, Walk, Cycle, Maps, Issues, Bus, Metro, Rail, Scooter, Cabs). |
| 7 | **Destination picker** | The "End" field gets focus. Three tabs: recent, favourites, calendar. A **recents list** (last 24 hours) mixes stops ("Colón – Metro Colón, Stop Code #2259"), cafés, addresses and rail stations. User taps Colón. |
| 8 | **Plan screen, loading** | Start = "Current Location" plus a reverse-geocoded street address. End = Colón. A swap ⇅ button. Results show as skeleton rows. "Leave: Now" pill and a refresh button at the top. |
| 9 | **Results, scheduled** | Top row: profile chips (Classic, For you, Step-free, For kids, Bus+, Train+). A 2×2 grid of single-mode options: Walk 37 min · 151 cal, Cycle 13 min, Cabs ~12 min, Mopeds 3.20 € 9 min. **Suggested** list of 5 transit options, each giving the line badges in order, total minutes and a **frequency** line: "Every 10 min from Ayora". |
| 10 | **Results, live** | About 1 s later the same rows update in place. "Every 10 min" becomes **live times** with a signal icon: "Next 18:01, 18:11 from Ayora", "in 7, 20, 33 min from Sants Just i Pastor (Imparell) – Metro Ayora". **Totals change** (5/7: 23 → 21 min; 32: 36 → 34 min). The order stays the same. |
| 11–16 | **Route detail (Metro 5/7)** | The map draws the whole trip: an orange polyline in the line colour, **Start** and **End** pins, and a callout at the boarding station: "Next 18:01, 18:11". The sheet shows a leg strip (🚶1 · [5][7] · 🚶1), **21 min**, **Leave 18:08 · Arrive 18:21**, and steps: "Walk to Ⓜ Ayora 1 min" › "Best Entrance: Sants Just y Pastor" › "Go to platform 2 min". A big **GO** button. Top bar: back, favourite, share, navigate. |
| 17–18 | **GO mode, step 2 of 4 (board)** | Full-screen map zoomed on the user and the station. Header pill: "⚡ 9 min / 18:09" (live ETA), share, red ✕ to end. A 4-dot pager. Card: "[5][7] Aeroport \| Torrent Avinguda" with a **departure picker**: radio list of the next 5 trains, each with line badge, headsign and time (18:01 Aeroport ✓, 18:11 Torrent Avinguda, 18:21, 18:31, 18:41). "Best Section – Middle" carriage diagram. "See all departures ›". |
| 19–21 | **GO step 3 (ride)** | The map frames the whole ride segment. "Ride 4 stops to Ⓜ Colón · 7 min". Vertical stop list: Ayora, Amistat, Aragó, Alameda, Colón. "Leave station 3 min", "Best Exit: Plaça dels Pinazos". |
| 22–25 | **GO step 4 (walk out)** | The map zooms in on the last walk to the End pin. "Walk 1 min", "Walk North", "In 5 m". |
| 26–28 | **Back out of GO** | The route detail returns, but the button now reads **On Trip**. The trip stays active after you leave GO mode. |
| 29 | Results list | Back on the list. Live times are still there. |
| 30–35 | **Route detail (bus 32)** | Red polyline. Callout at the stop: "⚡ in 7, 20 min". **"Leave within 7 min · Arrive 18:33"**: with a live bus, the leave time is relative, not a clock time. Steps: "Walk to 🚌 Sants Just i Pastor (Imparell) – Metro Ayora 1 min", "32 – Plaça de l'Ajuntament – Ateneu ⚡ in 7 min". |
| 36–37 | **GO step 2 (bus)** | Header "34 min / 18:34". Card: "32" with a departure picker: **first two rows live** (⚡7 min, ⚡20 min), then **scheduled clock times** (18:33, 18:43, 18:52). |
| 37–38 | **GO step 3 (bus ride)** | "Ride 12 stops to 🚌 Carrer de La Pau · 20 min", with every intermediate stop listed. |
| 38–39 | **GO step 4** | "Walk 7 min", "Walk South", with a dotted walking path on the map to Colón. |
| 40 | Route detail again | The total re-ticks from **34 to 33 min**. The plan keeps updating from live data while open. |

---

## 2. The behaviour model behind it

### 2.1 Screens (state machine)

```
Home ──search/"Get me…"──▶ Destination picker ──pick──▶ Plan (results list)
                                                         │ tap option
                                                         ▼
                                       Route detail (map + steps) ──GO──▶ Go mode (paged steps)
                                                ▲  "On Trip"                │ ✕ ends trip
                                                └──────────back─────────────┘
```

- Back from Go mode does **not** end the trip. Only ✕ does. The detail screen shows "On Trip" to make that visible.
- Back from the detail returns to the list with its live state intact (no refetch flash).

### 2.2 A trip is a chain of legs

Every option is `Walk → Ride → (Walk/Transfer → Ride)* → Walk`. Each leg carries:

- **Walk**: from, to, minutes, plus optional extras (entrance, "go to platform" time).
- **Ride**: line, direction/headsign, board stop, alight stop, intermediate stops, ride minutes, and a chosen **departure** out of a list of candidates.

The summary strip (🚶1 · [5][7] · 🚶1) is just the leg list rendered as icons. When **two lines serve the same leg** (5 and 7 share Ayora → Colón), they merge into one ride leg with two badges. The departure list then interleaves both lines (18:01 L5, 18:11 L7, …).

### 2.3 Time: scheduled first, then live (the most important pattern)

1. **Plan from the timetable.** Results appear in under a second with "Every N min from X" and timetable totals.
2. **Overlay live data** on the boarding stop of each shown option. Rows update in place: the totals tighten and the frequency text becomes "in 7, 20, 33 min".
3. **Mixed departure lists.** Live predictions come first (with the live icon), then scheduled times continue after them. A live bus shows minutes ("in 7 min"); a scheduled one shows a clock time ("18:33").
4. **The leave time follows confidence.** With a scheduled connection it reads "Leave 18:08". With a live connection it reads "Leave within 7 min".
5. **It keeps ticking.** The open detail re-times itself (34 → 33 min) from the live store, without a new plan.

This is the same shape as our **Train-First Asynchronous Loading**: show the timetable at once, then let live data arrive. We already do it per station. The planner does it per option.

### 2.4 Choosing a departure re-times the trip

In GO the picker defaults to the first train (18:01), and the header ETA becomes 18:09. The list had said "Leave 18:08, arrive 18:21", which is the 18:11 train. So the list plans the **first catchable** connection, while the picker lets the user override it, and the ETA follows the override.

> Observed inconsistency: at 18:00 with 1 min walk + 2 min to platform, 18:01 is **not** catchable, yet GO preselects it. We should default to the first *catchable* departure and grey out the ones you can't make.

### 2.5 The map follows the step

| Step | Camera |
|---|---|
| Overview | Fit the whole trip, Start/End pins, line-coloured polyline per ride leg, a "next departures" callout at boarding |
| Walk to stop | User's dot + boarding stop, close zoom |
| Board | Same; the departure list carries the meaning |
| Ride | Fit the ride segment, intermediate stops as dots |
| Walk out | Alighting stop → End pin, dotted walk path |

### 2.6 What Citymapper has that we have no data or reason for

Calories, cycle/cab/moped pricing, profile chips (For kids, Step-free, Bus+…), best entrance/exit/carriage section, voice guidance, report issue, ads, calendar destinations, Work/Home shortcuts. **Out of scope** unless we decide otherwise in the brainstorm.

---

## 3. What we already have

| Need | We have | Where |
|---|---|---|
| Metro timetable for routing | Per-line trip **patterns** (stop sequence + minute offsets) and **start times** per service day, delta-encoded | `src/data/station-timetables/L*.json` (11 lines, ~108 KB) + `calendar.json` |
| Bus timetable for routing | The same format for **43 EMT lines** | `src/data/stop-timetables/L*.json` (~236 KB) + `calendar.json` |
| Lazy loading of those | Per-line chunks, cached | `src/services/stationTimetableData.js` |
| Stop coordinates | 1,155 EMT stops; Metro stations | `emt_stops.json`, `gtfs_expanded.json` |
| Walking time | 1.25 m/s, ceil minutes | `src/utils/walking.js` |
| Walk radii | Metro 450 m, bus 300 m | `src/utils/walkRadius.js` |
| Live Metro | FGV arrivals + Arrival Memory | `src/services/arrivalStore.js` |
| Live bus | EMT SAE, 20 s TTL, dedupe, on-demand | `src/services/emtArrivalService.js` |
| Origin | User Location, Auto-locate, centre pin | `userLocation.js`, `centrePin.js` |
| Destination search | Stations, lines, bus lines, bus stops (fuzzy, accent-insensitive) | `src/components/SearchBar.jsx` |
| Line geometry for drawing | Metro track geometry; bus line layers | `metro_lines.json`, `busMapLayers.js` |
| Service Day past midnight | Handled (25:30 style) | `stationTimetable.js` |

**Not there:**

- No router.
- No street addresses: no geocoder or reverse geocoder.
- No street-level walking paths: only straight-line distance.
- No transfer/footpath table between stops.
- No plan screen.
- EMT night lines and any line without a `stop-timetables` file can't be routed.

---

## 4. Implementation strategy (proposal)

### 4.1 Core decision: route in the browser with RAPTOR over our own timetable files

- **RAPTOR** (round-based public transit routing) is a good fit: our data is already "routes = patterns, trips = start + offsets". It needs no graph build and is fast at this scale (~1,300 stops, 54 lines), and each round adds one transfer.
- **Offline-first, no server, no API.** That fits the Rate Budget and ADR-0011 (no background polling). Planning costs zero requests. Live data is fetched only for the few boarding stops the user is looking at.
- **One code path for web, iOS and Capacitor**, since the website is the reference.

Alternatives, each rejected for now:

- **OpenTripPlanner / Motis server**: a server to run and host, and the native apps would have to reach it. Too heavy for this project.
- **Google / Citymapper APIs**: cost, keys, and personal data sent off-device.
- **Naive "direct line only" search**: misses every transfer, e.g. bus to metro.

### 4.2 Module layout (deep module, small interface)

```
src/services/journeyPlanner/
  buildIndex.js     // timetables → stops[], routes[], footpaths[] (memoised per Service Day)
  raptor.js         // pure: plan(index, origin, dest, departMin, {maxTransfers:2}) → Journey[]
  journeys.js       // Pareto filter (arrival, transfers, walk), merge parallel lines (5+7), dedupe
  liveOverlay.js    // takes Journey[] + live arrivals → re-timed Journey[] (pure)
  index.js          // planJourney(from, to, when) : the one public entry point
```

- **Footpaths:** every stop pair within ~400 m by haversine × 1.3 detour factor, at walking speed. Metro↔bus "twins" such as "Sants Just i Pastor (Imparell) – Metro Ayora" fall out of this on their own.
- **Access/egress:** from origin and to destination, candidate stops within the walk radii (450/300 m), widened to ~800 m when nothing is in range (reuse `WALK_FALLBACK_MAX_METRES`).
- **Minimum transfer / platform time:** a fixed +2 min for Metro boarding, matching "Go to platform 2 min" in the video.
- **Output** follows §2.2: a list of legs. UI and live overlay both consume it.

### 4.3 Live overlay (on demand, inside the budget)

- When results show, fetch live data for **only the first ride leg's boarding stop of the top ~3 options**: FGV for Metro, EMT SAE for bus. That's a user action, so it's on-demand under ADR-0011.
- Replace the scheduled departure of that leg with the first **catchable** live one. Re-time downstream legs on the schedule, and mark the option "live" or "scheduled".
- While the detail or GO is open, re-time from Arrival Memory / the 20 s EMT cache. Don't re-plan.

### 4.4 Phases

| Phase | Ships | Exit test |
|---|---|---|
| **0. Decide** | ADR-0014 "client-side RAPTOR journey planning"; CONTEXT.md terms (**Journey**, **Leg**, **Footpath**, **Transfer**) | Peter agrees |
| **1. Router core** | `journeyPlanner/` with unit tests, no UI | Sants Just i Pastor 103 → Colón at 18:00 Saturday returns Metro 5/7 from Ayora (~21 min) and bus 32 (~34 min), like the video. Plus a past-midnight case and a no-service case. |
| **2. Plan + detail screens** | From/To (current location, station, bus stop or dropped pin), results list, route detail with map polyline and steps | Runs on web, then iOS and Capacitor, all matching |
| **3. Live overlay** | §4.3; "Every N min" → "in 7, 20 min"; "Leave within N min" | Fetch count per plan ≤ 3 + cache hits |
| **4. GO mode** | Paged steps, camera per step, departure picker that re-times the trip, "On Trip" persistence, ✕ to end | Uses existing battery-aware tracking (ADR-0012) |
| **5. Later** | Addresses (geocoder), recents/favourites, street walking paths | Separate decisions |

---

## 5. Decisions (grilled 2026-11-28; these override §4 where they differ)

Terms are in `CONTEXT.md` (Journey, Journey Option, Leg, Transfer, Live Journey, Catchable Departure, Origin, Destination). Planning on the device is [ADR-0014](../adr/0014-plan-journeys-on-the-device.md).

**Scope**
- **Entry point:** "Get me here" on the existing Station, EMT Bus Stop and dropped-pin sheet. No new screen, tab or search field. Not on "Where you're at".
- **Origin:** always the User Location. With no fix, Locate first.
- **Destination:** a Station, an EMT Bus Stop or a dropped pin. No street addresses and no geocoder.
- **Modes:** Metro, EMT bus and walking. At most 2 Transfers; Metro↔bus allowed. Leave now only.
- **Missing lines:** EMT 79, 80, 89, 90 and the night lines have no timetable file. They're never offered, with no notice.

**Results**
- **Walking distance:** a Destination within the walk radius, or one that walking reaches fastest, gets one walking Journey only.
- **The list:** ~~a Pareto set (arrival, Transfers), up to 5 options, sorted by arrival~~. Replaced by #184: sorted by a score of arrival, Transfers, waiting, walking and tight Transfers; up to 5 rides, plus walking.
- **The map:** draws the highlighted Journey Option and fits it to the screen.
- **No service now:** say so, then show the first Journey of the next Service Day, plus walking if it's under 45 min.

**Live**
- **Live arrivals:** in the list, for the first boarding stop of the top 3 options. In the detail, for every Transfer stop too.
- **Live Journey:** every location fix (4 s while moving) re-times the walk and "Leave within N min", and marks each departure catch or miss. Missed departures re-time to the first Catchable Departure.
- **Walking pace:** your own measured pace after 30 s of steady walking, limited to 0.8–2.0 m/s. Otherwise 1.25 m/s. Kept only for the current Journey, never stored.
- **Walk time:** straight line × 1.3 for now; the field test logs the estimate against the real walk time. Real street routing on the device is the planned upgrade if the error is often over 1 min.
- **Walking limits:** up to 800 m to the first stop and from the last, up to 400 m at a Transfer, plus 2 min to reach a Metro platform.

**Journey detail**
- In the same sheet: Leave/Arrive, Leg steps with stop counts, and read-only next departures (live first, then timetable). No departure picker.
- Ride Legs are drawn in the Line colour; Walk Legs are dashed.
- Closing the sheet stops all refreshes.

**Later:** GO mode (paged steps, a camera per step, detecting boarding, "On Trip"), street addresses, walking routes along streets, "Leave at / Arrive by".

**Acceptance gate for the router:** Sants Just i Pastor 103 → Colón, Saturday 18:00, on timetable only, returns Metro 5/7 from Ayora (~21 min) and bus 32 (~34 min) within ±3 min. Plus a past-midnight case and a no-service case.

**Delivery:** three `ready-for-agent` issues (router core; "Get me here" + list + detail; live times + Live Journey) and one `needs-triage` issue for GO mode. Field-tested from the local server over Tailscale on web, iOS and Capacitor. No push to main/Netlify until Peter says so. New text in en, es and ca.

## 5a. Questions that were grilled (kept for the record)

1. **Where does it live in Variant A?** A new entry point (search "To…"), or part of the existing station/stop panel ("Get me here")? It must not redesign the fine-tuned UX.
2. **Destinations in v1:** stations + bus stops + dropped pin only? Or do we need street addresses now? Addresses need a geocoder, an external service that sees user queries (privacy and rate limits).
3. **Modes in v1:** Metro + EMT bus only? Do we skip walk-only, bike (Valenbisi) and taxi rows entirely?
4. **Transfers:** at most 1 or at most 2? Metro↔bus transfers allowed in v1?
5. **Ranking:** fastest arrival only, or arrival + fewer transfers + less walking (Pareto, like Citymapper's mixed list)?
6. **Live in the list** (Phase 3), or detail only, to keep requests lower?
7. **GO mode:** needed at all for v1, or do the route detail + existing live tracking cover it?
8. **Departure-time choice:** "Leave now" only, or also "Leave at / Arrive by"?
9. **Native apps:** the same release as the web, or web first behind a flag and field-tested over Tailscale (the existing local-test habit)?
10. **Missing EMT lines** (night lines and others without a timetable file): acceptable gap for v1?

---

## 6. Risks

- **Timetable ≠ reality for buses.** Scheduled bus totals can be off by minutes. The live overlay on the first leg fixes the part that matters most; later legs stay scheduled.
- **Straight-line walking** underestimates walks across the river bed or rail lines. The 1.3 factor is a guess. Calibrate it against a few real walks.
- **Bundle size:** loading all 54 timetables (~350 KB raw) to plan. Load them lazily on the first plan, which is already chunked. Measure parse time on a low-end Android.
- **Two station-id spaces** in this repo (memory note): the router index must key stops by one verified id space.
