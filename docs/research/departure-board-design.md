# How railways and airports lay out a departure board, and what our boards can take from it

Date: 2026-12-24. Scope: the Flight Board and the Renfe boards (`src/components/BoardRow.jsx`). The Status Colours of ADR-0028 stay. Metro, EMT and MetroBus rows are not in scope.

Prototype: branch `prototype/board-refine`, `?board=A`, `B` or `C` in the app, or `/prototype/boards.html` for all of them side by side.

## Decision (owner, 2026-12-24)

The controls take SBB's shapes (Part 2, `sbb`) with the app's current colours. The rows keep their layout, so prototypes A, B and C were not built. The rules are in [principles.md](../design/principles.md), "Controls and surfaces". The prototype files were throwaway and are not in the repository.

## Short answer

The colours are not the problem. The boards look generic because every fact sits in its own rounded, filled label, so nothing is more important than the rest. SBB and NS do the opposite: they give each fact a fixed column, set nearly everything as plain text, and keep the box for the platform.

## What the sources say

Marks: **[S]** stated in a source we read. **[P]** seen by us on a photo of a real board, so it describes that board and is not a written rule.

| Finding | Where | Evidence |
|---|---|---|
| The final destination comes first, the stops on the way after it, and rows are sorted only by departure time. | SBB main boards, since 2023-07-19 | [S] [Bahnonline](https://www.bahnonline.ch/28166/die-anzeiger-an-den-sbb-bahnhoefen-erscheinen-im-neuen-layout/) |
| Delay minutes are yellow and were made larger. The rest of the platform sign does not change picture except during events. | SBB platform signs, 2023 | [S] same article |
| The new layout was tried in Basel and Biel, with two weeks of customer surveys, before the rollout. | SBB, 2023 | [S] same article |
| Order in a row: line badge and time (either can be first), destination in bold, stops in light type, platform number in a column. The delay stands under the time as text. | SBB boards | [P] press photos on nau.ch, watson.ch, bernerzeitung.ch |
| The timetable row puts line and direction first, then times, then the platform as plain text. A changed platform only changes colour. Trouble is one icon at the end, not a label. | SBB Lyne web components (experimental row) | [S] [source code](https://github.com/sbb-design-systems/lyne-components/tree/main/src/elements-experimental/timetable-row) |
| The 1980 manual by Josef Müller-Brockmann covers departure boards too, and aims to be understood largely without language. | SBB | [S] [SEGD](https://segd.org/resources/design-manual-swiss-federal-railways/) |
| Four columns: departure, destination, platform, train type. The platform is the only boxed item. The delay is `+5` under the time. An on-time train has no word at all. | NS station boards | [P] photos on parool.nl and a [Bizplay template](https://help.bizplay.com/) of the NS board |
| All 3,600 screens went to white on dark blue on 2025-10-27, after test days with groups for people with low vision. Typeface, size and contrast mattered most; inverting the old colours was not enough. | NS and ProRail | [S] [ProRail](https://www.prorail.nl/nieuws/reisinformatieborden-over-op-donkere-modus), [OTAR](https://www.otar.nl/56635-donkere-modus-voor-reisborden-prorail/) |
| Signs stopped alternating between stops; as many as possible now stay on screen. A changed terminus is written under the planned one. | NS, 2017 | [S] [Treinenweb](https://www.treinenweb.nl/nieuws/6221/ns-past-vormgeving-reisinformatieschermen-aan.html) |
| The gates form one yellow column down the board. Status is coloured text, and on one board only "Final call" has a filled red box. | Schiphol; the "Final call" board is a Getty photo of an airport we could not identify | [P] |
| Yellow means flights and gates, other colours mean services. | Schiphol signage | [S] [Wim Crouwel Instituut](https://wimcrouwelinstituut.nl/en/research/designing-for-everyone) |

## What this shows about our boards

1. **Too many labels.** A flight row has up to four filled labels: number, check-in, gate, status. A flight number is not a status, but its blue label is as loud as "Boarding".
2. **The normal case is written on every row.** On 2026-12-24 at 17:45, 173 of 192 flights read "Scheduled" or "On time" (156 and 17). Our own principle 3 says normal needs no colour; SBB and NS also give it no word.
3. **There is no column for the most important fact.** The gate or platform moves with the labels around it, so nobody can run an eye down the list to find it.
4. **The time says one thing up to four times:** "New time", the new time, the old time and the delay.
5. **Too many small differences in type.** `BoardRow` uses six sizes between .66 and 1.1 rem, weights 400, 600, 700 and 800, and boxes with 6, 7 and 8 px corners. Small capitals with wide spacing head the columns.
6. **Movement without news.** Codeshare numbers change every 3 seconds. NS removed that kind of alternation in 2017. All numbers are already in the opened row, and the search is there for them.

## The rules all three prototypes share

- Only the place (yellow) and "almost too late" (red) keep a filled box. Every other status is coloured text in the colours we have.
- Normal is silent for the eye; a screen reader still hears "On time" or "Scheduled".
- Three text sizes, three weights, 3 px corners.
- The number is quiet text (A: after the name; B and C: second line). Codeshares are a still `+1`.
- A and B: the new time is orange with the old time below it, and the delay stands with the status, so the time column stays narrow. C: the scheduled time with the delay below it, and the new time on the second line.

## The three prototypes

| | A Quiet | B Platform column | C Timetable order |
|---|---|---|---|
| After | SBB restraint | NS and Schiphol | SBB and NS row order |
| Changes places on the screen | Nothing | Gate or platform gets its own column | Scheduled time moves to the left, countdown to the second line |
| Best at | Feeling familiar | "Where do I go?" for many rows | Looking up a known departure time |
| Costs | The place is still not a column of its own | About 44 px less for the name, so "Castelló de la Plana" takes two lines on a 375 px phone. The column is empty when no platform is known (all visible rows at Nord on 2026-12-24 at 17:53) | The countdown loses its size, and the identity leaves the first column, against principle 2 |

## Not found, and not checked

- SBB refuses automated reading of its station pages, so its official board descriptions are not used here.
- We found no written rule from SBB, NS or Schiphol for column widths, type sizes or the status words. Those parts come from photos.
- NS says research supports the dark boards, but no numbers are published.
- The prototypes were not checked at the two largest Font sizes, under 360 px, or on a real phone.
- SBB and NS boards are read from metres away in a hall. A phone is not, so sizes were not copied, only order and restraint.

---

# Part 2: buttons, tabs and surfaces

Added 2026-12-24 after the owner's clarification: the question is the general look of the controls, not the rows. Prototype: `?ui=sbb`, `?ui=ns` or `?ui=sign` (`prototype/uiVariant.css`). The row prototypes above (`?board=`) stay off.

## What the sources say

| Finding | Source |
|---|---|
| SBB: buttons, mini buttons and toggles all use one fully round corner; the selected toggle option is a plain surface with a thin border on a grey track, not a brand colour | [Lyne source code](https://github.com/sbb-design-systems/lyne-components/tree/main/src/elements) (`button/_button.global.scss`, `toggle/_toggle.global.scss`) |
| SBB: only one primary button per page or dialogue, further actions are secondary | [SBB mobile button](https://digital.sbb.ch/en/design-system/mobile/components/button/), [SBB web button](https://digital.sbb.ch/en/design-system/lyne/components/button/) |
| NS: 4 px corners, solid fill, a 2 px darker inner bottom edge, which fills the button on press; almost no other depth | [Third-party measurement of ns.nl](https://oh-my-design.kr/design-systems/ns), not an NS document |
| `sign` is our own reading of Swiss modernist signs (flat planes, rules instead of boxes). No source gives it as a rule for apps | none |

## What makes our controls look generic

1. Five shapes in one view: 14 px squares, a pill in a pill, circles, 10 px groups with 8 px parts, 12 px cards.
2. The strongest button in the sheet is "minimise" (solid accent), while "Nav", the main action, is a pale tint. In the light theme it is yellow on pale yellow and hard to read.
3. Everything floats: blur, see-through panel, border and shadow together, and every menu entry is its own card.

## Shared by the three styles

One shape per style, solid surfaces, "Nav" as the only filled button in the header, menu entries as rows with hairlines, and header buttons of 40 px instead of 32.

## Not checked

Landscape phones, the largest Font sizes, the journey screens, real iOS and Android devices, and measured contrast. The row labels keep their round corners, which will need to follow the chosen shape.

---

# Part 3: Adif station screens and the Aena departures wall

Added 2026-12-26 for roadmap #371 ([ADR-0030](../adr/0030-station-boards-read-like-a-spanish-station-screen.md)). Marks as in Part 1, plus **[R]**: stated in the roadmap issue #371, which the owner wrote from screenshots of both boards on 2026-12-26. We did not open an Adif or Aena board page ourselves for this part, so every [R] finding is the owner's observation and not a source we checked.

## What the roadmap states

| Finding | Evidence |
|---|---|
| Adif and Aena put the time first in the row. Our boards put it on the far right, like the Metro and bus rows, on purpose. | [R] #371 decision 8 |
| Adif writes its own short station names on the screens: "Madrid Chamartín Cl.C.", "Alacant/Alicante Term.". | [R] #371 decision 5. Also [S] in Adif's own board data saved in the repo: `src/services/fixtures/adif/nord.json` lists "Alacant/Alicante Terminal" and "Alacant/Alicante Term." for one station, and `src/services/adifBoardService.js` (line 160) reads the last, shortest spelling. The fixture is a real answer of Adif's station hub; how the physical screens print it is [R] |
| The platform has a column of its own and the status is plain coloured text; normal trains and flights carry no status word. | [R] #371 decisions 3 and 4 and the prototype "A4". Not checked against a screen by us |
| Long train products are broken over two lines in their badge (Euro/med, Inter/city, Regio/nal). | [R] #371 decision 6 |
| Normal ("On time", "Scheduled") is silent. This matches SBB and NS in Part 1 [P], and our own count of 173 of 192 flights reading "Scheduled" or "On time" on 2026-12-24. | [R] and Part 1 |

## Not found, and not checked

- Adif refuses automated page requests (403, see [spanish-long-distance-realtime-sources.md](spanish-long-distance-realtime-sources.md)), so no Adif page was read for this part.
- We did not open an Aena page. The Aena departures wall is described only by the roadmap.
- We found no written rule from Adif or Aena for column order, widths, type sizes or colours. The order and the short names are what the owner saw.
- Whether the time comes first on every Adif screen type (departures, arrivals, platform signs) is not known.
- The row was measured only on sample rows at 375 px in the prototype: 11 trains in a 700 px panel against 8 with the old row ([R] #371).
