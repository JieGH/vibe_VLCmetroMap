# 31. Wide windows and sideways phones

Date: 2026-12-26

## Status

Accepted (grilling 2026-12-26; the owner asked for the recommended answers to be taken as given). Built in release 1.33.0, in the tickets #382 to #388 of #381. The build follows the decisions; where it adds to one, the decision says so.

## Context

The app has two layouts: a sheet at the bottom below 820 px, and a panel on the right from 820 px. A laptop, a large monitor and a phone turned sideways share the second one. Measured in Chromium on 2026-12-26: a board takes 820 of 1440 px, the locate button is behind the panel, the map centres as if an open menu were not there, and a sideways phone (844x390) shows three trains.

## Decisions

1. **The panel stays on the right**, where the owner put it. No new layout, no third column.
2. **A board is at most 35rem wide when expanded** (560 px at Font size M), so a name and its time are read as one row. It is rem, so it grows with the Font size. "Todo" keeps its widths, because it has two columns.
3. **What floats over the map follows the measured panel**, never a copied width: the locate button and the zoom buttons stand beside whichever panel is open.
4. **The map centres in what is visible**, between an open menu and the panel. Opening or closing the menu does not move the map by itself. A Renfe Station is centred from 769 px, which it never was before.
5. **A sideways phone is a window from 769 px wide and at most 500 px high.** There the panel starts at the top, beside the top bar, and takes the width that is left, at most 400 px, clear of the notch. The top bar does not change. "Todo" keeps the two columns it has on an upright phone. Expanding does not make this panel wider. Built as decided, with two additions: opening a panel there closes the menu, and a menu opened over a panel puts the panel under the bar until it closes, because only about 60 px would be left beside the bar.
6. **From 769 px the search opens at its button and the map is not darkened.** On a phone it stays as it is.
7. **Zoom buttons show only with a mouse or trackpad**, above the locate button. Built to show only where the side panel is used (from 820 px, and on a sideways phone) and with `(hover: hover) and (pointer: fine)`, because on a low window the column would leave the screen above the sheet.
8. **The menu starts closed at every size** (the owner, 2026-12-26, #388). This reverses #124, which opened it by itself from 1600 px: with "Todo" open, only 41% of a 1920 px window showed the map. Its width there, the Font size L and the rule that a click on the map leaves an opened menu open stay.

## Considered and rejected

- The panel on the left, like Google Maps: it would undo the owner's choice and sit under the menu.
- Icons without words in the top bar of a sideways phone: about 80 px more for the panel, but the names are what makes the buttons clear.
- The side panel below 769 px: the top bar fills the whole width there, so nothing is left beside it.
