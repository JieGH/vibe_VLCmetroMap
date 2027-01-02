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

Label fills (place, Last call, and the cards of #377) are solid, not see-through: a see-through fill drops below 4.5:1 on an opened row in the dark theme (3.8:1 measured for orange on the card colour before ADR-0035).

The fills of `go`, `change`, `off` and `past` are a role colour mixed into the card (#536). Dark: `go` 17% of `#3dd68c`, `change` 18% of `#ff8b3d`, `off` 16% of `#ff6369`, `past` 8% white. Light: `go` 14% of `#146c43`, `change` 12% of `#a34500`, `off` 10% of `#c62828`, `past` 7% of `#0f172a`. Make them again if the card colour changes.

| Token | Dark text | Dark fill | Ratio | Light text | Light fill | Ratio |
|---|---|---|---|---|---|---|
| `place` | `#16181d` | `#ffcc00` | 11.75 | `#16181d` | `#ffcc00` | 11.75 |
| `go` | `#46d893` | `#345453` | 4.53 | `#0f5a37` | `#deeae5` | 6.70 |
| `change` | `#ffaa71` | `#574845` | 4.65 | `#9a3f00` | `#f4e9e0` | 5.70 |
| `hurry` | `#1b0d0e` | `#ff8488` | 8.02 | `#ffffff` | `#c62828` | 5.62 |
| `off` | `#ffa6aa` | `#53404c` | 5.12 | `#a81f1f` | `#f9eaea` | 6.24 |
| `past` | `#bec4ce` | `#424956` | 5.16 | `#525a68` | `#eeeff0` | 6.04 |

Plain text, on the card (`--bg-panel-solid`, ADR-0035), on the tint of every second row (`--bg-stripe`: white 2.5% in the dark theme, `#0f172a` 3.5% in the light one, giving `#373e4c` and `#f7f7f8`) and on an opened flight row (measured by `src/statusColours.test.js`, which reads the variables):

| Text | Dark: card `#323947` | tint | opened row | Light: card `#ffffff` | tint | opened row |
|---|---|---|---|---|---|---|
| Normal, `--text-primary` | 10.44 | 9.67 | 7.65 | 18.73 | 17.50 | 16.27 |
| Quiet, `--text-secondary` (number, Service Note) | 6.61 | 6.12 | 4.84 | 6.95 | 6.49 | 6.04 |
| `go` | 6.35 | 5.88 | 4.65 | 8.27 | 7.73 | 7.19 |
| `change` (status, time) | 6.20 | 5.75 | 4.54 | 6.81 | 6.36 | 5.91 |
| `off` | 6.23 | 5.77 | 4.56 | 7.29 | 6.81 | 6.33 |
| `past` | 6.61 | 6.12 | 4.84 | 6.95 | 6.49 | 6.04 |
| `hurry` digits (`#ff8488` / `#c62828`), and `--last-departure` | 4.92 | 4.55 | not used | 5.62 | 5.25 | not used |
| `--text-muted` (foot of the Status sheet) | 5.31 | 4.92 | not used | 5.26 | 4.91 | not used |

The red digits set the limit of the tint, so the dark tint stays at 2.5%. On the dark Connecting Trains card, which has the background of an opened row, they fail (3.60:1), so there the time is a red label. Red digits are for trains only, and train rows do not open. If a row with red digits ever opens, it needs a lighter red in the dark theme. The Android app has the website's colours, so there is nothing else to check.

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
| | | | Feed down (ADR-0039): every row of the list | none: the calendar sign before the time (not in the two-column "All" view), no delay, "Feed is down" or "You're offline" above |

## Small places

- **Connecting Trains cards** keep their one-line rows. They take the time colours, and "Cancelled" keeps its place instead of the time, in `off`. Within 2 minutes the time is a red label, because red digits reach only 3.60:1 on the card in the dark theme.
- **Renfe train panel** (tap a train on the map) keeps its shape. Platform becomes the `place` label, the delay `change`, Cancelled `off`. When its data is old, the text goes quiet, the platform turns `past` and the panel says so in words (not for a Cancelled Train, which stays cancelled).

## Not included

Metro, EMT and MetroBus rows, the Timetable tab, the journey planner, the map markers and the dashboard keep their colours. Whether Metro and buses follow is the owner's decision after the field test.
