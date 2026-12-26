# Board colours: one colour language for flights and Renfe trains

Status: accepted and built 2026-12-23 (`src/components/BoardRow.jsx`, `TrainRow.jsx`, `src/index.css`). Roadmap: #312. Decisions and reasons: [ADR-0028](../adr/0028-one-colour-language-for-the-boards.md). The picture is a drawing with sample rows, not a screenshot. Where it and this text differ, this text wins.

![Nord, Joaquín Sorolla and Valencia Airport in both themes](board-colours/boards.png)

## The rule

A row has two kinds of colour, and they never mix:

- **Identity Colour** says who runs it: the airline's logo, the operator's badge (Renfe purple, Iryo red, Ouigo pink) or the line badge (C1 to C6). It appears only in the first column.
- **Status Colour** says what to do or what changed. It appears only in the other columns, and each one has a single meaning.

So Iryo's red badge never reads as "hurry", and C2's yellow badge never reads as "platform".

## Status Colours

| Role | Meaning | Look |
|---|---|---|
| `place` | Where to go: gate, belt, platform | Black on yellow, like an airport sign |
| `go` | You can act now: check-in desks, boarding, landed, baggage | Soft green label |
| `change` | Not as planned: delayed, new time, new gate, diverted | Orange text or soft orange label |
| `hurry` | Almost too late: last call, a train leaving within 2 minutes | Solid red label, or red digits. The only solid red outside the first column |
| `off` | Will not run: cancelled | Soft red label, destination and time struck through |
| `past` | Too late to act: gate closed, departed, finished | Whole row quiet |
| `number` | Flight or train number | Soft blue label |
| (none) | As planned: on time, scheduled, in the air, approaching | Normal text, no label |

Words always say the same as the colour. Colour is never the only signal.

## Values

Label fills are solid, not see-through: a see-through fill drops below 4.5:1 on an opened row in the dark theme (3.8:1 measured for orange).

| Token | Dark text | Dark fill | Ratio | Light text | Light fill | Ratio |
|---|---|---|---|---|---|---|
| `place` | `#16181d` | `#ffcc00` | 11.75 | `#16181d` | `#ffcc00` | 11.75 |
| `go` | `#3dd68c` | `#2a4a45` | 5.17 | `#0f5a37` | `#d6e4e1` | 6.32 |
| `change` | `#ff9d5c` | `#4d3c36` | 5.08 | `#9a3f00` | `#ece3dd` | 5.38 |
| `hurry` | `#1b0d0e` | `#ff6369` | 6.52 | `#ffffff` | `#c62828` | 5.62 |
| `off` | `#ff8a8f` | `#49343d` | 5.04 | `#a81f1f` | `#f1e3e6` | 5.86 |
| `past` | `#b7bdc8` | `#373c45` | 5.87 | `#525a68` | `#e6e8ec` | 5.67 |
| `number` | `#a9d6f3` | `#374453` | 6.43 | `#144e74` | `#dbe5ed` | 6.93 |

Without a label, on the panel itself:

| Text | Dark, on `#262b35` | Dark, opened row | Light, on `#f6f8fb` | Light, opened row |
|---|---|---|---|---|
| Normal, `--text-primary` | 12.79 | 9.36 | 17.61 | 15.27 |
| Quiet, `--text-secondary` | 7.52 | 5.50 | 6.53 | 5.67 |
| `change` (time and delay) | 6.91 | 5.06 | 6.40 | 5.55 |
| `hurry` digits (`#ff6369` / `#c62828`) | 4.89 | not used | 5.28 | not used |

On the dark Connecting Trains card, which has the background of an opened row, they fail (3.58:1), so there the time is a red label. Red digits are for trains only, and train rows do not open. If a row with red digits ever opens, it needs a lighter red in the dark theme (3.58:1 now). The Android app has the website's colours, so there is nothing else to check.

## The row

```
[identity]  Destination [number]              [live] big time
            [place] [status]                  first time  +delay
            Service Note, if any
```

- **Big time.** A train due within 60 minutes shows a countdown, otherwise the clock. A flight always shows the clock.
- **Big time colour.** Red within 2 minutes (trains only), else orange when late by 5 minutes or more, else normal. Red wins over orange.
- **"New time"** stands before the big time only when that is a clock and it is 5 minutes or more late.
- **First time.** The scheduled time, quiet. For a train under a countdown it always shows; under a clock only when the two differ. Struck through only when cancelled: a strike never means a changed time.
- **Delay.** `+6 min`, from an hour `+1h 10m`. Orange from 5 minutes. Under 5 minutes a train keeps its `+2 min` in quiet text, and a flight shows both times without it, as today.
- **Status word of a train.** Cancelled, else Delayed from 5 minutes, else On time when live, else Scheduled.
- **Cancelled.** Destination and scheduled clock struck through, soft red label, the clock in normal colour, no delay, no platform or gate. The row is not made quiet, because people come looking for it.
- **Past.** Flights only. Text goes quiet, the place label loses its yellow, the logo goes to 60% opacity. Text is never faded by opacity.
- **Number.** On the All-trains Boards and the Flight Board. The other Renfe boards do not show train numbers today, and that stays.
- **Live mark.** Stays where it is, before the big time.
- Destinations line up: the first column is as wide as its widest badge.
- **Short names.** The All-trains Boards show Adif's own shortest spelling ("Alacant/Alicante Term.", "Madrid Chamartín Cl.C.", "Madrid Pta. de Atocha"): the city stays whole and the words after it are shortened. We do not invent abbreviations. A screen reader hears the full name.
- Nothing is cut with an ellipsis. Labels wrap to a new line as a whole.
- **No room.** On a phone at the two largest Font sizes, and for trains also under 360 px, the first column and the time share a line and the name goes below them, so no name breaks inside a word.
- **BUS.** Adif writes BUS as the platform when a bus replaces the train. The label then says BUS, without the word platform.

### Every status

| Flight status | Role | | Train state | Role |
|---|---|---|---|---|
| Boarding, Ready | `go` | | On time | none |
| Landed, Baggage | `go` | | Scheduled | none |
| Last call | `hurry` | | 5 minutes late or more | `change` |
| Delayed, New gate, Diverted | `change` | | Leaves within 2 minutes | `hurry`: red digits, on a card a red label |
| Cancelled | `off` | | Cancelled | `off` |
| Gate closed, Departed, Finished | `past` | | | |
| Scheduled, On time, In the air, Approaching | none | | | |

## Small places

- **Connecting Trains cards** keep their one-line rows. They take the time colours, and "Cancelled" keeps its place instead of the time, in `off`. Within 2 minutes the time is a red label, because red digits reach only 3.58:1 on the card in the dark theme.
- **Renfe train panel** (tap a train on the map) keeps its shape. Platform becomes the `place` label, the delay `change`, Cancelled `off`. When its data is old, the text goes quiet, the platform turns `past` and the panel says so in words (not for a Cancelled Train, which stays cancelled).

## Not included

Metro, EMT and MetroBus rows, the Timetable tab, the journey planner, the map markers and the dashboard keep their colours. Whether Metro and buses follow is the owner's decision after the field test.
