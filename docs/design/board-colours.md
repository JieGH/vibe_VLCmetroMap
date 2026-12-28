# Board colours: one colour language for flights and Renfe trains

Status: accepted and built 2026-12-23 (`src/components/BoardRow.jsx`, `TrainRow.jsx`, `src/index.css`). Roadmap: #312. Decisions and reasons: [ADR-0028](../adr/0028-one-colour-language-for-the-boards.md). The row was rebuilt on 2026-12-26 (#373, roadmap #371, [ADR-0030](../adr/0030-station-boards-read-like-a-spanish-station-screen.md)); the time rule (#374) and the two-line badges (#375) were built the same day. The picture shows the real boards with sample rows (2026-12-26).

![València Nord and Valencia Airport in both themes](board-colours/boards.png)

## The rule

A row has two kinds of colour, and they never mix:

- **Identity Colour** says who runs it: the airline's logo, the operator's badge (Renfe purple, Iryo red, Ouigo pink) or the line badge (C1 to C6). It appears only at the start of line 1, before the name.
- **Status Colour** says what to do or what changed. It appears only on line 2, in the place and in the time, and each one has a single meaning.

So Iryo's red badge never reads as "hurry", and C2's yellow badge never reads as "platform".

## Status Colours

| Role | Meaning | Look |
|---|---|---|
| `place` | Where to go: gate, belt, platform | Black on yellow, like an airport sign. The number alone |
| `go` | You can act now: check-in desks, boarding, landed, baggage | Green text |
| `change` | Not as planned: delayed, new time, new gate, diverted | Orange text |
| `hurry` | Almost too late: last call, a train leaving within 2 minutes | Solid red label (Last call), or red digits. The only solid red outside the identity |
| `off` | Will not run: cancelled | Soft red text, destination and time struck through |
| `past` | Too late to act: gate closed, departed, finished | Whole row quiet; the place loses its yellow |
| (none) | As planned: on time, scheduled, in the air, approaching | Normal text. "On time" and "Scheduled" are not shown, a screen reader reads them |

Only `place` and Last call (`hurry`) are filled boxes. Since #373 the other roles are coloured text, so their fills are used only by the Connecting Trains cards and the train panel (#377). The flight or train number is no role any more: it is quiet plain text on line 2.

Words always say the same as the colour. Colour is never the only signal.

## Values

