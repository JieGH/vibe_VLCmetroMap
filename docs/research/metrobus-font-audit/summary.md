# MetroBus font-size audit (#202)

Captured at 390 x 844 (2x) on a local Vite server with Playwright, at S, M, L, XL and XXL (text size set through the
`metro_valencia_font_size` localStorage key). MetroBus-only stop 3780 "Pais Valencia 23 - Estacion Renfe" (10 lines, 4-character
names `110A`, `113B`, `116A`), Shared Stop 702 "Ferran el Catolic", EMT stop 2277 "Xativa - Institut Lluis Vives", MetroBus line 116A,
EMT line 16/C1. The images in `before/` are (no UI code changed, so the after captures were identical and are not kept); side-by-side sheets: stop sheet = MetroBus bubble+board, EMT bubble+board,
MetroBus timetable, EMT timetable; search/line sheet = MetroBus stop search, MetroBus line search, MetroBus line card, EMT line search.

A programmatic check (`scrollWidth > clientWidth` or text wider than its box) over every `.bus-badge`, `.station-header-line-badge`,
`.focus-chip` and `.emt-stop-chip` with a 4-character name found 91 chips per size and 0 clipped at S, M, L, XL and XXL.

| Surface | S | M | L / XL | XXL |
|---|---|---|---|---|
| Map stop markers, lines stage (red/yellow chip grid, "+N", Shared Stop with both networks) | ok | ok | ok | ok (chips grow with text; markers follow `--font-scale` like EMT) |
| Selected-stop bubble (`focus-chip-grid`) | ok | ok | ok | ok (`focus-chip-wide`, from 8724c44, holds at every size) |
| Stop board header (name, mark, code chip, line chips) | same as EMT | same as EMT | same as EMT | same as EMT: name ends in an ellipsis, chip row scrolls sideways, as EMT does |
| Timetable fill rows and Timetable tab | same as EMT | same as EMT | same as EMT | 4-character chip leaves less room, so long destinations end in an ellipsis earlier than EMT; no overlap |
| Line view card and stop chips | ok | ok | ok | ok (title ellipsis, stop chips scroll sideways) |
| Search results (stops, lines) | ok | ok | ok | ok; the title column starts further right than EMT because the chip is wider, no clipping |
| Where you're at hub, Connecting buses cards | ok | ok | not captured | not captured |

No surface is clipped or overlaps, and every MetroBus surface uses the same shared box helpers as EMT (`busBadgeBox` / `busBadgePadX`,
`.emt-stop-chip`, `.focus-chip`); only colour differs. No code change was needed beyond the pin test in `src/components/BusBadge.test.jsx`.

Not captured: live rows and live / not-live marks on MetroBus rows (no live MetroBus buses at 03:50, the stop showed "no buses live");
Where you're at and Connecting buses at L, XL, XXL (captured at M and one XXL pass, both show EMT cards only because MetroBus has no live rows at night);
a dropped-pin list.
