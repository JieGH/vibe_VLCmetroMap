# Design principles

How colour works in this app, and what to check before adding or changing a screen. The exact values, contrast ratios and every state are in [board-colours.md](board-colours.md), the reasons in [ADR-0028](../adr/0028-one-colour-language-for-the-boards.md) and, for the row since 2026-12-26, [ADR-0030](../adr/0030-station-boards-read-like-a-spanish-station-screen.md), the terms in [CONTEXT.md](../../CONTEXT.md).

## Where this applies

| Surface | Colour rule |
|---|---|
| Flight Board, every Renfe surface | The colour language on this page |
| Metro, EMT and MetroBus rows | The Countdown Heat ramp: colour says how soon. This is the owner's fine-tuned design; do not change it. Whether these rows follow is the owner's decision (#319) |
| A new board or list of departures | This page, unless the owner says otherwise |

## Principles

1. **One colour, one meaning.** A colour means the same thing on every surface that uses this language. If orange says "late" on a flight, it cannot say "soon" on a train.
2. **Who and what never mix.** The Identity Colour (airline logo, operator badge, line badge) says who runs it and stands only at the start of line 1, before the name. The Status Colour says what to do and stands only on line 2, in the place and in the time. So Iryo's red badge never reads as an alarm.
3. **Colour marks what needs attention.** Normal is silent: on time and scheduled get no colour and are not shown, though a screen reader reads them. Only the place (yellow) and Last call (red) are filled boxes; every other status is coloured text. If everything is coloured, nothing stands out.
4. **The strongest colour goes to what the traveller needs first.** Where to go is black on yellow, like an airport sign, in a column of its own so the eye can run down it. Solid red is only for "almost too late".
5. **Colour is never the only signal.** A word or a number always says the same, for colour-blind readers and screen readers. Known exception: a late train on a Connecting Trains card is only orange, because the card has one line per train.
6. **Step back, do not fade.** What is too late to act on goes quiet with the quiet text colour. Text never loses contrast through opacity, not even on a line badge; only a logo may.
7. **Show the change, keep the plan.** The big time is always the scheduled one, the time on the ticket; a changed time or a countdown stands below it. A strike means cancelled and nothing else.
8. **Readable everywhere.** Every text reaches 4.5:1 in both themes, on the panel, on the faint tint of every second row and on an opened row. Fills are solid, because a see-through fill fails there.
9. **Nothing is cut.** Words wrap as a whole, names wrap between words, and no text on these boards ends in an ellipsis. The one-line Connecting Trains cards are the exception.
10. **The same thing looks the same everywhere.** Flights and trains share one row, and the website, iPhone and Android look alike.

## The Status Colours

| Role | Meaning | Look |
|---|---|---|
| `place` | Where to go: gate, belt, platform | Black on yellow, the number alone |
| `go` | Act now: check-in desks, boarding, landed, baggage | Green text |
| `change` | Not as planned: delayed, new time, new gate, diverted | Orange text |
| `hurry` | Almost too late: last call, a train leaving within 2 minutes. Never an arrival (ADR-0032): there is nothing to miss | Solid red label, or red digits |
| `off` | Will not run: cancelled | Soft red text, name and time struck through |
| `past` | Too late to act: gate closed, departed, finished | Whole row quiet |
| none | As planned | Normal text |

## In code

- The colours are the CSS variables `--status-<role>-text` and `--status-<role>-fill` in `src/index.css`. Do not write a role colour anywhere else.
- Rows use `src/components/BoardRow.jsx`. The caller decides the facts and the role; the row decides the look.
- The tint of every second row is `--bg-stripe` in the same file. `src/statusColours.test.js` checks the contrast of every plain text on the panel, the tint and an opened row. A new role, value or tint must pass it in both themes.
- Before adding a role, check whether an existing one already has that meaning. A new role, or a new meaning for a colour, is a design decision: ask the owner and record it in an ADR.

## The signs before a time

One signal shape for each state, so shape tells them apart, not colour alone. The two-column "All" view has no green, yellow or calendar sign, so the destination keeps its room (ADR-0039 decision 8).

| Sign | Meaning | Where |
|---|---|---|
| Green signal | Live | Every live time on a board or a bus card, except in "All". The Connecting Trains cards show no live sign |
| Dotted yellow signal | Old live time | One bus or one train without tracking while its feed works, and route planning. Never a Metro list, never a list whose feed is down |
| Red signal with a cross, with "Feed is down" or "You're offline" | Metro, EMT, MetroBus or Renfe has no live times because the feed cannot be read (ADR-0038, ADR-0039). On Renfe: no source the list uses answers, and no Adif rows show | One line at the right, above the times of a board or of one card |
| The same red signal, with "No live trains" or "No live buses" | The feed answers without trains or buses before the end of service | The same line |
| Grey calendar (15 px, 13 px on the Connecting Trains cards) | Timetable time | Each time under that line, except in "All". A Renfe board keeps its clock time and shows no delay; a Cancelled Train stays cancelled, without a sign |
| Red question mark in a circle (16 px, 13 px in the narrow cards), the time in the quiet text colour | EMT reports the line as diverted at this stop: a timetable time the bus may not keep here (ADR-0039) | Each time of that line, on a bus stop board and on the bus cards |
| The same question mark, with "Diversion" | A row below carries that sign | Above "Due", beside or above "No live buses" |

The signs are in `FeedDown.jsx` and `journeyParts.jsx`.

## The Line Mark

A disruption or a change of a line, while it is in force, is a sign on the top right corner of that line's badge in the rows of a Now tab (live, or filled from the timetable) and on the legs of a Journey, where it counts for the time of the leg: a triangle with "!" for a disruption, a square with a turning arrow for a change (ADR-0033 decision 10). It is neutral ink (`--text-primary`), so it takes no heat, delay or live colour, and absolute, so no row, column or text moves. 11 px, 9 px on the 18 px badges, in px because badges do not grow with the Font size. The Notice Line, the Board Status Button and the notice cards show the same two signs, and a screen reader hears the word with the line. Not on badges in headers, filters, the map or the Timetable tab. The code is `LineMark.jsx`.

## Controls and surfaces

Shape follows the same idea as colour: one shape for each kind of thing, so a touch target is recognised before it is read.

- **Controls are fully round.** Buttons, tabs, segmented groups, chips, search inputs and toggles use `--radius-control` (999px). An icon-only button is a circle. A tab strip that can take a second line uses `--radius-control-wrap` (23px), so it stays round on one line and two lines do not become an oval.
- **Surfaces are 16px.** Panels, sheets, dialogs, cards, notices, dropdown lists and multi-line buttons use `--radius`. A card inside a surface may stay at 10 to 12px.
- **A bottom sheet ends on the screen edge.** On an upright phone it has round top corners, 12px side gaps, and no bottom corners or bottom border; its lists scroll to the edge and keep the safe area free after the last row (#476).
- **One filled button per header.** In a sheet header only Nav is filled: a solid yellow circle with a dark route icon (two points and the way between them; not an arrow, which would look like the Diversion sign), named "Navigate" for a screen reader and in its tooltip. Once a Journey is open it is the green Go or On trip pill with its words. A bottom sheet has no expand button: its drag handle is a button that toggles the size (tap or Enter; in a Journey it steps through three sizes), and a drag up or down works as before. A Side Panel has no handle, so it keeps the minimise button there (none on a Sideways Phone). Minimise and close have no fill and show the icon in `--text-primary`; hover uses `--bg-hover`. All are 36px high; an `::after` gives each a larger hit area without covering its neighbour.
- **The timetable has one row of buttons** (Metro, bus stop and train station boards, #524): sunrise (first departures), the clock (now), sunset (last departures) and the calendar with the day shown ("Fri 1", no time; a tap opens day and hour). Only the calendar has text, so the others are 18px icons with their full names for a screen reader. They share the width, the calendar's a little more than twice each other one, and the row's own padding holds touch areas of 48px. There are no hour steps. The airport keeps its Now button and its -1h / +1h row.
- **A selected network tab says its name.** The tabs of the Status sheet are 44px pills with the network's mark and its level badge. Only the selected one also has its short name (Metro, EMT, MetroBus, Renfe, Airport) and takes the free width, and only where the others keep 44px beside it; else the name is hidden and the five are equal (`ServiceStatusBar.css`, #570).
- **A notice is a row in a card per word.** Notices with the same word (Disruption, Diversion, Accessibility, …) share one card: a heading strip with the sign, the word and, when more than one, the number, then one row per notice with hairlines between. The sign and word take the level colour on the Status Button's tint (All night, Information and Resolved take none: they never count to a level). No coloured side stripe. A row has the text, then line badges and date (bold in the primary colour when the notice has not started), and at the bottom right an icon link to the operator, with "PDF" beside it for a PDF. More than four rows show three and "N more notices", never for disruptions and never in the cards a board or a Notice Line opens. The sheet, the Line Card and Journeys use the same component (`NoticeCard.jsx`, #570).
- **Now | Timetable is compact.** Two equal halves as wide as the longer word, 34px high with a 48px hit area, always at the left, with the Board Status Button at the right of the same row. Where both do not fit, the button wraps under the switch and stays at the right.
- **The Board Status Button** ([ADR-0037](../adr/0037-a-status-button-on-every-board.md)) is on every Metro, bus stop, Renfe Station and airport board, in every tab. A press opens the Status sheet above the board at its network, with the board's own notices first; no notice opens inside a board. It is an outline pill (1px `--border-color`, 34px, 48px hit area) with a sign, one word and a chevron, "+n" as a corner badge, and the word is never cut. Its word and colour are about the notices that count on this board: on Now all of today, on the Timetable the day shown. The colour is on the word, sign and border, on a faint solid tint of it (`NoticeLine.css`), never a full fill, which would look like a selected tab. In the dark theme the tint is mixed with the Map Ground colour, because the red word does not reach 4.5:1 on the panel.

  | On this board | Word | Colour |
  |---|---|---|
  | Disruption | Disruption | red (`--ss-disrupted`) |
  | Change, Diversion | as the notice | orange (`--ss-new`) |
  | Special timetable, accessibility | Special, Access | blue (`--ss-active`) |
  | All-night Service | All night | none: it is good news |
  | No notice | Status, with no check mark | none: another line may be disrupted |
  | The network cannot be read | Status, with "?" | grey, dashed border (`--ss-nodata`) |

- **The three-tab boards (Renfe, airport) have one row** (#542): the tabs at the left, 34px high with a 48px hit area, which take the free width so that the buttons fill the row (the owner, 2026-12-31); then the search, a 34px round button that opens to a field on its own line when focused or filled (a field already from a 33rem row on, where the tabs stop growing); and the Board Status Button at the far right. Where its word does not fit (phones), the button is its sign in a 34px circle with the "+n" badge, and the full words stay in its accessible name and in the sheet (a container query on the row, `BoardSearch.css`). At 360px and wider at the normal Font size all is on one line; at 320px or large text it may wrap. The airport's button counts what the Status sheet lists for the airport, not the folded information nor what starts on a later day.
- **The top bar is 42px high** (`--bar-h`, #527; a few px more only at the largest text): menu, search, the quick buttons and the open search field. Beside the app's own logo nothing in it has colour (the Status button left it on 2027-01-01; each board has one): the airport and the two big stations are line drawings in the text colour (a plane, the towers and arch of Nord, the wave roof of Sorolla), told apart by the name under them. The Renfe mark is for the map, sheet headers, search and journeys.
- **A sheet's header starts with the mark of the place.** 34px, left of the name (`ModeMarks.jsx`): the Metro logo, which also expands the sheet, the Renfe mark for every train station, and the plane of the map marker for the airport. The last two are silent for a screen reader. A bus stop has the EMT or MetroBus mark (both at a Shared Stop), with the stop code under it in a box as wide as the mark.
- **Menu entries are rows.** One class, `.menu-row`: at least 48px high, icon (in one 32px column) and text on the left, a 1px `--border-color` hairline between them, no border and no fill. A row that opens a screen ends in a chevron; a row that acts at once does not. A section rule never doubles a hairline. The version stands below the last hairline as small secondary text.
- **Touch areas are at least 48px** (Google's 48 dp), whatever the look: the end of `src/index.css` has the one rule (`.hit-area` or a selector in its list) that grows an invisible `::after`; where a neighbour is close, set `--hit-t/-r/-b/-l` so the nearer control wins. Map dots keep their size (search is the other way to them). One exception: the controls of the compact timetable bar of the train boards and the airport (ADR-0032; not the row of buttons above) have touch areas only about 26 to 33px high at the normal Font size (from 22px at Small, more at larger sizes), because its lines stand close together and each area already reaches the middle of the gap to its neighbour. Two smaller ones: the drag handle of a bottom sheet is 20px high over the full width, because a taller area takes taps on the name, and the round Nav button is 44px wide, because a wider one covers the close button.
- **Surfaces are opaque.** Use `--bg-panel-solid` and no backdrop blur. Keep `--shadow-panel` and the 1px border.
- **Three layers, from back to front** (ADR-0035). The Map Ground is the land of the street map (`--bg-canvas`, and `earth` in `src/utils/mapStyle.js`). A Card holds content to read and has the colour `--bg-panel-solid`. A Floating Control (menu button, search, quick buttons, locate, zoom, map credit) is the front: `--float-bg` with a 1.5px `--float-outline`, drawn as the 1px border and half a pixel inside it, so no size changes. The menu has the same surface without the outline. In the dark theme each layer is lighter than the one behind; in the light theme the Map Ground is grey and both others are white. The `--float-*` variables are in the two theme blocks of `src/index.css`, and one rule there sets `--bg-panel-solid`, `--bg-hover` and the quiet text again on these surfaces, so write the usual variables inside them. Their hover darkens in the dark theme, because a lighter one drops the text below 4.5:1.
- **Small titles** in the menu and in the search suggestions are sentence case, with no letter-spacing, weight 600.
- **Colours do not change with the shape.** A selected tab or option stays filled with `--accent-ui`, except that the Service Status tabs mark the selected one with `--bg-hover-active` and an accent border, as before. The locate button is the surface of the other Floating Controls with a blue icon (the owner's choice, 2026-12-30), and the Status Colours and board rows are untouched.
- **Map zoom buttons** (+ and -) are round, 48 px, Floating Controls, above the locate button; they show only where the panel stands at the side, and for a precise pointer that can hover.
- **The locate button has three looks** (ADR-0036): the crosshair when the map is not on the viewer, an arrow outline when it is (a press turns the map with the viewer), and the filled arrow while Heading-up is on. The surface does not change. With a mouse, without a compass or after a refusal it stays a crosshair. The dot shows its cone only in Heading-up.
- **The locate button** is round and 38 px (the owner's choice, 2027-01-01), with 48 px to hit.
- **The north button** is a round 38 px Floating Control, with 48 px to hit, above the zoom buttons and the locate button. It shows only while the map is turned, on every device; its needle points north (ADR-0036).
- **Where it lives:** `--radius` and `--radius-control` are next to each other in `src/index.css`. Write `var(--radius-control)` in CSS and in inline styles; do not write 999 or a pixel radius for a control. `--radius-control-wrap`, for a tab strip that can take a second line, sits with them.
