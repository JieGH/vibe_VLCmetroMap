# 35. The map steps back, cards and controls step forward

Date: 2026-12-31

## Status

Accepted. Built: decisions 1 to 3 and 5 to 12 for the Cards and the Map Ground (#536, #537), and decision 4 with the Floating Control and menu surface (#538). All screens were checked in both themes (#539). Open: the owner's phone test and release (#540, #541). The owner chose version E ("layers + outline") from five pictures on 2026-12-31 and asked for the recommended answers of the grilling to be taken as given.

## Context

The owner finds the dark theme too dark and the light one too bright, most of all in the top bar. The text is not the cause: it measures 12.8:1 (dark) and 17.6:1 (light) on a card. The surfaces are: a card and the bar are 1.16:1 against the dark map's land and 1.06:1 against the light one, so they do not stand out from the map.

Apple's Dark Mode guidance gives surfaces in front a brighter colour than those behind. WCAG 1.4.11 asks 3:1 only for what is needed to recognise a control; the icon and name do that here, but W3C encourages a visible edge.

## Decisions

1. **Three layers, each lighter than the one behind it in the dark theme:** Map Ground, Card, Floating Control. In the light theme the Map Ground turns grey, and Cards and Floating Controls are white.
2. **Values:**

   | | Dark | Light |
   |---|---|---|
   | Map Ground | `#1a1c20` | `#e2e6eb` |
   | Card | `#323947` | `#ffffff` |
   | Floating Control, and the menu | `#414b5c` | `#ffffff` |
   | Outline of a Floating Control, 1.5 px | `#8c99ae` | `#76839a` |

3. **Cards are darker than in the chosen picture (`#414b5c`).** At that value the red, orange and green words fall below 4.5:1 on striped and opened rows, and making them pass would wash them out. The menu keeps the lighter value because it has no Status Colours.
4. **Only Floating Controls get the outline.** It reaches 3:1 against the Map Ground. Cards are large and need no line; one around everything would be noise.
5. **Countdown Heat changes in one place:** the dark red of "Arriving" becomes `#ff8488`. The other four bands and the whole light ramp stay. This is the one change to the owner's fine-tuned Metro and bus rows.
6. **The dark Status Colours are lightened only as far as 4.5:1 needs,** with the same meanings (ADR-0028).
7. **The light map gets white streets on grey land.** Parks, water and street names are darkened so the limits of #456 still hold. New Region Pictures are made (ADR-0034).
8. **No switch and no new setting.** Light, Dark and Auto stay; each step is one commit that can be reverted.
9. **Colours only.** No size, place, shape or text changes.
10. **The hairline and the panel shadow are a little stronger,** as in the chosen picture. `--border-color` is white 16% (dark) and `#0f172a` 16% (light), and `--shadow-panel` changed with it.
11. **`--bg-inset` is the surface of the small boxes inside a card:** a departure in a Metro or bus stop card, and the journey countdown. In the dark theme it is black 22%, darker than the card. In the light theme it is the card colour, because a visible grey (6% black or more) there drops the Countdown Heat below 4.5:1 and the ramp does not change (decision 5).
12. **Journey cards have the card colour,** so the red "Cancelled" stays readable on them. A cancelled departure that is chosen keeps its outline and has no blue tint.

## Alternatives

- **Outline only (A):** the smallest change, but the screens stay as dark and as bright.
- **Blue surfaces (C):** compete with the Line and Status Colours.
- **Reversed bar (D):** the strongest bar, about 13:1, but it draws the eye from the departures and is bright at night.

## Consequences

- Metro Lines have a little less contrast on the grey land than on white; to be looked at in the check of all screens.
- The Play Store and README pictures show the old colours.
