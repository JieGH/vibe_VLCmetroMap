# Live tracking audit, stage 1 (2026-12-01)

Audit only: no app code changed. **M** = measured or replayed on the real modules. **I** = inference.

## Answer in short

1. Names are a small part. 90 SAE spellings on 44 lines: 87 match, 3 miss (63 both ways, 98 to Cabanyal): 163 of 7,852 listed weekday departures (2.1%; overlapping calendars inflate both). GPS names: 43 of 45 match, 2 miss (63 to the centre, 35 to C. Arts).
2. The larger faults are identity and time, on every line: the Board card and the marker follow different buses (F1 to F3), live is asked every 40 s instead of 20 s (F5), and an opened Journey outside the plan's first three gets no live data (F6).
3. No SAE spelling or GPS trayecto matched two headsigns. The false matches are elsewhere: metro "Torrent", variants that skip the alighting stop, C1 and C3 names shared by two routes, and GPS picks of another bus (F7, F9, F10).

## Data, budget, limits

- SAE: 250 answers logged (budget 260), no refusal, no error. One request cut off when the first recorder was stopped may be unlogged: at most 251. GPS: 37 (40). FGV: 17 (20).
- The instruction "no more network; 166 SAE and 20 GPS are enough" came after a second, already authorised run had finished (10:33). Those 84 + 17 answers were on disk. They are used here. No request was made after it.
- The recorder spaced requests 3.02 s apart. It started at once when restarted, so one pair at the restart may be closer; the answer log cannot tell (its smallest gap, 1.88 s, is between answers).
- Files: `records.json` (parsed answers), `census.json`, `census.md`, `replay-output/` (the output of every script). Run `node <script>.mjs`; none uses the network. `crawl.py` and `fgv.py` do: do not run them.
- The replay clock is the recording's. The user stands at the stop. Rows before a gap over 4 min at a stop are dropped (`sim.mjs`).

## A. Census (`census.mjs`, full table in `census.md`)

| | Count |
|---|---|
| Lines / headsigns in the timetable | 44 / 91 |
| SAE (line, spelling) pairs | 90: 87 right, 3 missed, 0 ambiguous, 0 without a timetable line |
| SAE rows of both recordings | 3,035 right, 122 missed, 3 at a stop where that name does not leave, 2 at a last stop |
| GPS trayectos | 45 on 26 lines: 43 matched, 2 missed, 0 in the wrong direction (checked by motion) |
| Timetable headsigns seen moving in GPS by name | 43 of 91 |
| Lines never seen in GPS | 18: 4 6 7 8 9 13 25 28 31 32 40 59 64 70 71 73 98 C1 |

| Line | Feed name | Timetable | Class |
|---|---|---|---|
| 63 | SAE `C. Burjassot` | `Campus de Burjassot` (47 departures) | missed |
| 63 | SAE `Est. del Nord` | `Bailén - Ermita` (45) | missed |
| 98 | SAE `Est. Cabanyal` | `Estació del Cabanyal` (71) | missed |
| 35 | GPS `Est. del Nord - Ctat.Art i C.` | `C.Arts i Cièn` (71) | missed, GPS only; motion 41 forward, 1 back |
| 63 | GPS `C. Burjassot - Est. del Nord` | `Bailén - Ermita` | missed, GPS only; motion 4/0 |
| 60 | SAE `Torrefiel` at 2277 (2 rows), 28 one row there | only the other direction leaves | label already flipped near the terminus; live lost there |
| 98 | `Pass. Marítim` | weekend only | not seen today; seen in an older sample |
| 96 | GPS `Especial IDA` | none | no timetable counterpart, harmless |
| C1 | `Cntr.Històric` | both directions | one name, two directions; only the stop tells |
| C3 | `Campanar` | two opposite routes (231>1265, 229>1266) | same |
| night lines | | none in the timetable | not seen |

Every weekday headsign has SAE evidence, through a match or one of the three misses. GPS directions not seen are "not seen", not fine.

Normalisation: case, accents, dots and spaces are handled (`P.Ajuntament `, `Hosp. Clinic `, `Tres Creus -  La Marina`). No HTML entity and no line-code alias or leading zero seen. Abbreviations are not handled: the cause of all misses. `<minutos>` holds `HH:MM:SS` for far buses (4 of the first 935 rows, line 23; 7 in the older capture). The parser reads only `HH:MM` in `<horaLlegada>`, so the row is dropped.

Metro: 91 FGV rows, every destination equals a headsign. One false match: L1 `Torrent` is taken as `Torrent Avinguda`. A train that ends at Torrent is offered as live for a ride to Torrent Avinguda (`checks.mjs` 8, 9).

## B. Every matching place

