# 28. One colour language for the Flight Board and the Renfe boards

Date: 2026-12-23

## Status

Accepted (grilling 2026-12-23; the owner chose the design from a picture and asked for the recommended answers to be taken as given). Built in #313 to #316, tracked in #312; not yet checked on a phone or at a station (#318). Changes [ADR-0021](0021-renfe-station-sheet-matches-metro.md) decision 3 (countdown colours), the look in [ADR-0025](0025-cancelled-trains-and-service-notes.md) decision 2 and [ADR-0027](0027-flight-board-for-valencia-airport.md) decision 5. Values and states: [board-colours.md](../design/board-colours.md). Partly changed on 2026-12-26 by [ADR-0030](0030-station-boards-read-like-a-spanish-station-screen.md) (the row, the `number` role, and, when #374 is built, the time and the 60 minute countdown).

## Context

On the Flight Board every row was equally loud: the strongest colour was on the flight number, and "Last call" had the green of "Boarding". The Renfe boards show the same kind of facts (platform, delay, cancelled) in small grey text. Their countdown uses the heat ramp of Metro and buses, where orange means "2 minutes" and green means "far away", while on a flight orange means late and green means go.

## Decisions

1. **Identity Colour and Status Colour are separate.** Operator and line colours stay in the first column. Everything else uses a Status Colour with one meaning. Without this rule Iryo's red badge would read as an alarm.
2. **Seven roles** (place, go, change, hurry, off, past, number), written once as CSS variables for both themes and checked by a contrast test that reads those variables. At least 4.5:1, also on an opened row.
3. **Every Renfe surface follows:** the All-trains Boards of Nord and Joaquín Sorolla, the other Renfe Station boards, the Connecting Trains cards and the train panel. A train looks the same wherever it shows.
4. **Renfe countdowns leave the heat ramp.** Red within 2 minutes, orange when late, else normal text. The cost: in the station sheet, Connecting Trains stand beside Metro and bus rows that keep the ramp.
5. **One row for flights and trains**, a shared component, not a second copy (ADR-0021 decision 3 still holds in that sense). Metro, EMT and MetroBus keep their row.
6. **The scheduled time always stays visible** beside a changed one, for trains too.
7. **A cancellation looks the same for both:** struck through, a label, the scheduled time kept (struck through as well since 2026-12-26, owner's decision). On the Renfe boards the word no longer replaces the time. The rules of when something counts as cancelled do not change.
8. **Flights you can no longer catch go quiet**, although the owner had asked for no grey: here it is what makes the others stand out. Trains leave the list when they depart, so they have no such state.
9. **No operator logos for trains.** ADR-0024 decision 14 stands.
10. **No switch.** Features in development normally get one, but here it would mean keeping two row designs. Each step is one commit that can be reverted.
11. **Metro, EMT and MetroBus are not touched.** Their look is the owner's fine-tuned design; whether they follow is decided after the field test.

## Alternatives

- **Keep the heat ramp on Renfe boards:** no change beside Metro rows, but orange would mean both "soon" and "late" in one row.
- **See-through label fills:** simpler, but they fail contrast on an opened row in the dark theme.
- **Change every board at once:** the most consistent, but it changes the busiest screens before anyone has used the design outdoors.

## Consequences

- Rows on the Renfe boards get taller (41 px before; about 65 px on average at Nord on a 390 px phone, because long names wrap), so fewer fit on a screen. Nord lists more than 90 trains.
- Yellow appears on every row with a known platform. We expected that to be most rows at Nord. It is not: Adif names the platform only shortly before departure, so three saved real boards (2026-12-22) had it on 0 to 4 of 83 to 93 departures, plus 2 or 3 where it says BUS. The rule stays.
