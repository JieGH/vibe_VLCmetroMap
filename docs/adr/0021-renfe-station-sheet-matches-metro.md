# ADR-0021: The Renfe Station board and the Train tab match Metro

Date: 2026-12-17. Status: accepted. Decisions 3 and 4 are changed by ADR-0032: the tabs are Departures, Arrivals and Timetable; the Timetable lists departures or arrivals in `BoardRow`s (ADR-0032 decisions 4 and 6), with the long-distance trains at Nord and Joaquín Sorolla (#466). Decision 3 is changed by ADR-0028: Renfe boards have the row and colours of the Flight Board, no longer the rows and countdown colours of the EMT stop board. Amends ADR-0020 decisions 12 and 16 (board) and #216's cut of the Timetable tab and Get me here.

## Context

The station sheet had three tabs (All, Metro, EMT). Renfe showed only as Connecting Trains under Metro, its cards could not be tapped, and the Renfe Station board was a copy of the EMT stop board without its Timetable tab and Get me here button. The owner asked for one UX across Metro, EMT and Renfe. The owner delegated the grilling answers to the agent's recommendations.

## Decisions

1. **Train tab.** The station sheet gets a fourth tab, Train, after EMT. It shows Connecting Trains at full width and appears only when Connecting Trains has at least one Renfe Station.
2. **All view taps.** Tapping a Renfe Station card opens that station's Renfe Station board, as a Metro row opens its station. The Connecting Trains header has no tap action, like the Metro and EMT section headers (amended 2026-12-17: the first draft had it switch to the Train tab; #230 said to match the other headers).
3. **One board.** The Renfe Station board is built from the parts the EMT stop board already uses: same rows, countdown colours, Now/Timetable tabs and the live versus "scheduled" marking. No third copy of the layout.
4. **Timetable.** Every Cercanias Renfe Station gets a Station Timetable from the bundled `src/data/renfe/` data, with the Metro day stepper (today plus seven, Service Day from 04:00). Regional trips stay off (#221). Past the data's last day the tab says there is no timetable until the next refetch.
5. **Get me here.** The Renfe Station board gets Get me here. It plans a Journey to the station by the existing modes (walk, Metro, EMT, MetroBus). Renfe as a Journey mode stays #220.
6. **Map.** Tapping a Renfe Station on the map opens the same board; tapping a Renfe Train keeps its train panel.
7. **Station lines (2026-12-17).** Station line badges count Cercanias trips only; Regional-only stations (`lines: []`, for example Teruel) are map-only, kept for Regional train names.
