# 37. A Status button on every board, which opens the page of its network

Date: 2027-01-01

## Status

Accepted and built: #552 (Metro and bus stop boards), #553 (Renfe Station and airport boards), #554 (the colours), checked in #555. Released in 1.48.0.

Differences from the decisions below, accepted in the reviews:

- The airport has no button when the server leaves its network out, so decision 2 does not hold there.
- The airport's button speaks of today in all three tabs, also when its Timetable shows another day (decision 6).
- Browser Back on a computer closes the Flight Board together with the sheet, as it closed the board before. Decision 4 holds for the close button, swipe, Escape and Android Back.
- The menu beside a wide window leaves the sheet open.
- A pressed button fills with the accent, so its sign is a solid shape while pressed.
- In the dark theme the tint is mixed with the Map Ground colour, darker than the panel, because the red word reaches only 4.0:1 on the panel.
- Escape on a computer now closes the day sheet of a Metro or bus stop timetable too, after the status sheet.

Changed on 2027-01-01 at the owner's request: the Status button left the top bar, so a board's button is the only way to the sheet, and the part of decision 4 about the top bar no longer applies.

Grilled 2027-01-01; the owner asked for the recommended answers to be taken as given. It replaces decisions 2 (for boards), 3 (for the notice block) and 4 (for the notice block) of [ADR-0033](0033-notices-where-they-matter.md). The Notice Line of the Line Card and of Journeys, the Line Mark and the rules for which notices count do not change.

## Context

The Now | Timetable switch stands in the middle on a board without a notice and at the left on one with a notice, so it jumps between two stops. The notice block exists only when there is a notice, so a board has no way to the status of its network. The owner asked for the switch always at the left, a button to the status of that transport always at the right, and a colour on it by severity when something is irregular.

Facts checked on 2027-01-01, 16:30: 4 of the 5 networks had notices in force (Metrovalencia 3 and Disrupted, EMT 8, MetroBus 2, Renfe 15), while the lines of none of the 1,166 EMT stops had one that counts on a board.

## Decisions

1. **The switch is always at the left,** with or without a notice, in both tabs.
2. **The Board Status Button is always at the right of that row:** Metro Stations, bus stops, Renfe Stations and the airport, in every tab. It replaces the notice block. The hub of a pin or of the viewer's place, which has no such switch, does not change.
3. **A press opens the Service Status sheet at the network of the board.** At a stop of EMT and MetroBus it is the network of the most serious notice, and EMT when there is none. The other networks are one tap away in the sheet's own tabs.
4. **The sheet opens above the board,** and closing it (close button, swipe, Escape, Back) returns to the same board, tab, picked day and scroll place. From the top bar it still replaces the board, as before.
5. **The board's own notices stand first in the sheet,** under the name of the station or stop, with what the opened cards said (the lines, "the times here may differ", night trains missing). The rest of the network follows without repeating them. They show only under the tab of their own network. Opening in place ends: one button cannot do both, and the sheet now holds both.
6. **The colour is about this board, not the whole network.** It follows the same notices as the notice block did: on Now all of today, on the Timetable the day shown. Otherwise nearly every stop would be coloured all the time by a notice about another line.
7. **Colours by severity are the levels of the Status sheet,** so a colour means the same on the button and on the page:

   | On this board | Word | Colour |
   |---|---|---|
   | Disruption | Disruption | red (`--ss-disrupted`) |
   | Change, Diversion | as today | orange (`--ss-new`) |
   | Special timetable, accessibility | Special, Access | blue (`--ss-active`) |
   | All-night Service | All night | none: it is good news |
   | Nothing | Status | none |
   | The network cannot be read | Status, with the "?" sign | grey, dashed border (`--ss-nodata`) |

   Word, sign and border have the colour on a faint solid tint of it. It is not a full fill, because a filled pill beside the switch would look like a selected tab.
8. **Without a notice it says "Status", with no check mark and no green.** The network may be disrupted on another line, so the button must not claim that all is well. Its accessible name says the network and its status, e.g. "Metrovalencia: Disrupted, 3 notices".
9. **Sizes stay:** 34px high, 48px to hit, "+n" as a corner badge. On the boards with three tabs it is a 34px circle with only the sign where the word does not fit (#542).
10. **`?serviceStatus=0` removes the button;** the switch stays at the left.

## Considered and not taken

- **The colour of the whole network:** matches the page, but is on nearly always (see the facts) and says nothing about this stop.
- **Keep the cards in place and add a second button:** no room on a 360px phone.
- **Only the network's page, without the board's notices first:** the user would have to search the notice that coloured the button among 15 others.

## Consequences

- Reading a notice covers the board; before, the cards pushed the list down.
- The code for cards inside the boards goes away.
