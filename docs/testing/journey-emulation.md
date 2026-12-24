# Journey emulation

An emulated user walks and rides a planned Journey, fix by fix, so the journey planner and the On trip view can be tested without leaving the desk. Code: `src/dev/gpsSim/` (DEV only, not in the production bundle).

## Run the headless suite

```
npx vitest run src/components/journey/journeySim.test.jsx src/dev
```

- Plans with the real `planJourney` on the real data, renders `JourneyUI`, presses GO and advances a fake clock (a fix every 15 s).
- `it.fails` tests mark bugs found by the suite. Each has a one-line reason. When a bug is fixed, the test starts failing: change it to `it`.
- Each run logs the `planJourney` time per scenario (bound: 500 ms).

## Run the browser emulator

Start `npm run dev -- --host`, then open:

```
http://localhost:5173/?sim=list
http://100.67.112.34:5173/?sim=metro-happy&speed=10
```

- `?sim=<name>` picks the scenario. `?sim=list` logs all names in the console.
- `speed` multiplies the clock (default 1). The clock starts at the scenario time.
- The location stays at the origin. Press Navigate, open the Journey, press GO. The emulated user then follows the track.
- Open the Journey soon after load: the app plans at the sim time of your tap, the track at the scenario time.
- No real live arrivals are asked. `live-delay` scripts its own.
- `autostart` is not supported: the app has no URL way to open a station sheet. Search for the destination yourself.

## Scenarios

Origin: Sants Just i Pastor 103 unless noted. Saturday 2026-12-19 18:00 unless noted.

| Name | Emulates | Look at |
| --- | --- | --- |
| `metro-happy` | To Colon, Metro 5/7 via Ayora, normal pace | Walk, Board, Ride steps in turn; stop marker moves; "Arrived" |
| `bus-happy` | Bus 32 option | Ride, then the final walk step |
| `slow-walker` | 0.8 m/s from 400 m away | "Missed the 18:11" note, next train taken |
| `late-start` | Leaves 6 min late | Same note, next train |
| `choose-later-bus` | Second bus 32 departure chosen before GO | Trip keeps the chosen departure |
| `live-delay` | Live Metro +2 min, then +6 | Lock follows +2; +6 is beyond the match window |
| `gps-loss` | 3 min without fixes mid-walk | Trip recovers; no false note |
| `jitter` | 25 m noise, 40 m accuracy | Steps do not jump back |
| `wrong-way` | Walks away for 3 min | Late arrival, next train |
| `transfer` | Ayora to Alginet, Metro 7 then 1 | Two rides; only the first ride's departures are choosable |
| `no-service` | Monday 2026-12-21 03:00 | "No service now", next morning's Journeys |
| `walk-only` | Destination 120 m away | One walking Journey, "Leave now" |

## Known bugs the suite found

- `choose-later-bus`: skipping a departure on purpose still shows "Missed the HH:MM".
- `live-delay`: a delayed train shows "Missed"; past a +3 min slip the lock stops following and the UI starts the Ride while the train is at the stop.
- `gps-loss`: the frozen last fix is not aged, so "Missed" shows during the gap.

## Manual checklist for real devices

The emulator cannot cover these. Check on web, iOS and Android.

- Real GPS: accuracy outdoors, the fix rate while walking, behaviour in a station or tunnel.
- The native location prompt: first run, "Only this time", denied, then re-enabled in Settings.
- Real live arrivals (FGV and EMT): times match the platform board; a delayed train moves the departure.
- Walk the first leg for real: the "Leave within" time and the walk estimate fit your pace.
- Board a real train: Ride starts when it leaves; the stop marker follows the stops you pass.
- Lock the phone and reopen it mid-trip: the trip resumes at the right step.
- Android: back button and the location rationale dialog. iOS: the Xcode Run build looks the same as the website.
