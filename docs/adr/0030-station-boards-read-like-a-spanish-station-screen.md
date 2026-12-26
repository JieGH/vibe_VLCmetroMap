# 30. Renfe boards and the Flight Board read like a Spanish station screen

Date: 2026-12-26

## Status

Accepted (the owner approved the prototype "A4" from screenshots on 2026-12-26). Roadmap #371. Built so far: #372 (names, cancellation), #373 (the row with its three columns), #374 (the time rule), #375 (the two-line badges) #376 (every size and language) and #380 (a mark beside the name in the sheet's header). Changes [ADR-0028](0028-one-colour-language-for-the-boards.md) decisions 1, 2, 5, 6 and 8 and the 60 minute countdown on these boards, as set out under "What changes in ADR-0028". Values and states: [board-colours.md](../design/board-colours.md), rules: [principles.md](../design/principles.md).

## Context

After ADR-0028 a row had up to four filled labels, the platform moved with the labels around it, the time said one thing up to four times, and the codeshare numbers changed every 3 seconds. The owner asked for the order and the restraint of the Adif station screens and the Aena departures wall, fitted to a phone. Research: [departure-board-design.md](../research/departure-board-design.md).

## Decisions

Built in #373:

1. **Three columns: destination, place, time.** The destination takes the rest of the width. The place column is 3 rem and the time column 4.9 rem (rem, so they follow the Font size). The place column is headed Platform (trains), Gate (departures) or Belt (arrivals). The time stands on the far right.
2. **Line 1 is the identity and the name** (logo, operator badge or line badge, then the destination). **Line 2 is the number in quiet plain text, the status, then the Service Note.** A row with nothing for line 2 is one line high.
3. **The place is the number alone, black on yellow,** with its heading word hidden but read by a screen reader ("Platform 6"). It is empty when unknown or cancelled. `BUS` and `8 / 7` fit.
4. **Few filled boxes.** Only the place (yellow) and "Last call" (red) are filled. Every other status is coloured text in the Status Colours of ADR-0028.
5. **Normal is silent.** "On time" and "Scheduled" are not shown; a screen reader still hears them. "In the air" and "Approaching" are shown, in normal text.
6. **A late train or flight says Delayed with its minutes on line 2** ("Delayed +1h 10m"), so the minutes leave the time cell. A delay under 5 minutes has no word, only the new time below the clock (decision 13). A late flight whose status is not Delayed (Boarding, Last call, Gate closed) shows its new time below the clock and no minutes anywhere.
7. **Codeshare numbers stand still on line 2** ("VY7869 / IB5867"). They no longer take turns every 3 seconds. All of them stay in the opened row.
8. **Faint alternate row backgrounds replace the lines between rows.** The tint is the CSS variable `--bg-stripe`, faint enough that the red digits keep 4.5:1.
9. **Column headings are in sentence case** and stay sticky.
10. **The text starts and ends at the edges of the tab strip above it.** The table runs 10 px past the body padding on both sides, so the tint reaches the sheet edges.
11. **Past flights are quiet** in the whole row, with no opacity on text, as before.
12. **The `number` role is removed.** Nothing uses it any more.

Built in #374 and #375 (and #372 for 15):

13. **The big time is always the scheduled one,** the time on the ticket, in normal text, with the live mark in front. It never moves or shrinks. Line 2 of the time cell says when the train or flight really leaves:
    - **Late by 1 to 4 minutes:** the new clock, quiet. **From 5 minutes:** the new clock in orange. Within 2 minutes of the real departure it is red, for a late train too, and then the red colours that clock (a late train never shows a countdown).
    - **A train on time that leaves in 10 minutes or less:** the countdown, "8 min" or "45 s", quiet until 2 minutes and then red. The edge is what the row shows: the minutes are rounded, so "10 min" is shown (up to 629 seconds) and "11 min" is not. Under 30 seconds the word "Arriving" takes the place of the number, in red. A late train under 30 seconds keeps its new clock, in red.
    - **A flight:** never a countdown. Its new time stands below, quiet when it is earlier or under 5 minutes later, orange from 5 minutes, for every status. Only the status Delayed puts "Delayed +N" on line 2 of the destination. A past flight is quiet all through.
    - **Cancelled:** the scheduled clock struck through, nothing below.
    - **Screen reader:** the time says "Scheduled" before the clock and "Expected" before the new clock, only when a second time stands below. When it does not, the status word ("Scheduled", "On time") says it, so "Scheduled" is never heard twice. A train 1 to 4 minutes late no longer says "On time". The words "New time" are gone.
    - **No blinking dot.** The dot that came with "Arriving" is dropped, because with it "Llegando" (Spanish) needs a column 0.8 rem wider and the live mark on line 1 already says live. Measured in Overpass at 16 px: line 1 needs 61 px, "Llegando" alone 67 px, with the dot 79 px, plus 14 px of cell padding.
