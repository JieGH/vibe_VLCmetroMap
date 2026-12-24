# On trip ignores where the user is (field report 2026-11-30)

Status: fixed (#186). Trip: bus 71, Barques - Plaça de l'Ajuntament to Ramon Llull - Campus Tarongers, then a walk to UPV. iPhone, 5 screenshots (kept out of the repo: they show a real location).

## What the user saw

| Screenshot | Time | User is | App says |
| --- | --- | --- | --- |
| IMG_4812 | 10:11 | on the 71, past the boarding stop | Walk to Barques; next 71 in 10 and 20 min; arrive 10:42 |
| IMG_4813, 4814 | 10:16 | on the route, at the river | Walk 1250 m (18 min) back to Barques; board in 2 min; "Missed the 10:10"; arrive 10:39 |
| IMG_4815 | 10:23 | at Blasco Ibáñez - Suècia | Ride (correct stop), but the map draws a walk from the bus back to Barques |
| IMG_4816 | 10:30 | off the bus, on the campus | Ride, "get off here"; final walk still 500 m, 8 min; arrive 10:39; the old walk line is still drawn |

## Expected

- The step follows the fix, with the timetable as the fallback when there is no good fix.
- A user moving along the ride line past the boarding stop is riding. The app never sends them back.
- The walk to the boarding stop disappears from the map once it is done.
- After the get-off stop, the final walk is current and its metres and minutes count down. At the Destination, the trip ends.

## Reproduce

```
npx vitest run src/components/journey/journeyBoarding.test.jsx src/services/journeyPlanner/tripProgress.test.js
```

About 6 s. `journeyBoarding.test.jsx`: real planner, live layer, On trip UI and walk router; scripted bus, GPS fixes and SAE rows (the 12 field-report cases, and a walk after a Ride with lost or weak GPS). `tripProgress.test.js`: the pure reducer, with the cases that must not board or alight (walker, jogger, wrong way, GPS spike, far from the stop, loop line, no fix, sleeping phone, noise). Before the fix 11 of the 12 field-report cases were red.

A replay of B (10:21 bus held, then predicted for 10:18) gives nearly the same screens:

| Time | Replay | Screenshot |
| --- | --- | --- |
| 10:11 | walk; board 9 and 19 min; arrive 10:41 | walk; 10 and 20 min; arrive 10:42 |
| 10:16 | walk; board 2 min; "Missed the 10:10"; arrive 10:39 | the same |
| 10:23 | ride; arrive 10:40 | ride; arrive 10:39 |
| 10:30 | ride, 10 min left | ride, 10 min left |

## Causes (as found)

Root: `tripProgress` (`src/services/journeyPlanner/tripProgress.js:33-39`) decides Board and Ride by the clock alone. Position only completes a Walk, and only within 40 m. The GPS dot on the stop list does use the fix (`tripDot.js`), so the dot and the step disagree.

| Id | Symptom | Cause |
| --- | --- | --- |
| A | Bus leaves early, user on board: Board goes back to Walk | A Walk is done only while the fix is within 40 m. Nothing remembers that the user reached the stop or sees that they move along the line. |
| B | At the stop, bus arriving: app holds the next bus (10:21) and says "Missed the 10:10" | `walkTo` (`walkPace.js:24`) rounds the walk up, so 12 m costs 1 min. SAE "Pròxim" is 30 s. The bus at the stop is then "not catchable" (`liveJourney.js:116`) and the lock in `useLiveJourney.js` holds the next one for the whole trip. |
| C | No fix within 40 m of the stop: never boards | Same 40 m test is the only way to lock a departure. Each minute the walk grows and the Journey moves to a later bus. |
| D | Walk line from the bus back to the start, on Walk and on Ride | `useJourneyRoutes.js:36-50` re-routes Leg 0 whenever the fix is 30 m off it. It does not look at the current step. `buildJourneyOverlay` draws every Leg, done or not. |
| E | Off the bus or at the Destination: still Ride, final walk frozen | A Ride is done only at its arrival minute. `OnTrip.jsx` counts metres down only for the current Walk, and `liveJourney.js:93` re-times only Leg 0. |
| F | Bus late with no live row, user still at the stop: shown as riding | A Board is done at its departure minute, wherever the user is. |

B caused this trip's wrong bus; D and E are independent of it. Evidence for B: with the rounding removed, all three B tests stop failing and the other eight do not change. Not proven: the phone's fixes and SAE rows were not recorded, so B is the best match, not an observation. C cannot explain 10:16: with an 18 min walk it would not show a bus in 2 min.

`CONTEXT.md` ("Live Journey") says it "does not detect that the user has boarded". A fix for A, C, E and F changes that definition.

## How it works now

- `useLiveJourney` keeps one trip state per trip and advances it on every fix and tick (`advanceTrip` in `tripProgress.js`). JourneyUI and OnTrip read the same `progress`.
- Steps never go back on their own. A good fix is fresh (25 s), accurate (65 m) and real (not the plan origin): the stop-list dot uses the same rule.
- Walk to a boarding stop: done within 40 m of it, or with no good fix once the departure has passed, or on boarding motion.
- A Walk after Leg 0 is re-timed from its last good fix since the Ride ended, at the minute of that fix. With none it runs on its planned minutes from when the step began. So the clock always ends it, and the arrival does not slide when fixes stop. Leg 0 is re-timed from any fix, as before, with one exception (#330): when it walks to a Metro or Renfe stop, its last good fix was within 150 m of that stop and is older than 25 s, it runs from that fix too, so the clock can end it (a Metro entrance loses GPS). Not after a sleep: when the app wakes (a tick over 1 min after the one before) it waits 25 s for a fix first, and not while the latest fix, whatever its age and accuracy, puts the user clearly outside 150 m (distance minus accuracy). The trip does not advance while the app is hidden, because GPS is paused then. A bus stop keeps the old rule.
- Boarding motion: good on-line fixes over the last 2 min gained 150 m or more past the boarding stop at 3 m/s or more, at least 0.6 of the distance moved, backed by 3 fixes. Somebody going the other way and a lone GPS spike do not board.
- On-route boarding (also Walk step): the last 3 good fixes (distinct times, 8 s or more apart, the latest under 25 s old) are each within 60 m of the Ride's line, at its second stop (within 40 m) or further, and over 60 m from the boarding stop. Then the Ride starts, whatever the departure time or speed (a walker, or somebody standing still after the phone slept; the bus came early or untracked is assumed). Fixes are matched to the line segment nearest the previous one, from the boarding stop, so a loop line does not put somebody at the stop on the route. On the Walk step there must also be a fix within 150 m of the boarding stop earlier than those 3, and 150 m or more gained along the line since it, so a walk back from further on to the stop never boards. Fixes fire every 2 to 4 s while moving and as a heartbeat every 10 s while still, so 3 fixes take 8 to 20 s.
- The fixes are cleared when a Ride ends. After a Ride, motion boards only when the user was within 150 m of the boarding stop since then, or the step is 10 min old (a phone that slept). The first Ride has no such rule.
- A Leg with no catchable departure (every listed one leaves before the user reaches the stop, or is cancelled; `liveJourney` sets `noDeparture`) is never boarded by the clock, from Walk or Board; boarding motion still boards it. On the Walk before a Leg and at its Board, `noDeparture` is judged against the arrival at the stop without platform time: a departure still due only prevents `noDeparture` (the choice of departure still counts platform time, so the one planned on can be a later one). A tight last Transfer (arriving 1 min before the last train) goes to Ride by the clock, as before #331. A departure held while it was catchable and then gone from the feed (not cancelled) keeps the clock and its own minute, so the wait counts from it (Metro underground, a bus boarded without GPS). The Board card says "End of service" (`serviceEnded`) only when the planner's list ran to the end of the day (`listEnds`, also when exactly 4 remain) and every non-cancelled departure, at its live time, has passed; a bus row with no live time waits `SERVICE_END_GRACE_MIN` more, as the stop board does (the note can switch off and on when the live row of the last bus leaves the feed for that grace: known, not fixed). A cut list says nothing. `stale` on the Journey is derived from the Legs' `noDeparture`. Tests: `journeySim.test.jsx`, `renfeLive.test.js`, `tripProgress.test.js`, `boardHold.test.js`, `plan.test.js`.
- Board: done on boarding motion or at the departure time. A bus whose last good fix (also when it went stale or poor since) is within 150 m of the stop, and not nearer the get-off stop, waits, at most 10 min past the departure. With no good fix at all, and for Metro, the clock decides. The departure waited for is held and its minute moves with the row the live list matches to it (the identity step of `liveJourney.followRow`, shared with the bus marker); when a newer answer of the stop lacks it and it is 20 s past due, the next departure is held. Tests: `boardHold.test.js`, `liveTracking.replay.test.js`.
- Ride: the effective departure follows the fixes (now minus the timetable offset, adopted when it moves by more than 0.5 min), and the arrival with it. Done when the get-off stop was seen and the user leaves it or 45 s pass, or at the arrival time.
  - Seen: a fix within 40 m on the last stretch (second to last stop onward). A fix past the end of the line counts as at its last stop, so the arrival is now and the Ride ends.
  - Leaving: over 60 m away, and further than the fix before. Coming to the stop is not leaving.
  - A good fix on the line before the stop moves the arrival (in half-minute steps; 40 to 60 m short of the stop, at once), at most 15 min past boarding plus the ride time.
- Final walk: done within 40 m of the Destination, or with no good fix at the arrival time.
- `liveJourney` takes the current step: Legs before it stay as planned (their "Missed" note kept), the current walk is re-timed from the fix whichever Leg it is, a Board counts from when the user got to the stop, and the departure waited for is held per Leg (also a Transfer).
- The map: `useJourneyRoutes` re-routes the first walk only while that walk is the step (not once arrived); `buildJourneyOverlay` on a trip leaves out walks already done.
- The walk to a stop counts the exact walk (not the minutes rounded up) and only the platform time within 40 m of the stop, so a bus that is just arriving is catchable (B).

## Known limits

- A bus is boarded when the fixes show it moving, about 20-40 s after it leaves. A line that runs under 3 m/s over 150 m (a jam, slow stops) delays it.
- A cyclist on the line's street, faster than 3 m/s, counts as a rider.
- A route that drives past its get-off stop on its last stretch and loops back ends early. Known: bus 23 to Carrera del Riu (1.9 min), bus 92 from Jardí Botànic to Campanar - Monestir de Poblet (1.1 min) and bus 19 to Periodista Azzati (about 1 min, every ride).
- A same-stop Transfer with no minute to spare: the user gets off seconds after the next departure minute, so the app waits for the one after. If that bus then runs under 3 m/s, or leaves the line through the stops by more than 250 m, the Ride starts minutes late (bus 62, 64, 99; more when vehicles are late).
- On a route that passes its get-off stop twice, a phone that sleeps from before the first pass until it is off can hold the Ride up to the 15 min cap.
- Metro boards by the clock: a train 5 min late with no live row shows as a Ride 5 min early.
- A phone that sleeps through a Transfer and wakes on Ride 2 boards only once the step is 10 min old.
- A walk to a stop with no coordinates ends only by motion. The planner offers no Journey with such a stop (2313 in the data).
- A Ride ends at the latest 15 min past boarding plus ride time, even if the user is still on a bus that late.
- The phone's fixes and SAE rows of the field trip were not recorded: B is the best match, not an observation.
- A re-plan that changes the Journey id mid-trip restarts the steps (the trip state is keyed by id).