| Place | Matches by | On a miss | On a wrong match |
|---|---|---|---|
| `emtArrivalService.js:120` time | text | `HH:MM:SS` row dropped | - |
| `emtArrivalService.js:98` "Pròxim" | 30 s from the answer | - | 63 stayed Pròxim for 3 min: the 30 s restart at each answer |
| `emtArrivalService.js:252` cache | 20 s from the answer | asked every 40 s (F5) | - |
| `useLiveJourney.js:19-21` targets | plan order | no live for the opened Journey (F6) | - |
| `useLiveJourney.js:79-80` clock | `plannedAtMin` floored | timetable minutes up to 59 s too long; live ones right; merge margins shifted | - |
| `liveJourney.js:56` `rowsOf` | line + `sameTerminus` with the next 4 departures | row dropped, timetable shown | short working accepted (F9) |
| `liveJourney.js:36` `covers` fallback | any unknown name covers the line | not reached for names: `rowsOf` drops them first | - |
| `liveJourney.js` one vehicle | 0.5 min | - | two bunched buses become one (I) |
| `liveJourney.js:135` lock | 3 min of the FIRST minute | card frozen (F2) | a neighbour within 3 min taken (F3) |
| `tripProgress.js:156` held | once per Leg | never moves | F1, F2 |
| `tripProgress.js:159` waiting | good fix, 25 s, 65 m | clock boards (F1) | - |
| `busMarkerTarget.js:88` | 3 min of the LAST row, with `sameBus` | keeps the old row | - |
| `busMarkerTarget.js:89` neighbour | siblings | card and marker part (F3) | - |
| `busMarkerTarget.js:101` move | only to a LATER departure | stays on another bus (F1) | - |
| `busMarkerTarget` tombstone, seq | journey, leg, choice | - | no fault found |
| `busRoute.js` candidates | headsign, stops, nearest start | no marker; 109 of 109 patterns have a route | minutes of another variant (known shortcut in the code) |
| `busShape.js` | first shape that fits in order | no marker | no fault found |
| `busGps.js` `matchesDirection` | terminus after the last " - " | GPS lost (35, 63) | C1, C3: by name both directions fit |
| `busGps.js:51` clock | median row | - | a lone row 31 to 60 min old, first seen by this phone, is believed to be 18 s old (`checks.mjs` 6; not seen in real data) |
| `busGps.js:59` partial | under half of the last good | a real drop from 5 to 2 serves the old snapshot 3 min, GPS off from 90 s (`checks.mjs` 7) | right on the real partial answer recorded at 10:21 |
| `busGps.js:128` TTL | 30 s = the timer | a poll early by 1 ms is skipped: 60 s (F5) | - |
| `busPosition.js:90` first stop | hard limit, no hysteresis | flicker (F4) | - |
| `busPosition.js:107-115` pick | 800 m, only one, 250 m back | GPS dropped | another bus drawn (F7) |
| `busPosition.js` held | furthest place | an early jump blocks GPS later (F8) | - |
| `busMarkerMotion`, `busMarkerLayer` | - | disc off the map: the label stands at the stop, as designed | no fault found by reading; not run in a browser |
| `OnTrip.jsx:162` next chip | same line and headsign as the row | card frozen: no row, so no next chip | - |
| `stationTimetable.js:154` board fill | exact, else by line | unknown name gates the whole line (right) | at a stop with both directions it hides the other one (I) |
| `boardingMotion`, `onRoute` | fixes along the line | - | `onRoute` boards a person who walks to the next stop (case 9 G; as designed) |

## C. Case studies

**1. Line 98** (1489, `case-98.txt`) M. 10:26:55 SAE 8 min, card "3.2 timetable", hollow marker. Right: 8 live. Cause: the name. Same at 1755 on 2026-11-30: SAE 16, app 5. With the alias (`alias-on.txt`) live works; the card then freezes after the first bus (F2).

**2. Line 63** (1566) M. 10:27:37 SAE Pròxim, app "5.4 timetable". Cause: the name, SAE and GPS. Alias fixes the SAE rows.

**3. Line 19 flicker** (1590, `flicker19.mjs`) M. The stop is 10.48 timetable minutes from the first stop. `busPosition.js:90` returns "none" while more than that is left. With SAE holding 11 min (bus waiting at its terminus) and asked every 40 s, the countdown falls under 10.48 after 31 s, the disc shows for 9 s, the next answer says 11, it goes. Replay: on 10:11:08, off 10:11:17, every 40 s. The log: on 10:11:27, off 10:11:37, on 10:12:08, off 10:12:18, on 10:12:48. Asked every 20 s it never appears. SAE rows of those minutes were not recorded: I. A pass over 10.48 is certain from the code; the 40 s period fits only F5.
Same stop, worse: from 10:14:37 to 10:16:23 the app drew "Live position" for the 10:21 bus on a GPS bus that passed at 10:27:40. SAE dropped the 10:21 bus at 10:21:20. It was the next bus (F7).

