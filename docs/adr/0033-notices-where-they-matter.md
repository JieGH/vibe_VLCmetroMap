# 33. Operator Notices on the day, the line and the stop they are about

Date: 2026-12-30

## Status

Accepted and built (#491): the All-night Service (#492, release 1.40.0); the reading of notices, decisions 6 to 9 (#495), the Notice Line for disruptions, changes and special timetables (#496), the Line Mark (#498), the notices about a stop or Station (#499) and the Journeys (#500) (release 1.41.0).

Changed by [ADR-0037](0037-a-status-button-on-every-board.md) (2027-01-01): boards have a Status button that is always there and opens the sheet, in place of the notice block and its cards (decisions 2, 3 and 4).

Changed on 2027-01-01 at the owner's request: the Status button left the top bar, so where this record says "the Status button" it means the boards' one (ADR-0037).

Changed while building, and written into the decisions below: a change comes before a special timetable in the Notice Line (decision 3); the Line Mark is a corner sign and bus stops have the Notice Line too (10); a special timetable changes only what the operator's data lacks (16a).

Not built: a day dot for a notice about a stop, "Special timetable" on Journeys, a warning about a closed stop on Journeys, and the matching of MetroBus stops.

Grilled 2026-12-30; the owner asked for the recommended answers to be taken as given. It changes [ADR-0026](0026-operator-notices-and-network-status.md), which left notices on boards and in Journeys out.

## Context

Operator Notices are only in the Status sheet, so a user who opens a day, a line or a stop does not see that something is different there.

Facts checked on 2026-12-30:

- Metrovalencia announces "Servicio ininterrumpido, desde la noche del 31 de diciembre hasta la mañana del 1 de enero" for all ten lines. It is in the title only, with no date fields. FGV's GTFS feed, downloaded the same day, gives 31 December the same service as 30 December: 1,594 trips, the last one starting at 23:57. So the timetable says the opposite of the notice, and a data refresh does not help.
- The timetable of a Metro Station drives "Last trains", "End of service" and the journey planner.
- EMT's timetable does have its own special service of 24 and 31 December.
- EMT had 14 changes in force or announced, the oldest from 2019. One evening race named 35 lines, which stop at 1,017 of the 1,166 EMT stops.
- EMT writes the hours only in the text ("Entre las 10:00 y las 02:30 h"), and one notice had an end before its start (05/01/2027 to 05/12/2026), so the app hid it.
- The recorder of FGV's incident feed (#297) caught five texts in 7 days: four about delays, one about trains using the other platform at Alameda. The last one read as Disrupted and was listed three times (L5, L7, and both together).
- Opening the Status sheet closes the board on screen.

## Decisions

### Where a notice shows
1. **A notice shows where it applies, and nowhere else:** on its day, its line or its stop. The Status sheet stays the full list.
2. **Normal is silent.** No "everything is running" text on boards: the Status button already says it. With No data the boards say nothing either, and the Status button says No data.
3. **One Notice Line per board at most:** icon, a few words in the user's language, line badges where needed, and "+2" when there are more. Order: disruption, All-night Service, change, special timetable, accessibility. A change that says vehicles take another route for now is called "Diversion" ("Change" is vague). Only the word differs: a route changed for good, a closed stop or new timetables stay "Change", as does a line that has both.
   - 2026-12-30 (#523): on the Metro Station and bus stop boards (the two-tab switch) the line has no row of its own. It is a block to the right of Now | Timetable, in both tabs, with one word (Disruption, Diversion, Change, Special, All night, Access, Info) and no badges or hours; those stay in its accessible name, and the line badges and the words about the timetable also stand at the top of the opened cards. The cards open under the row and the board goes to its top, so they are in view. The Timetable tab has that one button and no line of the day, whatever the kind (the owner, 2026-12-31: one button regardless). There the block is about the day the timetable shows: its word, "+n", name and cards are that day's notices, with MetroBus's at a stop of both networks, and a day without notices has no block; the switch then stays at the left while the board has a notice now.
   - 2026-12-31 (#525, the owner: "same with timetable view"): on the Now tab the block counts all of today's notices, as the Timetable does, not only those within their hours (a detour from 10:00 is there at 09:00, an All-night Service from the morning), and what is in force now. The Line Marks and "End of service" still follow the hours (6, 10, 13). A bus stop has the block also when its only notice is an All-night Service or a special timetable. Renfe station boards have the same block in place of the line, in all three tabs: at the right directly under the tabs, because three tabs and the search leave no room beside them on a phone. The Line Card and Journeys keep the line.
   - 2026-12-31 (#542, the owner's wish): on Renfe station boards the block stands in the row of the three tabs and the search, at the right, not in a row of its own (this replaces that part of #525); where its word does not fit it shows only its sign and "+n". The airport board now has the same block in all three tabs, with the notices the Status sheet lists for the airport; folded information stays in the sheet.
4. **A tap opens the notice in place,** with the same card as the Status sheet (dates, the operator's text, the link). It does not open the Status sheet, because that would close the board.

### Which notices count
5. **Current notices only:** disruptions in force; changes that started at most 7 days before the day shown; and on a future day, those that cover it. A change without a date counts today for as long as the operator lists it. Only what an operator publishes counts: ordinary road traffic is not part of this (owner, 2026-12-30: later). Older changes stay in the Status sheet and on the Line Card, which the user opened to ask about that line.
6. **Hours are read from the text** when it has them. "Now" places (the Line Mark, a Journey) show the notice only within its hours, except the notice block, which counts the whole day (#525); a day in the Timetable shows it with its hours. An end after midnight runs into the next day. Hours that cannot be read mean the whole day. A disruption always counts for the whole day, because its hours may be those of the repair and a wrong hour would hide it.
7. **An end before the start is ignored,** so the notice is shown without an end instead of being hidden. When it has readable hours, it is for its start day only (with the run past midnight).
8. **One text is one notice.** Notices of one network with the same text are merged and their lines joined.
9. **An FGV incident is a disruption unless its text only names another platform** ("circulan por la vía 2"), which is a change in force now. An unknown wording stays a disruption.

### Lines and stops
10. **A Line Mark on the badge of an affected line** in the live rows of the boards and in every tab of the station sheet (All, Metro, EMT, MetroBus, Train), where a whole line of text would show at most bus stops. A line name counts only within its own network: Renfe and EMT both have a C1. The words are on the Line Card and for a screen reader. The look is a corner sign on the badge (owner, 2026-12-30, #497): a triangle for a disruption, a square with a turning arrow for a change, and the Notice Line uses the same two symbols. Every station and stop board, buses too, also has the Notice Line in the live tab while one of its lines has a mark, because a mark alone does not say what is going on (owner, 2026-12-30). The badges in the header of a board or a station card only name its lines and carry no mark.
11. **A notice that names a stop or station shows on that board whatever its age:** a closed EMT stop by its number, a broken lift or closed station by its name. The match is exact; no match means it stays in the Status sheet. Renfe notices that name only a station, until now not shown at all, show there and in the Status sheet. A notice about a stop or station without an end counts on every day from its start until the operator withdraws it, unlike an undated line disruption, and this rule puts no dot in the day sheet: a day gets a dot only when decision 5 counts the notice for one of the board's lines.
12. **A line's notice never says that this stop is affected.** The operators do not say which stops a detour skips, so the words are about the line.

### All-night Service
13. **It belongs to a night between two Service Days,** and is shown on the first: 31 December, not 1 January. In the morning it stays until the first timetabled train. The Live tab's notice block shows it all that day (#525); "End of service" follows it from 18:00.
14. **It is recognised from words and dates in the operator's text,** in Spanish, Valencian or English, not switched on by hand. No festival or date is written in the app, so Fallas or San Juan work without a release. Without a date, or with a denial ("no habrá servicio ininterrumpido"), nothing shows on boards.
15. **It corrects what the timetable gets wrong that night:** no "End of service", and no last-train marks on the lines it names. It invents no times: the line says that the night's times are not in the timetable.
16. **It is good news:** a moon in neutral colour, no warning colour, and it never raises the Network Status.
16a. **A special timetable is said on its days too** (owner, 2026-12-30: festivals cannot be known in advance). A dated notice about special or extended hours was only folded information; on its days the board now says "Special timetable". Neutral colour, no effect on the Network Status. Fares, offices and notices without a date stay folded. What else it says depends on the timetable in the app:
    - EMT and Renfe put such days in their timetable (31 December has its own service there), so the times, the last-bus marks and "End of service" stay as they are.
    - Metrovalencia's feed gave 31 December the service of 30 December, so on Metro boards the line adds that the times may differ. Only when the notice says longer or night hours ("hasta las 3:00", "amplía su horario") are "End of service" and the last-train marks left out for its lines. A daytime extra such as the service to Fira València does not touch them.
    - MetroBus (2026-12-31, #526): Met Go gives only a title, so "Horarios de Navidad" has no line and no day. A title that is only the timetable of a season ("Horarios de Navidad 2026", from a short list on the server, so a new one needs no app release) is the special timetable of every MetroBus line; its card names none. It counts today for as long as Met Go lists it, not on another day of the Timetable. Its API kept the ordinary times on 31 December (112A until 22:47, the PDF says 19:15), so here too the board adds that the times may differ. Lines that only the PDF names are not read.

### Journeys and delivery
17. **Journeys show it and do not plan around it:** the mark on the leg, the notice in the detail. The planner does not avoid a line, because a notice does not say which part is affected. For a Journey in an all-night period the list says that night trains are missing. A Journey says "End of service" and "No service now" of Metro only where a board would (decisions 15 and 16a), and a leg after midnight counts the notices of both its dates.
18. **One read for all.** The app keeps its one request every 5 minutes and shares the answer. The server sends the same sources. `?serviceStatus=0` turns off the lines and marks too.
19. **All-night Service ships first,** on its own, because the first case is the night of 31 December 2026.

## Alternatives

- **A banner on the map or a pop-up:** seen by everyone, also those it does not concern.
- **Only the mark at bus stops, without a Notice Line:** the first plan, because one race put a line at 1,017 of 1,166 stops. Dropped: nothing told the user to tap the badge for the reason, and since the hours are read (decision 6) the line shows only while the race is on.
- **Night trains made up from another day's timetable:** a wrong time at 3:00 is worse than no time.
- **A list of special nights kept by hand:** goes wrong when the operator changes its mind, and needs a release each time.
- **Push notifications:** need accounts of devices and background work; not now.

## Consequences

- More depends on word rules. An unknown wording is shown in the Status sheet as before, and is missing on the boards.
- MetroBus notices have no dates, so a line keeps its mark until Met Go removes the notice, which may take months. The field test looks at this.
- The rows of Metro, EMT and MetroBus get one small addition; their Countdown Heat colours stay.