Label fills (place, Last call, and the cards of #377) are solid, not see-through: a see-through fill drops below 4.5:1 on an opened row in the dark theme (3.8:1 measured for orange).

| Token | Dark text | Dark fill | Ratio | Light text | Light fill | Ratio |
|---|---|---|---|---|---|---|
| `place` | `#16181d` | `#ffcc00` | 11.75 | `#16181d` | `#ffcc00` | 11.75 |
| `go` | `#3dd68c` | `#2a4a45` | 5.17 | `#0f5a37` | `#d6e4e1` | 6.32 |
| `change` | `#ff9d5c` | `#4d3c36` | 5.08 | `#9a3f00` | `#ece3dd` | 5.38 |
| `hurry` | `#1b0d0e` | `#ff6369` | 6.52 | `#ffffff` | `#c62828` | 5.62 |
| `off` | `#ff8a8f` | `#49343d` | 5.04 | `#a81f1f` | `#f1e3e6` | 5.86 |
| `past` | `#b7bdc8` | `#373c45` | 5.87 | `#525a68` | `#e6e8ec` | 5.67 |

Plain text, on the panel, on the tint of every second row (`--bg-stripe`: white 2.5% in the dark theme, `#0f172a` 3.5% in the light one, giving `#2b303a` and `#eef0f4`) and on an opened flight row (measured by `src/statusColours.test.js`, which reads the variables):

| Text | Dark: panel `#262b35` | tint | opened row | Light: panel `#f6f8fb` | tint | opened row |
|---|---|---|---|---|---|---|
| Normal, `--text-primary` | 12.79 | 11.87 | 9.34 | 17.61 | 16.43 | 15.29 |
| Quiet, `--text-secondary` (number, Service Note) | 7.52 | 6.98 | 5.49 | 6.53 | 6.09 | 5.68 |
| `go` | 7.57 | 7.03 | 5.53 | 7.78 | 7.26 | 6.76 |
| `change` (status, time) | 6.91 | 6.42 | 5.05 | 6.40 | 5.97 | 5.56 |
| `off` | 6.28 | 5.83 | 4.58 | 6.85 | 6.39 | 5.95 |
| `past` | 7.52 | 6.98 | 5.49 | 6.53 | 6.09 | 5.68 |
| `hurry` digits (`#ff6369` / `#c62828`) | 4.89 | 4.54 | not used | 5.28 | 4.93 | not used |

The red digits set the limit of the tint: at white 3% on the dark panel they drop to 4.48, so the dark tint is 2.5%. On the dark Connecting Trains card, which has the background of an opened row, they fail (3.58:1), so there the time is a red label. Red digits are for trains only, and train rows do not open. If a row with red digits ever opens, it needs a lighter red in the dark theme (3.58:1 now). The Android app has the website's colours, so there is nothing else to check.

## The row

Three columns (ADR-0030): destination (takes the rest), place (3 rem) and time (4.9 rem). The text starts and ends at the edges of the tab strip above.

```
[badge] Destination                    [ 6 ]   ((•)) 12:55
00697  Delayed +1h 10m                               14:05

[Euro ] Valencia Nord                  [ 3 ]   ((•)) 12:55
[ med ]                                               8 min

[ C1 ] Gandia                          [ 2 ]   ((•)) 12:55
                                                      12:58
```

Top: a train 70 minutes late (new clock in orange, Delayed on line 2). Middle: a train on time with 8 minutes to go. Bottom: 3 minutes late (new clock, quiet).

- **Line 1.** The identity (logo, operator badge, line badge), then the name. Cancelled: the name is struck through.
- **Line 2.** The number in quiet plain text (a flight with codeshares: `VY7869 / IB5867`, standing still), then the status, then the Service Note. Statuses are coloured text, except Last call, which is a red box. A row with nothing visible for line 2 does not have it and is one line high; "On time" and "Scheduled" are still in the row for a screen reader.
- **Place.** Its own column, headed Platform (trains), Gate (departures) or Belt (arrivals). The number alone, black on yellow; a screen reader hears "Platform 6". Empty when unknown or cancelled. `BUS` and `8 / 7` fit. When Adif gives the sector of the platform, its letter follows the number, "3C"; a Service Note that only repeats it is dropped. Past: the box is grey.
- **Alternate rows.** Every second row has a faint tint instead of a line. An opened flight row has the hover shade, so it still stands out.
- **Headings.** Sentence case, sticky.
- **Big time.** Always the scheduled clock, the time on the ticket, in normal text, for trains and flights, in every state. It never moves or shrinks. The live mark stands directly before it.
- **Line 2 of the time cell, a train.** Late by 1 to 4 minutes: the new clock, quiet. From 5 minutes: the new clock in orange. A train on time that leaves in 10 minutes or less: the countdown ("8 min", "45 s"), quiet. Otherwise nothing. Under 30 seconds an on-time train says "Arriving" (red), without the blinking dot.
- **The 10 minute edge** is what the row shows: "10 min" is shown, "11 min" is not (the minutes are rounded, so up to 629 seconds). A late train never shows a countdown, because the new clock stands there instead.
- **Red.** Line 2 is red within 2 minutes of the real departure, for a late train too (red wins over orange); a late train under 30 seconds keeps its new clock, in red.
- **A train arrival** (the Arrivals tab, ADR-0032) is never red: the countdown and "Arriving" are quiet, and a late one is orange from 5 minutes.
- **Line 2 of the time cell, a flight.** Never a countdown. Its new time, when it differs from the scheduled one: quiet when earlier or under 5 minutes later, orange from 5 minutes, for every status. A past flight is quiet all through.
- **Delayed.** From 5 minutes the word is `Delayed +6 min` (from an hour `+1h 10m`) on line 2 of the destination, in orange. A flight shows it only for the status Delayed; for Boarding, Last call or Gate closed the minutes are not shown, only the new time below the clock.
- **Screen reader.** "Scheduled" before the clock and "Expected" before the new clock, only when a second time stands below. Without a second time the status word ("On time", "Scheduled") says it. A train 1 to 4 minutes late does not say "On time". "New time" is gone.
- **Order.** Every board lists its rows by the scheduled time, so the big times run in order.
- **Status word of a train.** Cancelled, else Delayed from 5 minutes, else On time when live, else Scheduled (the last two not shown; neither is read when the train is 1 to 4 minutes late, and Scheduled is not read when the time already says it).
- **Cancelled.** Destination and scheduled clock struck through, soft red text, the clock in normal colour, nothing below, no platform or gate. The row is not made quiet, because people come looking for it.
- **Past.** Flights only. Text goes quiet, the place box loses its yellow, the logo goes to 60% opacity. Text is never faded by opacity.
- **Number.** On the All-trains Boards and the Flight Board. The other Renfe boards do not show train numbers today, and that stays.
- **Live mark.** Directly before the big time, in the time column.
- **Short names.** The All-trains Boards show Adif's own shortest spelling ("Alacant/Alicante Term.", "Madrid Chamartín Cl.C.", "Madrid Pta. de Atocha"): the city stays whole and the words after it are shortened. We do not invent abbreviations. A screen reader hears the full name.
- Nothing is cut with an ellipsis. Words wrap to a new line as a whole.
- **No room.** On a phone at the two largest Font sizes, and at Large under 360 px, the destination takes the left side, and the time and under it the place stand on the right. A name breaks between words or after a slash; when its longest word does not fit beside the badge, the name goes below the badge.
- **BUS.** Adif writes BUS as the platform when a bus replaces the train. The box then says BUS, without the word platform.
- **Two-line badges (#375).** Euro/med, Inter/city and Regio/nal break on two lines inside the operator badge (26 px high at least, text .68 rem); every other product, known or not, stays on one line. A screen reader hears the whole word once. The operator colours are unchanged, and white on each reaches 4.5:1.

### Every status

| Flight status | Role | | Train state | Role |
|---|---|---|---|---|
| Boarding, Ready | `go` | | On time | none |
| Landed, Baggage | `go` | | Scheduled | none |
| Last call | `hurry` | | 5 minutes late or more | `change` |
| Delayed, New gate, Diverted | `change` | | Leaves within 2 minutes | `hurry`: red digits, on a card a red label |
| Cancelled | `off` | | Cancelled | `off` |
| Gate closed, Departed, Finished | `past` | | | |
| Scheduled, On time (not shown), In the air, Approaching | none | | | |

## Small places

- **Connecting Trains cards** keep their one-line rows. They take the time colours, and "Cancelled" keeps its place instead of the time, in `off`. Within 2 minutes the time is a red label, because red digits reach only 3.58:1 on the card in the dark theme.
- **Renfe train panel** (tap a train on the map) keeps its shape. Platform becomes the `place` label, the delay `change`, Cancelled `off`. When its data is old, the text goes quiet, the platform turns `past` and the panel says so in words (not for a Cancelled Train, which stays cancelled).

## Not included

Metro, EMT and MetroBus rows, the Timetable tab, the journey planner, the map markers and the dashboard keep their colours. Whether Metro and buses follow is the owner's decision after the field test.