**4. Line 32** (2227, no GPS) M. Arrival stretch, then dashed from 5 min. Card and marker agree. No fault.

**5. Frequent lines** (16, 99, `truth.mjs`) M. Of 497 GPS picks made without history, 155 could be followed to the stop; 12 were another row's bus: 9 the single line 19 event, 2 on 99, 1 on 16. The same fix was drawn for two rows of one answer 11 times in 477 (`wrongbus.mjs`). Without the line 19 event: 3 of 146.

**6. Hand-over** (99 at 1566, 35 at 599, 19 at 1590) M. The bus leaves SAE: the marker goes 20 s later and takes the next bus. The card stays on the old minute, "Arriving", with no next chip, up to 10 min, then becomes Ride. 19: frozen from 10:21:20, Ride at 10:31:37, user still at the stop, good fix. Cause: F2.

**7. Circular C1, C3** M. The stop decides the direction in all but the terminus, so times are right. C3 GPS `Campanar - Ed. Bosca` matches one headsign and moves the right way. No C1 GPS and no GPS ending in `Campanar` was seen on C3: a wrong-direction pick is possible, not observed.

**8. Variants** (`variants.mjs`) M. Line 10 from 2277 to 563: only the 35-stop variant (78 of 81 trips) goes there; every live "Sant Marcel.li" row is offered. Lines 10, 62, 73 differ today; 8 lines have such (board, alight) pairs (10: 168 of 1,301). On 62 and 73 both variants are listed at about equal counts: probably overlapping calendars (I), so which one runs is unknown.

**9. Board card "Arriving", marker 10 min, then Ride at the stop** (16, 92, 32b; `case-boarded.mjs`, real stops of line 16) M.
- a. At the stop an EARLIER bus is catchable (Pròxim). The Board step takes it and holds it (`tripProgress.js:156`). The marker already follows the later bus and may only move to a later one (`busMarkerTarget.js:101`). Two buses on one screen. 32b shows it in one image: card "Arriving, 6 min", marker "6 minutes".
- b. The earlier bus leaves SAE. The hold has no row: card frozen at "Arriving", no live sign, no next chip (L16-03).
- c. No good fix for 25 s: `waiting` is false, the held minute has passed, the clock boards (`tripProgress.js:159-160`). The heartbeat (`liveTracking.js:163`) is not a timer: it runs only when the platform delivers a reading. The emulated browser delivers one per change.
- **Is it today's onRoute? No.** Runs A to E give the same output with onRoute on and off (it was taken out in memory; the rest of the uncommitted change to this file is unused then). Control G, which only onRoute can board, differs, so the switch works. F boards either way (`boardingMotion`).
- **A real phone:** yes. C: a reading every 5 s at 80 m accuracy (limit 65 m) boards at 10:15:53, before the bus row is over. B and D (good readings every 5 s or 30 s): no boarding in the 100 s replayed, but a. and b. still happen, and after 10 min Ride (case 6). With a reading every 30 s the fix is stale 5 s of each 30: boarding then depends on when a tick falls (I).
- The SAE rows of 16 at 1151 were not recorded. They are inferred from the list (2 min), the arrival 10:23 and the dot. For 92 and 32b the PNGs show the live rows.

**10. Line 93, 10:20:40** (`case93.mjs`; rows read off the PNGs, I; code path M). 10:16:29 and 10:19:40: two live buses 1 min apart. 10:20:40: one row, 4 min. The marker's neighbour rule says that row is the second bus, the followed one vanished, so it counts down its old row ("Last known", row over 90 s). The card takes the nearest row within 3 min. Two identity rules for one row. Also in the replay: the lock prefers the SECOND bus of the pair by 10:17:45 because its anchor does not move. Which bus was real is not known. SAE drops and re-adds rows of bunched buses at 1489 as well.

## D. Numbers

- `quantify.mjs`, 358 (stop, direction) cases at the first answer recorded: card without live 12 (10 of them the three misses). With aliases 2.
- Plan drawn before the first live answer: in preview the marker stays on another, timetable bus in 60 of 358 (17%). On trip with the Board step held before the answer: card frozen in 149 of 358 (42%). These are upper bounds: they need that order. It is the normal order when SAE was slow or failed, and for F6.
- Live drift over 3 min from the first reading: 17 of 241 buses in 6.5 min (7%), 3 of 53 today: the lock loses them.
- `ladder.mjs`, 282 departures, ticks of 5 s: GPS 4,330, arrival 6,818, none 7,384. GPS refused by: DISAGREE 1,827, two near fixes 633, first stop with a fresh fix 2,840 (mostly other buses), behind the dot 121. 8 forward jumps over 400 m; 38 ticks blocked after them.
- 2,117 of 2,178 (line, stop) pairs have one headsign only. A bare stop rule is still not proposed: it accepts short workings.

