# 32. Departures, Arrivals and Timetable on the train boards and the airport

Date: 2026-12-28

## Status

Accepted (grilling 2026-12-28; the owner asked for the recommended answers to be taken as given). Built in #461 and released as 1.37.0: the data (#463, #467), the three tabs of the Renfe boards (#464: Arrivals from the bundled timetable), the All-trains Boards' arrivals and fallback (#465), the Timetable tab of the train boards (#466) and of the airport (#468), and the search of the train boards (#473). It changes [ADR-0021](0021-renfe-station-sheet-matches-metro.md) decisions 3 and 4, [ADR-0024](0024-all-trains-boards-at-valencia-nord-and-sorolla.md) decisions 5, 8, 9 and 10, and [ADR-0027](0027-flight-board-for-valencia-airport.md) decisions 4, 9, 13 and 16.

## Context

The Renfe boards had Now and Timetable, the Flight Board had Departures and Arrivals. The owner asked for the same three tabs on all of them. Metro, EMT and MetroBus stay as they are (owner, 2026-12-28).

Facts checked on 2026-12-28:

- Adif's board message already holds arrivals; the app drops them. On the boards recorded on 2026-12-26, 61 of 111 trains at Nord and 15 of 25 at Joaquín Sorolla arrive there, each with an origin and an arrival time.
- Renfe's live station list has departures only (`llegadas` answers 404).
- All 41 long-distance and regional trains on those two boards are in Renfe's AV/LD GTFS with the same times. The copy of 2026-12-17 has trains at both stations until 2027-01-24. Iryo and Ouigo are not in it.
- Aena's list without `dosDias=si` covers 14 days, about 2.2 MB per direction (97 KB compressed). Flights that have left are removed.
- Adif refuses the owner's network since 2026-12-27 (#447), so Sorolla shows no trains there.

## Decisions

1. **Three tabs: Departures, Arrivals, Timetable.** "Now" is renamed on these boards, not kept as a fourth tab. A board opens on Departures.
2. **An arrival is a train that stops here and did not start here,** also when it goes on. Its name is its origin, under "From". An arrival takes no delay or platform from Renfe's `salidas`, which are those of the departure; the same holds for Adif's `delay_out` and departure platform.
3. **An arrival is never red,** because red means almost too late to leave (ADR-0028). The other time rules of ADR-0030 apply.
4. **Timetable has a Departures / Arrivals switch,** which starts on the list the user came from. On the train boards it stands in the heading line, and the controls above it are compact. The three tabs always stay at the top. The whole bar stays wherever at least one full row still shows under it (#466). Where none would (a sideways phone, a small phone at a large Font size), the other controls scroll away with the list, and the hour stepper stays with the tabs where a row still fits under both. In a window up to 500 px high the open day sheet covers the tabs and the header, because too little room is left under them (#469).
5. **Timetable shows the plan only.** The one exception is a cancellation that the live lists of the same sheet already know, so two tabs do not contradict each other.
6. **Timetable rows are `BoardRow`** on these boards. Metro and bus timetables keep their rows.
7. **Trains keep the Service Day; flights use the calendar day in Madrid,** the date on the ticket. Both show today plus seven days.
8. **Renfe's long-distance timetable is bundled** for Nord and Joaquín Sorolla. It fills Timetable, and it stands in for Adif when Adif does not answer. After its last day the app says so and does not guess from the weekday. Where it stands in for Adif, those rows have no live mark, delay or platform, and one line at the end of the list says that live data is missing and that Iryo and Ouigo are not shown (#465). That list also has the Tomorrow line before the first train of the next calendar day in Madrid, as the Adif rows do.
9. **The airport timetable has its own route,** read at most once an hour per direction and location, and only when the tab opens. The server passes Aena's list through unread, and the page keeps only the plan (`src/utils/flightTimetable.js`): numbers, airline, scheduled time and airport. No status, gate or expected time is used, because the copy may be hours old. Reading the list on the server took 31 ms of processor time on a cold isolate (99th percentile, on a Mac), and Cloudflare's free plan allows 10 ([research](../research/airport-flights-sources.md)). Built in #467: `/api/flight-timetable?direction=departures|arrivals` answers Aena's list with the time of its read in `X-Checked-At`, `{"checkedAt":null,"flights":null}` without a good read in the last 24 hours, or `{"off":true}`. A failed read also waits an hour. Requests that arrive together with nothing kept wait for one read.
10. **What is missing is said:** the train timetable has no Iryo or Ouigo.
11. **The airport's timetable has no First and Last chips** (owner, 2026-12-28): Now, the hour stepper and the day sheet stay. Its hours run from 00 to 23, its rows do not open, and Today lists what Aena still has (#468).
12. **The airport's search stays with the tabs.** It is the round button in their row, also at 320 px with the normal Font size, and takes a line of its own where the tab words would otherwise overlap, or when it is focused or filled. It filters the chosen day of the timetable and keeps its text over the tabs. Escape and Android Back close the day sheet, then clear the search, then close the board (#468).
   - 2026-12-31 (#542): the row also holds the notice block and may wrap at 320 px. The search is a 34 px round button there, or a field where the row has spare width.
13. **The train boards have the airport's search** (#473): one component (`BoardSearch.jsx`) and one text match (`boardSearch.js`). A train is found by any of its numbers, the place in its row (so the origin in Arrivals), its line, product or operator; a row with no operator is Renfe's. A place is also found by the Spanish or Valencian name where `fuzzySearch.js` has the pair. It filters the list on screen, offers the other list's matches from Departures and Arrivals, and keeps its text over the tabs. In Timetable it works with the chips, and Last trains still marks the last train of the whole day. Escape and Android Back close the day sheet, then clear the search, then close the board; with a journey open they do what they did before. The typed text stays in the board: not sent, not stored.

## Data (#463)

`src/data/renfe/avld.json` holds the long-distance trains, one row per train. How the feed's trips become rows:

- **Parts of one train** (same number): a part whose stops another part contains is a short working, and of the rest the lowest part digit of the trip id names the terminus.
- **Second numbers** (AVE 05951 = Avant 34951): the same time at the station, and the stops of one inside the other.
- **Also a Cercanías train** that day: left out, because its C row shows it. That is a shared number with a time at the station at most 15 minutes apart (the real twins are 0 apart, while AV/LD 35414 and the C6 35414 are 416 apart), or, without a shared number, the same time at the station and at the same two neighbouring stations, each within a minute (Alcoi 14415 = C2 24037). The C row carries the C trip's destination, not the longer one.
- **After the last day of the Cercanías calendar** the feed still lists long-distance trains, so there the weekday decides which of them are C rows.
- **Names** are Adif's where the feed spells a station differently (`scripts/renfe-adif-names.json`).

- 2026-12-31 (#524, owner): the train boards, like the Metro and bus stop boards, have one row of buttons in place of the chips and the hour stepper (first, now, last, calendar with the day shown). The row takes the stepper's place in decision 4, and there are no hour steps there. The airport is unchanged (decision 11).

## Alternatives

- **Four tabs, with Now:** Now and Departures would be the same list.
- **Two timetable tabs, or one mixed list:** four labels do not fit a small phone, and a mixed list needs a direction on every row.
- **Adif's list as the timetable:** it reaches about 16 hours ahead, and Adif can refuse us.
- **Aena's 14 days in the 30 s answer:** about seven times the data for a tab that few open.

## Consequences

- Joaquín Sorolla shows Renfe's trains also without Adif, but no delay or platform for them.
- The Renfe data must be refetched before its last long-distance day, or those rows end.
- The app shows more of Aena's data. The off switch covers the new route too.
