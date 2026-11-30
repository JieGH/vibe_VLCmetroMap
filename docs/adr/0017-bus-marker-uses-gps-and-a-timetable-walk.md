# 17. The Journey Overlay shows the bus you wait for, placed by a ladder of sources

Date: 2026-11-30

## Status

Accepted, with a local switch (on by default since 2026-11-30, by decision of the owner). Amends [ADR-0011](0011-on-demand-realtime-bus-fetching-and-prototype-preservation.md) for the Journey Overlay only: ADR-0011 calls a timetable walk unnecessary for buses, and says live fleet GPS may be queried (layer 384). Builds on [ADR-0014](0014-plan-journeys-on-the-device.md). Spec: `docs/design/live-bus-on-journey.md` (#192).

## Decision

The Journey Overlay draws one bus: the departure of the next bus Ride Leg, while the user previews it, walks to its stop or waits at it. It is gone on the Ride step and never shown for Metro. Nowhere else on the map shows a city bus.

**Ladder, not an average.** `estimateBus` takes the best source there is and says which one it is:

1. **GPS** of the line, from the city layer 384 (`geoportal.valencia.es`), only with a live arrival row of the chosen departure at most 90 s old (the arrival names the bus, GPS places it; an older row is only a Last arrival). Moved on at most 60 s at the lower of timetable pace and the pace the countdown allows; trusted to 90 s; dropped when 800 m from the arrival's search position.
2. **Arrival:** the live row's countdown, walked back along the line's pattern by its minute offsets (stops that share a minute are spread by distance). One dot up to 5 min away, a stretch beyond.
3. **Last arrival:** the last row, counted on, up to 10 min.
4. **Timetable:** the Scheduled Departure. Never moves the countdown.
5. **None:** not left its first stop, over 15 min, or the bus is over: its row, or with no row its timetable time, is 20 s past due (a default, to be judged in the field test).

The dot never moves backwards for one departure and never passes the boarding stop. The time and the Journey never depend on GPS: a failed, empty or partial GPS answer only drops the dot to the next step.

**Who is followed.** The feeds name no vehicle, so the identity comes from history (`busMarkerTarget`):

- The user's explicit choice of departure is another bus, whatever the distance.
- Each new answer of the arrivals feed is matched to the followed bus: the nearest row within 3 min, unless a sibling row of the answer before was nearer to it (then the bus vanished and this is its neighbour). 610 alone becoming 612 is a delay; 610 and 612 becoming 612 is a vanished bus.
- With no match the bus is followed on its last row, in every view, until it is over or the Journey moves on to a departure more than 3 min later.
- Over: at Board the following departure of the Line takes over; elsewhere the Journey's own choice, if it is another departure; else nothing, and the ended bus cannot come back. A later departure can still take over.

**The stretch** (an arrival over 5 min away) is drawn whole, `[search - error, search + error]` clipped to the route, on every tick. Only its tail is kept from moving back: it never goes below the furthest start drawn for this departure (a disc's place or an earlier tail), also across a result with no position. A new departure resets it. When that floor passes the stretch's end, the line runs from the floor to the stop with no band.

**Camera.** On the trip's Walk and Board steps every fit also frames the approach of the drawn dot (a disc, not a stretch), so a curve stays on screen. One extra fit is made when the dot first appears for a (journey, step, bus), unless the frame is already inside the padded area above the sheet, the user is panning (then it only counts as done and the locate button frames the bus), or the Route reveal runs. Later ticks, source changes and GPS jumps never move the camera, nor does the dot going away. Preview and Ride keep their frames. With the switch off the frames and fits are unchanged.

**Requests.** One GPS request per line every 30 s at most (2 a minute, failures counted), only while a bus is wanted and the page is visible; none otherwise. Straight from the device to the city server. The EMT arrivals the marker uses are the ones the Journey already asks for (ADR-0011's budget is unchanged). GPS has its own refusal tracker and never feeds the arrival status or the "trouble" notices.

**Switch.** On by default. Opening the app with `?busMarker=0` stores `xarxa_bus_marker` = `0` in `localStorage` and turns it off on that device; `?busMarker=1` turns it on again. Off: no route load, no GPS request, no layer, no DOM.

## Not measured

- Only one recorded afternoon (2026-11-30, 10 lines). The full-weekday recording is still to do; the pace rule (lower of timetable and countdown) and the 800 m and 90 s limits come from it.
- No minutes factor (0.8) is applied; the recording does not support one yet.
- The city and EMT feed terms are unknown and undocumented. A ride on a real bus has not verified the marker.

## Consequences

- The privacy text names `geoportal.valencia.es`: it sees the IP address and the line asked for, never the user's location, and only while the marker is on.
- The marker needs a street shape that fits the pattern's stops (all 356 patterns in the data do, at 60 m); without one there is no marker.
- A bus whose live row vanishes is not silently replaced by the next one: a new departure is a new identity and starts its own history.
