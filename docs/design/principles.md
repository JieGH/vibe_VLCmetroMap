# Design principles

How colour works in this app, and what to check before adding or changing a screen. The exact values, contrast ratios and every state are in [board-colours.md](board-colours.md), the reasons in [ADR-0028](../adr/0028-one-colour-language-for-the-boards.md), the terms in [CONTEXT.md](../../CONTEXT.md).

## Where this applies

| Surface | Colour rule |
|---|---|
| Flight Board, every Renfe surface | The colour language on this page |
| Metro, EMT and MetroBus rows | The Countdown Heat ramp: colour says how soon. This is the owner's fine-tuned design; do not change it. Whether these rows follow is the owner's decision (#319) |
| A new board or list of departures | This page, unless the owner says otherwise |

## Principles

1. **One colour, one meaning.** A colour means the same thing on every surface that uses this language. If orange says "late" on a flight, it cannot say "soon" on a train.
2. **Who and what never mix.** The Identity Colour (airline logo, operator badge, line badge) says who runs it and stands only in the first column. The Status Colour says what to do and stands only in the other columns. So Iryo's red badge never reads as an alarm.
3. **Colour marks what needs attention.** Normal is plain text: on time and scheduled get no colour. If everything is coloured, nothing stands out.
4. **The strongest colour goes to what the traveller needs first.** Where to go is black on yellow, like an airport sign. Solid red is only for "almost too late".
5. **Colour is never the only signal.** A word or a number always says the same, for colour-blind readers and screen readers. Known exception: a late train on a Connecting Trains card is only orange, because the card has one line per train.
6. **Step back, do not fade.** What is too late to act on goes quiet with the quiet text colour. Text never loses contrast through opacity, not even on a line badge; only a logo may.
7. **Show the change, keep the plan.** A changed time stands beside the scheduled one. A strike means cancelled and nothing else.
8. **Readable everywhere.** Every text reaches 4.5:1 in both themes, also on an opened row. Label fills are solid, because a see-through fill fails there.
9. **Nothing is cut.** Labels wrap as a whole, names wrap between words, and no text on these boards ends in an ellipsis. The one-line Connecting Trains cards are the exception.
10. **The same thing looks the same everywhere.** Flights and trains share one row, and the website, iPhone and Android look alike.

## The Status Colours

| Role | Meaning | Look |
|---|---|---|
| `place` | Where to go: gate, belt, platform | Black on yellow |
| `go` | Act now: check-in desks, boarding, landed, baggage | Soft green |
| `change` | Not as planned: delayed, new time, new gate, diverted | Orange |
| `hurry` | Almost too late: last call, a train leaving within 2 minutes | Solid red label, or red digits |
| `off` | Will not run: cancelled | Soft red, name struck through |
| `past` | Too late to act: gate closed, departed, finished | Whole row quiet |
| `number` | Flight or train number | Soft blue |
| none | As planned | Normal text |

## In code

- The colours are the CSS variables `--status-<role>-text` and `--status-<role>-fill` in `src/index.css`. Do not write a role colour anywhere else.
- Rows use `src/components/BoardRow.jsx`. The caller decides the facts and the role; the row decides the look.
- `src/statusColours.test.js` checks the contrast. A new role or value must pass it in both themes.
- Before adding a role, check whether an existing one already has that meaning. A new role, or a new meaning for a colour, is a design decision: ask the owner and record it in an ADR.
