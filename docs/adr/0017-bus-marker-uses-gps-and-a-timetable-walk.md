# 17. The Journey Overlay shows the bus you wait for, placed by a ladder of sources

Date: 2026-11-30

## Status

Accepted, with a local switch (on by default since 2026-11-30, by decision of the owner). Amends [ADR-0011](0011-on-demand-realtime-bus-fetching-and-prototype-preservation.md) for the Journey Overlay only: ADR-0011 calls a timetable walk unnecessary for buses, and says live fleet GPS may be queried (layer 384). Builds on [ADR-0014](0014-plan-journeys-on-the-device.md). Spec: `docs/design/live-bus-on-journey.md` (#192).

## Decision

The Journey Overlay draws one bus: the departure of the next bus Ride Leg, while the user previews it, walks to its stop or waits at it. It is gone on the Ride step and never shown for Metro. Nowhere else on the map shows a city bus.

**Ladder, not an average.** `estimateBus` takes the best source there is and says which one it is:

1. **GPS** of the line, from the city layer 384 (`geoportal.valencia.es`), only with a live arrival row of the chosen departure at most 90 s old (the arrival names the bus, GPS places it; an older row is only a Last arrival). Moved on at most 60 s at the lower of timetable pace and the pace the countdown allows; trusted to 90 s; dropped when 800 m from the search position (the timetable walk).
2. **Arrival:** the live row's countdown, drawn at the stop minus seconds left times max(3.3 m/s, 0.75 of the route's average timetable speed) (buses drive slower than the timetable, 2026-12-01). The timetable walk (minute offsets, stops that share a minute spread by distance) still finds the GPS bus. One dot up to 5 min away, a stretch beyond.
3. **Last arrival:** the last row, counted on, up to 10 min, at the same place as Arrival.
4. **Timetable:** the Scheduled Departure. Never moves the countdown.
5. **None:** not left its first stop, over 15 min, or the bus is over: its row, or with no row its timetable time, is 20 s past due (a default, to be judged in the field test).

The dot never moves backwards for one departure and never passes the boarding stop. The time and the Journey never depend on GPS: a failed, empty or partial GPS answer only drops the dot to the next step.

**Who is followed.** The feeds name no vehicle, so the identity comes from history (`busMarkerTarget`):

- The marker and the Board card follow ONE departure: the Journey's (`plannedDeparture` of the Leg), earlier or later than the followed one. The user's explicit choice is another bus, whatever the distance.
- One identity step serves both (`liveJourney.followRow`): each new answer of the arrivals feed is matched to the bus last followed, the nearest row within 3 min, unless a sibling row of the answer before was nearer to it (then the bus vanished and this is its neighbour). 610 alone becoming 612 is a delay (the same bus, earlier or later); 610 and 612 becoming 612 is a vanished bus.
- At Board the card holds the departure waited for and moves its minute with its matched row, by the same step, so a slowly delayed bus is kept and a neighbour is never taken. A bus that vanished early (not due) is counted down on its last minute.
- Gone: when a newer answer of the stop lacks the held bus and it is 20 s past due (the limit the marker uses), the card moves to the next departure and the marker with it. A fetch that failed or came back empty is no such answer, so a row lost to it is not a departed bus. A bus held on its timetable minute is gone once past due when the feed shows a later bus of its Line and terminus. Metro rows carry no response time: its hold moves with its row but is never released this way.
- While the card is still on the ended bus, the marker is a tombstone ("gone"): the ended bus cannot come back. The next departure takes over from it.

**Names.** An EMT live name is a timetable headsign when both are equal after normalising, or when `src/data/emt-headsign-aliases.json` lists the live spelling for that line and headsign. No "contains" rule, with one exception: a headsign no live feed was seen to name (`unseen`) keeps it, only while no other headsign of its line matches the name. Metro: equal after normalising. Callers pass the line. The census of the live spellings (`docs/research/live-tracking-audit/census.json`) is a test; `scripts/build_stop_timetables.cjs` stops when a generated feed lacks a headsign the alias file names.

**The first stop.** Before the bus has left its first stop by the countdown there is no dot and no new GPS bus; a GPS bus already shown for the departure stays when the countdown goes back over that limit, so a feed that says 11 min again does not make the dot flicker.

**The stretch** (an arrival over 5 min away) is drawn whole, `[search - error, search + error]` clipped to the route, on every tick. Only its tail is kept from moving back: it never goes below the furthest start drawn for this departure (a disc's place or an earlier tail), also across a result with no position. A new departure resets it. When that floor passes the stretch's end, the line runs from the floor to the stop with no band.

**Camera.** On the trip's Walk and Board steps every fit also frames the approach of the drawn dot (a disc, not a stretch), so a curve stays on screen. One extra fit is made when the dot first appears for a (journey, step, bus), unless the frame is already inside the padded area above the sheet, the user is panning (then it only counts as done and the locate button frames the bus), or the Route reveal runs. Later ticks, source changes and GPS jumps never move the camera, nor does the dot going away. Preview and Ride keep their frames. With the switch off the frames and fits are unchanged.

**First draw.** The marker draws nothing until the first GPS answer or its failure (at most 4.5 s): an estimate drawn first, ahead of the bus, would block its GPS for the rest of the wait.

**Requests.** One GPS request per line every 30 s (2 a minute, failures counted; the cache is 1 s short of the timer so an early tick is not skipped), only while a bus is wanted and the page is visible; none otherwise. Straight from the device to the city server. The EMT arrivals the marker uses are the ones the Journey already asks for (ADR-0011's budget is unchanged). GPS has its own refusal tracker and never feeds the arrival status or the "trouble" notices.

**Switch.** On by default. Opening the app with `?busMarker=0` stores `xarxa_bus_marker` = `0` in `localStorage` and turns it off on that device; `?busMarker=1` turns it on again. Off: no route load, no GPS request, no layer, no DOM.

## Not measured

- The GPS rules rest on one recorded afternoon (2026-11-30, 10 lines). The full-weekday recording is still to do; the pace rule (lower of timetable and countdown) and the 800 m and 90 s limits come from it.
- The speed of the Arrival place is fitted on one evening (2026-12-01) and checked on two small recordings of other hours (`docs/research/bus-calibration/`): no night, midday or weekend. A dot drawn too far on blocks a GPS fix over 250 m behind it: on the evening GPS was used 2% less, with fewer jumps over 300 m (200 to 144).
- The city and EMT feed terms are unknown and undocumented. A ride on a real bus has not verified the marker.

## Consequences

- The privacy text names `geoportal.valencia.es`: it sees the IP address and the line asked for, never the user's location, and only while the marker is on.
- The marker needs a street shape that fits the pattern's stops (all 356 patterns in the data do, at 60 m); without one there is no marker.
- A bus whose live row vanishes is not silently replaced by the next one while it is not over: the card counts it down and the marker with it. When it is over (20 s past due, judged on a newer answer) the card and the marker go to the next departure together, as a new identity with its own history.