14. **A cancellation strikes the name and the time.** A strike never means a changed time. (The strike itself was built in #372.)
15. **Adif's own short names** (done in #372): "Madrid Chamartín Cl.C.", "Alacant/Alicante Term.", never invented ones. A screen reader hears the full name.
16. **Long badges on two lines:** Euro/med, Inter/city, Regio/nal. Every other product, known or not, stays on one line. The badge is 26 px high (minimum, because the text is in rem), padding 0 5 px, text .68 rem; a screen reader hears the whole word once from a hidden span and nothing from the two halves. The operator colours are unchanged; white on each reaches 4.5:1. #375.
17. **Differs from Adif and Aena on purpose:** they put the time first; here it is on the far right, like the Metro and bus rows.
18. **Every board lists its rows by the scheduled time,** so the big times run in order. The Adif list and the Flight Board were sorted that way already. The Renfe station board sorts at the board, because `renfeBoardRows` sorts by new time for the Connecting Trains cards and the journey planner, which keep that order.

## What changes in ADR-0028

- **Decision 1 (Identity alone in the first column):** the Identity Colour now stands at the start of line 1 of the destination column, before the name, not in a column of its own. It still never says how the trip is going.
- **Decision 2 (seven roles):** six roles. `number` is gone, because the number is quiet plain text.
- **Decision 5 (one row, a shared component):** still true. `BoardRow` keeps serving flights and trains; Metro, EMT and MetroBus keep their row.
- **Decision 6 (the scheduled time small under the new one, "New time" before the big one):** replaced by decision 13 above (#374). The scheduled time is now the big one and the new time or the countdown is small below it.
- **Decision 8 and the label look:** statuses are coloured text instead of soft labels. Only the place and "Last call" keep a fill. The labels of the Connecting Trains cards and the Renfe train panel do not change here (#377).
- **The 60 minute countdown on these boards:** replaced by decision 13 (#374). A train on time shows the scheduled clock all the time and a countdown below it only within 10 minutes. `showsClock` (60 minutes) is unchanged and still serves Metro, buses and the Connecting Trains cards.
- **Contrast:** plain text now also has to reach 4.5:1 on the tint, and go, change, off and past are plain text on an opened flight row. Measured in `src/statusColours.test.js`.

## Alternatives

- **Keep the first column for the identity:** the destination would lose about 30 px, and a name with a logo would wrap earlier. Moving the identity to line 1 costs nothing in width.
- **Time first, like Adif and Aena:** rejected by the owner, because the Metro and bus rows have it on the right.
- **Tint with `nth-child`:** shifts when the Tomorrow line or the opened facts add a row. Instead every flight or train is a `tbody` of its own and the tint follows `nth-of-type`, so a redraw costs nothing.

## Consequences

- The time column is 4.9 rem. It holds the live mark and the clock on line 1, and "Llegando" (the longest word of the three languages) on line 2.
- At 375 px and the normal Font size "Alacant/Alicante Term." fits on one line beside Inter/city, with almost no room left. A wider place or time column would break it over two lines.
- A late train shows Delayed on line 2, so a row with a Service Note and a delay has three things on line 2 and may wrap to a second line of it.
- Metro, EMT and MetroBus boards are unchanged: `ArrivalsHead` keeps its markup, the new `BoardHead` serves the Renfe and flight tables.
- The stacked layout (BoardRow.css) serves the two largest Font sizes on a phone, and Large under 360 px. Trains under 360 px at the normal size no longer need it. Checked in #376 with a script at 320 to 1280 px, every Font size and the three languages, with sample states and with the live boards of Nord, Joaquín Sorolla and the airport: nothing cut, no overlap, no broken word.
