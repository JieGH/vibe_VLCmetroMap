# 26. Operator notices and network status in the top bar

Date: 2026-12-23

## Status

Accepted (grilling 2026-12-23; the owner chose variant A of the prototype, put the tram with Metrovalencia, and asked for the recommended answers to be taken as given). Built: the route, the strip, the panel and Renfe (#293), EMT, Metrovalencia and MetroBus (#294 to #296), and the finish in #298: the Feedbacks button removed, Android Back, landscape and safe areas, contrast, privacy texts and the check script. Built for 1.23.0.

## Context

The app shows arrivals but not that a line is cut or diverted. Every operator publishes this, each in its own form; the facts are in [service-status-sources.md](../research/service-status-sources.md). Browsers cannot read most of these sources (no CORS), EMT's page weighs 3.2 MB, and most notices are harmless.

## Decisions

### Top bar
1. **Menu, small search button, status button.** The Feedbacks button goes; "Contact Author" in the menu opens the same form. On 2026-12-23 the owner moved the strip under the menu button, as a low row of four marks, and quick buttons (airport, Nord, Sorolla) took its place beside the search button. The same day the owner folded the four marks into one button at the end of the quick buttons. It shows the worst state (disrupted, new changes, active notices, no data, normal); a tap opens the status sheet on that network.
2. **Four networks:** Metrovalencia (metro and tram together), EMT, MetroBus, Renfe, as the four tabs of the sheet. The button opens it on the worst network (ties go in this order).

### Network Status
3. **Five levels, each with its own shape**, never colour alone: *Disrupted*, *New changes*, *Active notices* (calm), *Normal*, *No data*.
   - Disrupted: a notice in force says that service is suspended or interrupted, or that there is a strike; or FGV's incident feed has an entry.
   - New changes: a detour, works or a closed stop that started in the last 7 days.
   - Active notices: older changes, changes without a date, and broken lifts.
   - Information (timetables, fares, offices) and "back to normal" never change the level. Notices that have not started yet do not either; they are listed with their start date.
4. **No data is not Normal.** If a source fails or its page no longer has the expected structure, the network shows No data.
5. **When a kind cannot be recognised**, the notice counts as a change, so it is never hidden.
   - A notice about one train ("Tren con salida prevista a las 09:20h... con 16 minutos de retraso", "Tren 12345 suprimido") is information, even with words like "suprimido": it stays listed, folded, and never changes the level (#293).
   - A notice is read clause by clause (sentence, line, ";" or "pero"). Each clause gets one kind from short word lists, and the notice takes its most serious clause: disruption, change, accessibility, resolved, information. A clause that is not recognised next to a recognised one is ignored, and a disruption named only as past ("restablecido tras la huelga") or denied ("sin interrupciones") is not one. A broken lift is accessibility also when it is "fuera de servicio"; "about one train" and "about a lift" make only their own clause harmless.

### What a notice tells
6. **Key facts first, built by us from data and so in the user's language:** kind, lines affected, dates. Then the operator's title. The full text opens on tap.
7. **Operator texts are never translated** (as in ADR-0025). Valencian or English where the operator has it, otherwise Spanish with a language tag.
8. **Order:** disrupted, new changes, starting soon, older; information folded under one row. Ended notices are dropped.
9. **Two official links.** Each notice links to its own page at the operator when there is one. Each network always has a link to the operator's status page in the user's language, also when it is Normal and above all when there is No data. Only `https` links on the operators' own hosts are shown.
10. **Time of the check** is shown per network.

### Delivery
11. **One route on our server, `/api/service-status`**, reads the operators, reduces them to one small JSON for all networks and languages, and serves every host (Cloudflare, Netlify, LAN, dev) from one handler. The native apps call it at `xarxa.net`.
12. **Caching:** each source is read at most every 10 minutes, FGV's and Renfe's feeds every 2. After a failure the last good answer is used for up to 60 minutes, with its own time, and the failed read is not repeated before the interval has passed; then No data. One source failing never affects the others. On Cloudflare the reduced result of each source is kept in the location's cache (`caches.default`), because its servers do not share memory; every source answered it on 2026-12-23, so no way around a refusal is needed (#292).
13. **The app** asks when it opens, on return to it, and every 5 minutes while visible. Never in the background, and the map never waits for it.
14. Texts are plain text, never HTML.
15. **Switch:** on by default, `?serviceStatus=0` turns it off on the device. Off hides only the status button; the search button and the quick buttons stay (changed 2026-12-23, there is no wide search button any more).

### Finish (#298)
16. **The Feedbacks button is gone** with its component, styles and texts. "Contact Author" in the menu opens the form.
17. **A sheet, not a modal** (changed 2026-12-24 at the owner's request): status is a sheet like the station boards, the same `BoardSheet` as the Flight Board, with the drag handle and the expand and close buttons. It is not modal (no backdrop, no focus trap); one swipe down closes it. It opens in place of the sheet on screen, except a running Journey, which stays mounted under it, and it is never open together with the Flight Board. Picking a station or pressing the locate button closes it. **Android Back** closes it before the menu and the sheets, under the search and the dialogs. The app keeps which network is open. On open the focus goes to the selected network tab, and back to the button on close.
18. **Safe areas:** the bar and the sheet keep clear of the notch on the left and right in landscape and of the bottom inset. On a phone shorter than 500 px the content of the sheet scrolls as one piece, so the notices get the room. The Android lift of the bar also applies to landscape phones wider than 768 px.
19. **Contrast:** text at least 4.5:1 and icons at least 3:1 in both themes at the largest Font size. Line chips take white or black text, whichever reads better (Renfe C1 and Metro line 2 did not reach 4.5:1 with the official white).
20. **Privacy and credits** name FGV, Metrovalencia, EMT València, Met Go and Renfe, and say that the app asks our server, which reads the operators.
21. **`npm run check:status`** reads the live sources with the app's own readers, per language where the source has several, and exits 1 when one is broken.

## Alternatives

- **Phones read the operators directly** (as for arrivals): impossible in browsers, and 2.2 MB per check for EMT.
- **One button or a headline** (variants B and C): B hides which network is affected, C is cut off on phones.
- **Machine translation:** a wrong translation of a disruption is worse than a Spanish text.
- **Colour for every active notice:** road works last for months, so the warning would always be on.

## Consequences

- Our server is needed for this one feature. If it is down, the strip shows No data and arrivals go on working.
- Three sources are web pages, so a redesign breaks them. They fail to No data, and a test on saved pages plus a check script shows what changed.
- Word lists decide what "suspended" means. A new wording is shown as a change instead of a disruption until the list is extended.

Not included: notices on station boards or in Journeys, push notifications, notices of long-distance trains.