## E. Findings and plan, ranked

| # | Severity | Finding | Smallest correct fix | Files | Tests | Wrong-match risk | Evidence |
|---|---|---|---|---|---|---|---|
| F1 | critical | card and marker on different buses; marker cannot move earlier | marker follows the Journey's chosen departure when it is another one, earlier too | busMarkerTarget | case 9, 92, the 60 cases | low; drift under 3 min must not count as another | safe |
| F2 | critical | the hold keeps its first minute: frozen card, then Ride at the stop | move the hold's minute with its matched row; when its row is gone and it is past due, hold the next departure | tripProgress, liveJourney | case 6, lock.mjs, drift | medium: a neighbour | move: safe. Release rule: needs the owner (what the card shows) |
| F3 | high | two identity rules (card, marker) | one shared "same bus" step with siblings, the result used by both | liveJourney, busMarkerTarget | case 10 | medium | structure safe, rule needs more data |
| F1b | high | the clock boards without a good fix, though the last fix is at the stop | do not board by the clock while the last known place is the stop (time limit); make the heartbeat a timer only if the watch is alive | tripProgress, liveTracking | case 9 A, C | none | tripProgress part safe; a timer heartbeat can hide a dead GPS: field test |
| F5 | high | SAE every 40 s, GPS 30 or 60 s | 1 s of slack in both TTLs (as `REFRESH_MS - 1000` already has) | emtArrivalService, busGps | cadence.mjs | none | safe. Doubles SAE requests to the DESIGNED 3 per minute: tell the owner |
| F6 | high | opened Journey 4 and later: no live for its first bus | add its first Ride | useLiveJourney:21 | targets.mjs | none | safe; 1 stop more |
| F4 | high | first-stop flicker | keep a GPS bus already shown for this departure; no new one before the limit | busPosition:90 | flicker19 | low: needs ownGps | safe for hysteresis; GPS before the limit needs data |
| F0 | high for 63, 98, 35 | names | aliases per line and headsign, one strict matcher: equal after normalising, or listed. 5 aliases (63 x2, 98, 35, and 67 `El Pouet/Campanar`, which works today only by "contains") resolve all 90 and 45 to exactly one (`strict.mjs`) | terminusName + new data, callers pass the line; generator keeps it | census as a test | lowest of all options | safe. Shown names unchanged if the alias is for matching only |
| F7 | high | GPS of another bus | assign fixes to all rows of the answer in order; a fix used by one row is not used by another; refuse when the row and the fix speed disagree | busPosition, busMarkerTarget | truth.mjs | it lowers it | needs the full-day recording. The sibling distance test alone does NOT catch line 19 |
| F8 | medium | a jump forward blocks GPS for the rest | let a fresh GPS bus of this departure reset the held place | busPosition | case 3 | medium | needs data; visible (the dot goes back): owner |
| F9 | medium | live row of a variant that skips the alighting stop; metro Torrent | metro: strict equality, safe. Bus: no name tells the variant; mark as unknown or use the timetable's variant at that time | terminusName, liveJourney | variants, checks 9 | lowers it | metro safe; bus needs data and the owner |
| F10 | medium | C1, C3 GPS direction by name | take the origin of the trayecto too | busGps | - | lowers it | not observed: needs data |
| F11 | low | `HH:MM:SS` dropped | read it from `<minutos>` | emtArrivalService:120 | checks 5 | none | safe |
| F12 | low | partial rule 3 min; lone old row read as 18 s | accept the second equal smaller answer; check age against the row's own clock | busGps | checks 6, 7 | low | partly safe |
| F13 | low | planned minute floored (59 s) | keep seconds | useLiveJourney, useJourneyPlan | - | none | code reading |
| F14 | low | 60 and 28 label flips at the last stops | alias at that stop only | data | - | medium | 2 rows and 1 row: needs data |
| F15 | low | stop 687 name has broken letters (`Marqu??s`) | correct the data | emt_stops.json | - | none | safe; visible text: owner |

Order: F5, F6, F11 (small); F1, F2, F1b together (one change, card and marker); F0; F4; then record a day for F7, F8, F3. F0 alone makes 98 hit F2: do not ship it first.
Visible changes that need the owner: what the card shows after its bus left (F2), a dot that goes back (F8), "unknown variant" (F9), F15.

## Not verified

No browser run, no real phone, no full day, no night, weekend or peak. Case 9 (16) and case 10 use inferred SAE rows. GPS identity has a truth for 155 of 497 picks only. Night lines, lines 24 and 25 variants, weekend 98: not seen. The app test suite, lint and build were not run (no app code changed). `pick_stops.py` fixes the stops by one greedy order.
