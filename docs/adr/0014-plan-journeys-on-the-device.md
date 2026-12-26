# 14. Journeys are planned on the device, from our own timetable files

Date: 2026-11-28

## Status

Accepted. Builds on [ADR-0011](0011-on-demand-realtime-bus-fetching-and-prototype-preservation.md) (on-demand bus fetching).

## Decision

The journey planner runs in the app, on the web, iOS and Capacitor alike. It reads the Station Timetable and Stop Timetable files we already generate from the GTFS Feeds. Planning makes no network request. Live data is fetched afterwards, on demand, only for the stops the user is looking at.

## Considered Options

- **A hosted planner (OpenTripPlanner, Motis).** Rejected: a server to run and keep fed, and the native apps would depend on it.
- **Google or Citymapper APIs.** Rejected: keys and cost, and every Origin and Destination would leave the device.

## Consequences

- Journeys use only lines that have a timetable file. EMT lines without one (night lines and others) are never offered.
- Totals are as good as the timetable until live data re-times the first Ride Leg.

## Update 2026-12-25 (#363)

The timetable and street data are files of the app, not a service, and they still load on first use. A Station sheet that shows its arrivals now asks for them in the background, plus the walk tiles around the Station, so a later "Nav" finds them loaded. It asks once nobody has touched the screen for 3 s, and not with data saver on: loaded at once, they slowed a second Station's live answer by 118 ms and the map parts of a drag by 1.3 s on slow 4G. The Native apps read the same files from the app's own storage, so there it saves only the parse and build time, not a download. Bus stop and Renfe station sheets do not warm the data.

The network loads once per page load. The walk tiles load for at most four Stations per page load. A touch after the load has started does not stop it, so for about 3 s on slow 4G it can still slow the map or a second Station.

Privacy: the background load never uses the person's location. Loading the tiles around a live fix would tell the web host their rough area (about 2 km) before they ask for a route, and it measured no gain: the first route loaded the same 230 kB.
