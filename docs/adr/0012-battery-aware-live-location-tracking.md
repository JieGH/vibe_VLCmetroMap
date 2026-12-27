# 12. Live location tracking is foreground-only and battery-adaptive

Date: 2026-10-26

## Status

Accepted. Implements #104. Builds on [ADR-0004](0004-geolocation-comes-from-the-capacitor-plugin.md) (Capacitor plugin on both targets) and respects [ADR-0011](0011-on-demand-realtime-bus-fetching-and-prototype-preservation.md) (no background arrival polling).

## Context

Locating gave a single snapshot. Walking with the app open left the blue dot, the nearby stops and the "Where you're at" hub frozen. A continuous high-accuracy GPS watch is the most expensive thing a map app can do to a battery, and the repeated recomputation (nearby stops, walk-radius nodes, hub) plus re-renders cost more on top.

## Decision

`src/services/liveTracking.js` wraps `watchLocation` in a small state machine. Constants live there and are the source of truth.

- **Foreground only.** Paused on `visibilitychange` hidden and on Capacitor `appStateChange` inactive; on return a fresh, uncached fix is taken and the watch restarts. No background-location permission, mode or manifest change.
- **Cadence.** Moving: one fix per 4 s, `enableHighAccuracy: true` (a ~6 m step at walking pace). After 30 s without movement: one per 20 s, `enableHighAccuracy: false` (GPS chip off). Any movement returns to the fast mode.
- **Distance gate.** A fix within 10 m of the last reported one (widened to half the accuracy, capped at 25 m, for noisy fixes) is jitter and is dropped; fixes worse than `MAX_USABLE_ACCURACY_M` are rejected.
- **Idle stop.** After 10 minutes without movement the watch ends in a quiet, resumable `resting` state; the dot fades as it already does for stale fixes and pressing locate resumes.
- **Two tiers of update.** Per fix: only the user marker moves, via a small publish/subscribe channel straight to MapView, so the app does not re-render. After the viewer is 45 m from the last anchor: the nearest station, the walk-radius nodes (Metro 450 m, EMT 300 m, with a 20 m hysteresis so nodes do not flicker at the edge) and the hub's data are recomputed through the normal `userLocation` state. The camera is not re-framed (`fetchedAt` is kept, and `isRefinement` is reset so the update is not mistaken for the exact fix of a locate, #334).
- **Camera.** While following, the camera eases to the dot only when it drifts more than 60 px from the middle, at the current zoom (#94). A manual pan or choosing a station/bus stop (#95) ends following; the locate button recentres and re-follows.
- **When it starts.** After any successful locate, including the launch-time auto-locate (a frozen dot is worse than a tracked one); the 10-minute idle stop bounds the cost. Pressing locate while tracking does not stop it: it recentres, re-follows and re-seeds. Stopping is hold-to-hide, closing the hub or dismissing GPS mode.
- **Hub refresh.** Past the 45 m anchor the "Where you're at" hub is rebuilt in place (same `buildGpsHub` as the first locate) only while the hub itself is showing; MapView skips its focus easing for such a refresh. A stop opened from the hub keeps its return context, and `resolveReturn` rebuilds the hub from the latest fix on return (#105).
- **Errors.** Denied, unavailable or services off ends tracking with the existing location notice. A timeout is ignored. There is no retry loop.
- **Stop paths.** Anything that clears `userLocation` (hold-to-hide on the locate button, closing the hub, dismissing GPS mode, dropping a ping) stops tracking.
- **Rate budget.** Movement never fetches arrivals. Bus arrivals stay on demand (ADR-0011); metro arrivals stay in local memory.

## Consequences

- Stationary users cost almost nothing; walking users cost one coarse watch with a 4 s floor.
- A short-lived `resting` state means a phone left open on a table stops sampling after 10 minutes.
- The stationary and moving cadences are floors on how often we accept a fix; the OS may still deliver them less often.

## Addendum: tracking during a journey (#183)

The rules above assumed `userLocation` is a GPS fix. A journey can start from a station, an address or a Map Ping, so the tracker also lives while a journey screen is open. This changes the "When it starts", "Errors" and "Stop paths" rules above for that case.

- **Lifetime.** The tracker runs while the viewer's GPS fix owns the map or a journey screen is open. It stops, and the live fix channel clears, when neither holds. A Map Ping replacing `userLocation` mid-journey does not stop it.
- **Start.** A journey that needs a fix takes one through `locate()` (permission prompt and Android rationale included). Only a located result starts the tracker, seeded with that fix, and only while the journey is still open. A result that arrives after close is ignored. If a GPS fix already owns the map, the tracker is restarted if it had rested or stopped.
- **Navigating (on trip).** The position drives the trip steps, so the cadence changes: high accuracy, a fix at most every 2 s (`minimumUpdateInterval` 2000 on Android), 5 m minimum move (still widened for noisy fixes). No stationary downgrade and no idle stop, so a long wait for a bus keeps tracking. Leaving a trip restores the normal rules with a fresh stationary and idle period.
- **Errors on a trip.** `denied` still stops tracking. `unavailable` (tunnel, underground station) and `servicesOff` (Location switched off in the phone) do not on a trip: the watch restarts after 5 s, one pending retry at most.
- **Close.** The static GPS dot behind the centre pin takes the last live fix, so it does not jump back to where the journey started.
- **Unchanged.** Foreground only. No new arrival requests (ADR-0011).

## Addendum (2026-12-01): shorter moving interval

Moving is now one fix per 3 s with an 8 m gate (it was 4 s and 10 m): at walking pace the dot moves about every 6 s instead of 8 s. Stationary (20 s), the idle stop (10 min) and On trip (2 s, 5 m) keep their values. The moving and On trip watches also set the Android `interval`, whose default is the 15 s timeout.

## Addendum (2026-12-24): Approximate location on Android (#335)

With Approximate chosen, only the coarse permission is held. Every watch and resume fix then uses `enableHighAccuracy: false`, whatever `liveTracking.js` asks for, because `true` raises the permission prompt again. `userLocation.js` reads the permission at each such call, so a Precise grant made later counts from the next locate or watch. Fixes worse than `MAX_USABLE_ACCURACY_M` are still dropped, so the dot may not move.

## Addendum (2026-12-27): a trip survives a restart (#437)

Android can close the app in the background, and the trip was then gone. `src/utils/tripStore.js` keeps it in localStorage, written once at the start: the sheet it was started from, the Destination, the planned Journey and the chosen departure. Position, step and live times are worked out again. It is never sent.

- Removed when the trip ends, or at the next start later than 2 hours after the planned arrival (room for a missed hourly bus). A record of another shape is dropped, and so is one whose page crashed.
- On the website it belongs to its tab, so two tabs do not end or restore each other's trip.
- The screen is not kept on during a trip: the owner decided against it, because of the battery.
