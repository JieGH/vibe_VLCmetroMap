# 30. Renfe boards and the Flight Board read like a Spanish station screen

Date: 2026-12-26

## Status

Accepted (the owner approved the prototype "A4" from screenshots on 2026-12-26). Roadmap #371. Built so far: #372 (names, cancellation) and #373 (the row with its three columns). **Not built yet:** the time rule (#374) and the two-line badges (#375); they are listed below as planned. Changes [ADR-0028](0028-one-colour-language-for-the-boards.md) decisions 1, 2, 5, 6 and 8 and the 60 minute countdown on these boards, as set out under "What changes in ADR-0028". Values and states: [board-colours.md](../design/board-colours.md), rules: [principles.md](../design/principles.md).

## Context

After ADR-0028 a row had up to four filled labels, the platform moved with the labels around it, the time said one thing up to four times, and the codeshare numbers changed every 3 seconds. The owner asked for the order and the restraint of the Adif station screens and the Aena departures wall, fitted to a phone. Research: [departure-board-design.md](../research/departure-board-design.md).

## Decisions

Built in #373:

1. **Three columns: destination, place, time.** The destination takes the rest of the width. The place column is 3.5 rem and the time column 6.5 rem (rem, so they follow the Font size). The place column is headed Platform (trains), Gate (departures) or Belt (arrivals). The time stands on the far right.
2. **Line 1 is the identity and the name** (logo, operator badge or line badge, then the destination). **Line 2 is the number in quiet plain text, the status, then the Service Note.** A row with nothing for line 2 is one line high.
3. **The place is the number alone, black on yellow,** with its heading word hidden but read by a screen reader ("Platform 6"). It is empty when unknown or cancelled. `BUS` and `8 / 7` fit.
4. **Few filled boxes.** Only the place (yellow) and "Last call" (red) are filled. Every other status is coloured text in the Status Colours of ADR-0028.
5. **Normal is silent.** "On time" and "Scheduled" are not shown; a screen reader still hears them. "In the air" and "Approaching" are shown, in normal text.
6. **A late train or flight says Delayed with its minutes on line 2** ("Delayed +1h 10m"), so the minutes leave the time cell. A delay under 5 minutes keeps its quiet "+2 min" by the time. A late flight whose status is not Delayed (Gate closed) keeps the minutes by the time.
7. **Codeshare numbers stand still on line 2** ("VY7869 / IB5867"). They no longer take turns every 3 seconds. All of them stay in the opened row.
8. **Faint alternate row backgrounds replace the lines between rows.** The tint is the CSS variable `--bg-stripe`, faint enough that the red digits keep 4.5:1.
9. **Column headings are in sentence case** and stay sticky.
10. **The text starts and ends at the edges of the tab strip above it.** The table runs 10 px past the body padding on both sides, so the tint reaches the sheet edges.
11. **Past flights are quiet** in the whole row, with no opacity on text, as before.
12. **The `number` role is removed.** Nothing uses it any more.

Planned, not built (#374, #375, #378):

13. **The big time is always the scheduled one,** the time on the ticket. It never moves or shrinks. The line below it says when the train or flight really leaves: nothing when on time; the new time when late (orange from 5 minutes, quiet below that); the countdown for a train on time that leaves within 10 minutes (red within 2 minutes). #374.
14. **A cancellation strikes the name and the time.** A strike never means a changed time. (The strike itself is already built, #372.)
15. **Adif's own short names** (done in #372): "Madrid Chamartín Cl.C.", "Alacant/Alicante Term.", never invented ones. A screen reader hears the full name.
16. **Long badges on two lines:** Euro/med, Inter/city, Regio/nal. #375.
17. **Differs from Adif and Aena on purpose:** they put the time first; here it is on the far right, like the Metro and bus rows.

## What changes in ADR-0028

- **Decision 1 (Identity alone in the first column):** the Identity Colour now stands at the start of line 1 of the destination column, before the name, not in a column of its own. It still never says how the trip is going.
- **Decision 2 (seven roles):** six roles. `number` is gone, because the number is quiet plain text.
- **Decision 5 (one row, a shared component):** still true. `BoardRow` keeps serving flights and trains; Metro, EMT and MetroBus keep their row.
- **Decision 6 (the scheduled time always visible beside a changed one):** replaced when #374 is built, by decision 13 above. Until then the row keeps today's time cell.
- **Decision 8 and the label look:** statuses are coloured text instead of soft labels. Only the place and "Last call" keep a fill. The labels of the Connecting Trains cards and the Renfe train panel do not change here (#377).
- **The 60 minute countdown on these boards:** replaced when #374 is built. A train on time shows the clock all the time and a countdown below it only within 10 minutes. Until then a train due within 60 minutes still shows its countdown as the big time.
- **Contrast:** plain text now also has to reach 4.5:1 on the tint, and go, change, off and past are plain text on an opened flight row. Measured in `src/statusColours.test.js`.

## Alternatives

- **Keep the first column for the identity:** the destination would lose about 30 px, and a name with a logo would wrap earlier. Moving the identity to line 1 costs nothing in width.
- **Time first, like Adif and Aena:** rejected by the owner, because the Metro and bus rows have it on the right.
- **Tint with `nth-child`:** shifts when the Tomorrow line or the opened facts add a row. Instead every flight or train is a `tbody` of its own and the tint follows `nth-of-type`, so a redraw costs nothing.

## Consequences

- The wide time column (6.5 rem) holds the live mark and "New time 10:51" at today's rule. #374 removes the flag and can narrow it.
- A late train shows Delayed on line 2, so a row with a Service Note and a delay has three things on line 2 and may wrap to a second line of it.
- Metro, EMT and MetroBus boards are unchanged: `ArrivalsHead` keeps its markup, the new `BoardHead` serves the Renfe and flight tables.
- The stacked layout for large Font sizes and for trains under 360 px (BoardRow.css) was moved to the new cells. #376 checks it on all sizes and languages.
