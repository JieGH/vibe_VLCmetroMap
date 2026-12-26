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

The timetable and street data are files of the app, not a service, and they still load on first use. A Station sheet that shows its arrivals now asks for them in the background 3 s later (not with data saver on; opening another Station cancels it, so its arrivals do not share the line with the load: +118 ms on slow 4G when it started at once), plus the walk tiles around the Station and around a live user fix, so a later "Nav" finds them loaded. The Native apps read the same files from the app's own storage, so there it saves only the parse and build time, not a download. Bus stop and Renfe station sheets do not warm the data.

The network loads once per page load. The walk tiles load one after the other, for at most four places per page load (the Station, a live user fix, and later Stations), and a place within about 100 m of one already loaded counts as the same.

Privacy: loading the tiles around a live fix tells the web host the rough area of the person (tiles of 0.02 degrees, about 2 km) before they tap to plan. The map already loads its own parts around a located person, and a plan loads the same tiles today. The app never asks for the location because of this: it uses a fix only when the person has already shared it.
