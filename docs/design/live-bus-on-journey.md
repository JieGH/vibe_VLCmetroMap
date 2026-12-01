# #192: show the bus you will take on the Journey map

Status: posted as #192, revised 2026-11-30 after the prototype. Labels: `enhancement`, `needs-triage`. Related: #120 (heat), #146 (line 19 live buses), #173, #174, #186.

## Purpose

Reassurance while waiting: **"my bus is coming"**. The user previews a Journey Option, walks to the stop or waits there, and sees their bus approach. Once they are on the bus, the marker has no purpose and disappears. Buses only; Metro comes later in its own issue.

## What to build

The Journey Overlay shows the one bus the user will board next. Nowhere else: no city-wide buses, no new tab, no layout change.

| Moment | Bus marker |
|---|---|
| Preview of a Journey Option whose first Ride Leg is a bus | the bus of that Leg |
| On trip, Walk to the boarding stop | that bus, approaching |
| On trip, Board (waiting at the stop) | that bus, approaching |
| On trip, Ride (the user is on it, from boarding to get-off) | **none** |
| On trip, Transfer to another bus | the next bus, once the user gets off and walks to it or waits for it |
| Metro Leg, or only walking left | none |
| Preview or trip closed | none |

- It follows the departure the user chose. Choosing another departure moves to that bus.
- **It disappears at boarding.** The trip's Ride step decides, so the rule that detects boarding (#186) decides here too, with its timetable fallback. The marker, its GPS requests and its animation stop together, and do not come back during that Ride, even at a red light or with weak GPS.
- **If boarding is not detected**, the marker still goes when its live row ends (20 s past due). A user still at the Board step then sees the next departure's bus, and so does the Board card: both follow one departure, the Journey's. The card's hold moves with the row it matched; when a newer answer lacks the bus and it is 20 s past due, card and marker move on together. A failed or empty fetch is not a departed bus. A row that vanishes early (not due) keeps counting down as "last known".
- **The clock does not board a bus while the last good place is at the stop** (within 150 m, not nearer the get-off stop), also when the fixes went stale or poor, for at most 10 min past the departure. With no good fix at all the clock decides, as before. Metro keeps the clock.
- The bus is never drawn past the boarding stop.
- **The approach** (the route from the bus to the boarding stop) is drawn in its own red, so it never reads as the ride.

## Is it feasible? Yes, measured on 2026-11-30

10 lines, 52 stops, about 8 minutes from 15:33, 1,779 live arrival rows, 25 GPS snapshots, with GPS as the truth. Scripts and data: `docs/research/bus-position/` (not pushed yet).

| Source | Median error | 80% within | Coverage |
|---|---|---|---|
| GPS fix, moved on at timetable pace | 77 m | 130 m | about 100 buses on 23 of 46 lines; partial inside a line |
| GPS fix, held still | 101 m | 197 m | same |
| Live arrival, 2 min or less away | 160 m | 361 m | every stop with live rows; only the next 2 buses of a line |
| Live arrival, 3 to 5 min | 261 m | 491 m | |
| Live arrival, 6 to 10 min | 540 m | 876 m | |
| Live arrival, 11 to 15 min | 631 m | 1,093 m | |
| Timetable only | about 700 m | about 1,100 m | every bus; off by 2.6 min at the median, 270 m per min |

The GPS rows measure the error about 27 s after a fix. The timetable row is converted from minutes, not compared with GPS.

What this says:

1. **For the countdown, the live arrival is the authority.** It stays so.
2. **For the dot on the map, GPS is better by far** where it exists.
3. **The live arrival improves as the bus comes near**, which is when the user looks at it.
4. **The live arrival identifies the bus; GPS places it.** Neither feed names a vehicle, so the arrival says where to look. Within 800 m it found a GPS bus for 112 of 116 rows at 3 to 5 min, of which 13 were ambiguous. At 6 to 10 min: 128 of 170, 18 ambiguous.
5. **The timetable walk puts the bus too far back: buses drive slower than the timetable** (measured 2026-12-01, `docs/research/bus-calibration/`). Without GPS the bus is drawn at the stop minus seconds left times max(3.3 m/s, 0.75 of the route's average timetable speed). Fast suburban lines (23, 25) need their own speed. The walk still finds the GPS bus (800 m). The arrival rows of the table above are the walk's errors, not those of the place now drawn.

Limits of the test: one afternoon, lines with GPS only. Rows are matched to the nearest GPS bus, which flatters long waits. Matching by order, where the counts agree, gives 158, 259 and 607 m for the first three rows, and 1,114 m at 11 to 15 min.

## Approach: a ladder, not an average

Averaging a 77 m source with a 700 m source makes it worse. Use the best source available and say which one it is.

1. **Find:** take the chosen departure's Target Arrival Timestamp at the boarding stop. Walk back along the line's pattern by its minute offsets, and spread stops that share a minute by distance. This gives a search position.
2. **GPS:** take the GPS bus of the same line and direction near the search position, if exactly one fits.
   - It needs a live row of the chosen departure. Without one, no GPS: the timetable alone picked the wrong bus in the prototype.
   - Project it onto the street shape. Move it on for at most 60 s, at the lower of timetable pace and the pace that meets the live Target Arrival Timestamp: (distance from fix to stop) / (time from fix to target). With no time left, timetable pace.
   - While the countdown is over 30 s, the moved-on position stops 15 m short of the stop, unless the raw fix is there.
   - Trust the fix until it is 90 s old. The feed lags about 30 s and is asked every 30 s, so a 60 s limit flickers between GPS and Arrival.
   - Keep that bus while it fits (hysteresis). A pick over 250 m behind the dot is another bus or a jump back: hold the dot and drop to Arrival.
3. **Arrival:** no fitting GPS bus: draw the bus at the stop minus seconds left times max(3.3 m/s, 0.75 of the route's average timetable speed), not at the search position. Errors: 186, 249, 366 and 504 m at 2, 5, 10 and 15 min.
4. **Last arrival:** feed or network down: keep counting the last Target Arrival Timestamp, at most 10 min. Same place as Arrival at the same seconds left.
5. **Timetable:** nothing live: the Scheduled Departure. Never moves the countdown.
6. **Nothing:** the bus has not left its first stop (by the clock, unless GPS proves otherwise, see Decisions), or its position is too uncertain. Show no dot, only the time.

## Marker (approved in the prototype, variant D)

A numbered disc on the bus, one label beside it: the minutes, with the source only for Last arrival and Timetable (the text alternative also names GPS and Estimated), and the approach line from the bus to the boarding stop.

| Source | Disc | Approach line | Label |
|---|---|---|---|
| GPS | solid, EMT red | solid | "Bus coming in N minutes" |
| Arrival, 5 min or less | solid, dashed ring | dashed | "Bus coming in N minutes" |
| Arrival, over 5 min | none | faint wide stretch where the bus may be, then a thin faint line to the stop | "Bus coming in N minutes" |
| Last arrival | faded, dashed ring | dashed, faded | "Last known N min ago" |
| Timetable | hollow, dashed | dotted | "Timetable" |

- **Colour:** approach line and stretch are deep wine, `#8E1B3A` light and `#E8708C` dark. The disc and the ride keep EMT red. Calculated contrast: at least 8.2:1 light, 5.5:1 dark. Faded and faint parts are below 3:1 on purpose; the label carries the meaning.
- **Weight:** 3.5 px, against 4.5 px for the ride.
- **Order:** line under the stop sign and stop markers, disc and label above.
- **Near the stop** (44 px): the disc steps beside the sign, with a short leader to its true point. It keeps its side until clear. The label avoids sign, disc and user dot.
- **Held dot:** when "never backwards" holds the dot for 20 s, disc and line fade to 40% until it moves again. The label stays full.
- **Reduced motion:** the dot moves in steps and has no glide.

Rules: never draw past the boarding stop. Never move backwards on screen: the disc, the start of the line and the tail of the stretch. The drawn position never runs ahead of the estimate. If sources disagree by more than 800 m, trust neither: drop GPS and use the arrival.

## What the prototype measured

948 samples (889 fix pairs) on 10 lines, same 8 minutes. Predicting the next fix of the same bus:

| Pace | Median error | 80% within | Median bias | Over 100 m ahead |
|---|---|---|---|---|
| Timetable | 96 m | 166 m | +39 m | 27% |
| **Lower of timetable and countdown (chosen)** | **81 m** | **158 m** | **+3 m** | **16%** |
| Held still | 116 m | 239 m | -116 m | 0% |

- The recorded line 16 bus no longer arrives early: 204 m away with 75 s left (before: at the stop), at the stop when the countdown ends.
- **Not better everywhere:** line 26's 80% error grew from 137 to 166 m. Its mean bias over all lines is worse (-46 m, before -20 m). Holding the fix still is better on line 19 (median 40 against 69 m, n=52) and line 67 (1 against 168 m, n=9). Of the few runs that reached the stop, 5 of 10 were over 30 s early (before: 9 of 24). Too few to judge; the full-day recording decides.
- **Not solved:** a bus that stands still while its countdown runs is still held (line 16: 50 s). Hence the fade.
- **Not solved:** two close buses can swap at a new fix. Arrival to GPS can jump forward by several hundred metres.
- Limits: rows are matched by expected arrival, which favours timetable pace, and one fix can count at several stops. Script: `docs/research/bus-position/pace.py`. These figures do not replace the feasibility table, whose samples differ.

## Cost

| | Extra requests |
|---|---|
| Live arrivals at the boarding stop | none, already asked every 20 s (3 a minute per stop; the cache is counted from the request start, 1 s short of the timer) |
| GPS of one line, every 30 s, page visible | 2 per minute, under 2 KB each (the cache is 1 s short of the timer) |
| Optional later: one stop just upstream of the bus | 3 per minute at most |

- One marker, so #120 stays safe. The animation stops when the bus stands still, the app is hidden or the overlay closes.
- Straight from the phone to the city server (CORS allows it). A failed GPS request never affects times or the Journey.
- The GPS feed has an empty or partial answer now and then, changes row ids every 30 s, and labels its time an hour ahead most of the time.

## Reuse

- Exists on `main`: patterns and minute offsets (`stop-timetables`), street shapes (`busShape.js`), live rows with absolute targets (#188), the chosen departure (`useLiveJourney`), the overlay's route.
- Prototype: `prototype/bus-marker.html` on branch `feat/192-bus-on-journey` (not pushed yet). Throwaway: rewrite it, do not copy it. Run `npx vite --config prototype/vite.proto.config.mjs`, then open port 5199, `/prototype/bus-marker.html`.
- Take from branch `buslocationtracking`, as modules, not a merge: the GPS reader with the clock fix, snapshot and partial-answer rules, bus matching, motion. Its line 19 route code is replaced by `busShape`.
- New: one pure module that takes a Leg, a departure, live rows, GPS fixes and a clock, and returns a position, its source and its uncertainty.

## Decisions

Proposed defaults, change any:

- **Decided by the owner (2026-11-30):** buses only, Metro later. Shown while waiting, hidden once on the bus.
- **Decided by the owner (2026-11-30, prototype):** disc and approach line combined, deep wine approach, countdown-limited pace, disc beside the stop sign. The 20 s fade is part of the approved prototype; check it again in the field test.
- **Decided by the owner (2026-11-30, after the build):** the camera includes the bus on Walk and Board; the stretch keeps its full length; a timetable-only bus disappears 20 s past due.
- **Decided by the owner (2026-11-30):** the marker is on by default, before the full-weekday recording. `?busMarker=0` turns it off on a device.
- The GPS is trusted to 90 s (the first text said 60 s).
- **Changed 2026-12-01 after the live tracking audit (owner to confirm the card behaviour):** one departure for the card and the marker (F1, F2, F1b); the first-stop rule keeps a GPS bus already shown (F4); strict terminus names with five aliases (F0); the live arrival poll is not skipped by its own cache, 3 requests a minute per stop and 2 GPS a minute per line (F5); the opened Journey's own first boarding is asked live (F6); `HH:MM:SS` in `<minutos>` is a clock time (F11). Not done: F3's new rule, F7 to F10, F12 to F15.
- **A GPS bus already moving beats "has not left its first stop"**, if it is the only fitting bus of that departure. The prototype hid a line 16 bus that GPS placed 812 m along. Not prototyped: prove it on the recording first.
- No estimated dot beyond 15 min.
- ADR-0011 says a timetable walk is unnecessary for buses. GPS covers half the lines, so a new ADR-0017 amends it, for the Journey Overlay only.
- `CONTEXT.md` says the Journey Overlay shows live Vehicles on its Ride Leg Lines. The code hides them. Correct the text here.
- The privacy policy names the city's GPS server (`geoportal.valencia.es`): it sees the IP address and the line asked for, never the user's location.
- Terms of both live feeds are unknown and undocumented.

## Stages

0. **Marker prototype:** done 2026-11-30.
1. **Record a full weekday** (GPS every 30 s; arrivals at 20 stops every minute, at most one request per 3 s). Answers: which lines ever have GPS, and the error by hour and distance. It also compares both paces by line, by stop distance and by early arrival, and tests the first-stop rule. Go on if at least 80% of matched dots, 5 min out or less, are within 300 m.
2. **Estimator module** with the recording as its replay test. No UI.
3. **Preview**, behind a local switch, with the approved marker. The owner checks it in the app.
4. **On trip**, then a field test on a GPS line (16, 19 or 99) and on a line without GPS (6 or 8).

## Acceptance criteria

- [ ] A bus shows only in a Journey preview or trip. Closing it stops every request and animation.
- [ ] The marker shows in Preview, Walk and Board, and is gone on the Ride step: no marker, no GPS request, no animation, until a later Board.
- [ ] Boarding detected early, late, by the clock, or not at all: the marker never stays over the rider.
- [ ] A two-bus Journey: first bus, none while riding, second bus, none while riding.
- [ ] A bus-then-Metro Journey shows nothing for the Metro Leg.
- [ ] The dot belongs to the chosen departure, or no dot is drawn.
- [ ] The source is always visible, and estimated never looks like live.
- [ ] On the recording, no dot moves backwards or changes bus without a new departure, and none passes the boarding stop.
- [ ] The approach uses the wine pair, never EMT red, in light and dark. No line with no marker.
- [ ] The stop sign stays visible with the bus at the stop, and the disc does not swap sides.
- [ ] On the recording, with over 30 s left, the dot reaches the stop only if the raw fix is there.
- [ ] A held dot fades after 20 s and comes back when it moves.
- [ ] No GPS position without a live row of the chosen departure.
- [ ] 360, 390 and 430 px wide: the label does not cover the sign, the disc or the user dot.
- [ ] GPS empty, partial, an hour off, stale or down: the right step of the ladder, with times unchanged.
- [ ] Offline for 10 min: last known, then timetable, then recovery without a jump back.
- [ ] At most 2 extra requests per minute, none while hidden.
- [ ] Web, iOS and Android behave the same, in en, es and ca, light and dark. The marker has a text alternative.
- [ ] Not verified until a ride on a real bus.
