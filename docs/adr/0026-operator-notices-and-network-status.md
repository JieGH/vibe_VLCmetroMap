# 26. Operator notices and network status in the top bar

Date: 2026-12-23

## Status

Accepted (grilling 2026-12-23; the owner chose variant A of the prototype, put the tram with Metrovalencia, and asked for the recommended answers to be taken as given). Built: the route, the strip, the panel and Renfe (#293), EMT, Metrovalencia and MetroBus (#294 to #296), and the finish in #298: the Feedbacks button removed, Android Back, landscape and safe areas, contrast, privacy texts and the check script. Built for 1.23.0.

Changed on 2027-01-01 at the owner's request: the Status button left the top bar (decisions 1 and 15). The sheet opens from a board's Status button ([ADR-0037](0037-a-status-button-on-every-board.md)).

Changed on 2027-01-02 at the owner's request (#570): the sheet groups notices by their word in one card each, names only the selected tab, says the time of the check under the title (decision 10) and has no fixed foot. The official link (decision 9) is the last row, and a notice's own link is an icon. Decision 8 still holds: the cards stand in the order of their first notice. Of decision 6 the order changed: the word heads the card, then the operator’s text, then lines and dates. Decision 18 changed too: the content of the sheet now always scrolls as one piece, not only on a phone shorter than 500 px.

## Context

The app shows arrivals but not that a line is cut or diverted. Every operator publishes this, each in its own form; the facts are in [service-status-sources.md](../research/service-status-sources.md). Browsers cannot read most of these sources (no CORS), EMT's page weighs 3.2 MB, and most notices are harmless.

## Decisions

### Top bar
1. **Menu, small search button, status button.** The Feedbacks button goes; "Contact Author" in the menu opens the same form. On 2026-12-23 the owner moved the strip under the menu button, as a low row of four marks, and quick buttons (airport, Nord, Sorolla) took its place beside the search button. The same day the owner folded the four marks into one button at the end of the quick buttons. It shows the worst state (disrupted, new changes, active notices, no data, normal); a tap opens the status sheet on that network.
   - 2027-01-01, at the owner's request: this button left the top bar, and with it the worst state of all networks at a glance. The boards' Status button opens the sheet (ADR-0037).
2. **Five networks** (the airport was added 2026-12-26, see 22 to 29): Metrovalencia (metro and tram together), EMT, MetroBus, Renfe, Airport, as the tabs of the sheet. The button shows the worst of the five and opens the sheet on that network (ties go in this order).

### Network Status
3. **Five levels, each with its own shape**, never colour alone: *Disrupted*, *New changes*, *Active notices* (calm), *Normal*, *No data*.
   - Disrupted: a notice in force says that service is suspended or interrupted, or that there is a strike; or FGV's incident feed has an entry (2026-12-26: a delay or a cut shown on Metrovalencia's home page counts the same, see 23).
   - New changes: a detour, works or a closed stop that started in the last 7 days.
   - Active notices: older changes, changes without a date, and broken lifts.
   - **Platform rule (2026-12-30, [ADR-0033](0033-notices-where-they-matter.md) decision 9):** an FGV incident whose text only names another platform ("circulan por la vía 2") is a change in force now, not a disruption, also when the feed or the home page calls it one. It holds only when every clause, in every language, is that sentence or an apology; a delay, a cut or any unknown wording keeps it a disruption.
   - **Hours (same ADR, decision 6):** a disruption or change whose text names its hours is in force only within them. Outside them it is listed with those that start soon and does not count.
   - Information (timetables, fares, offices) and "back to normal" never change the level. Notices that have not started yet do not either; they are listed with their start date.
4. **No data is not Normal.** If a source fails or its page no longer has the expected structure, the network shows No data.
   - 2027-01-02 (#575): when only a part of a network's sources failed, the sheet still says No data, and below it lists the notices it could read, with the line that a part could not be checked. Before, it hid them.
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
11. **One route on our server, `/api/service-status`**, reads the operators, reduces them to one small JSON for all networks and languages, and serves every host (Cloudflare, Netlify, LAN, dev) from one handler. The native apps call it at `xarxa.net`. When our server does not answer, [ADR-0040](0040-the-app-reads-operators-itself-when-our-server-does-not-answer.md) applies.
12. **Caching:** each source is read at most every 10 minutes, FGV's feed, Metrovalencia's home page list, Renfe's feed and the airport's flight count every 2. After a failure the last good answer is used for up to 60 minutes, with its own time, and the failed read is not repeated before the interval has passed; then No data. One source failing never affects the others. On Cloudflare the reduced result of each source is kept in the location's cache (`caches.default`), because its servers do not share memory; every source answered it on 2026-12-23, so no way around a refusal is needed (#292).
13. **The app** asks when it opens, on return to it, and every 5 minutes while visible. Never in the background, and the map never waits for it.
14. Texts are plain text, never HTML.
15. **Switch:** on by default, `?serviceStatus=0` turns it off on the device. Off hides only the status button; the search button and the quick buttons stay (changed 2026-12-23, there is no wide search button any more).
   - 2027-01-01: the top bar has no status button, so off hides the boards' Status buttons and the sheet (ADR-0037).

### Finish (#298)
16. **The Feedbacks button is gone** with its component, styles and texts. "Contact Author" in the menu opens the form.
17. **A sheet, not a modal** (changed 2026-12-24 at the owner's request): status is a sheet like the station boards, the same `BoardSheet` as the Flight Board, with the drag handle and the close button (the handle toggles its size; the side panel keeps an expand button). It is not modal (no backdrop, no focus trap); one swipe down closes it. It opens in place of the sheet on screen, except a running Journey, which stays mounted under it, and it is never open together with the Flight Board. Picking a station or pressing the locate button closes it. **Android Back** closes it before the menu and the sheets, under the search and the dialogs. The app keeps which network is open. On open the focus goes to the selected network tab, and back to the button on close.
18. **Safe areas:** the bar and the sheet keep clear of the notch on the left and right in landscape and of the bottom inset. On a phone shorter than 500 px the content of the sheet scrolls as one piece, so the notices get the room. The Android lift of the bar also applies to landscape phones wider than 768 px.
19. **Contrast:** text at least 4.5:1 and icons at least 3:1 in both themes at the largest Font size. Line chips take white or black text, whichever reads better (Renfe C1 and Metro line 2 did not reach 4.5:1 with the official white).
20. **Privacy and credits** name FGV, Metrovalencia, EMT València, Met Go and Renfe (and, since 2026-12-26, Aena), and say that the app asks our server, which reads the operators.
21. **`npm run check:status`** reads the live sources with the app's own readers, per language where the source has several, and exits 1 when one is broken.

### Changes of 2026-12-26 (the real incident shape, five networks)
22. **FGV's feed has a real shape now.** A first incident was seen on 2026-12-26: `{"incidencias":[{"id","linea_id",…}],"incidencias_translations":[{"incidencia_id","titulo","descripcion","locale":"ES|CA|EN"}]}`. Every language address gives the same content with all three translations. FGV deletes the entry and creates it again with a new id about every 5 minutes, so entries of two answers cannot be paired by id, and one answer can be caught empty between the delete and the create. We still ask the three addresses at once (about 6 % of requests hang), but use **one** answer: the readable one with most entries. A text is the translation's `titulo` and `descripcion`, else the entry's own text, else the generic title with a warning in the log. FGV's line ids 42 to 50 are lines 1 to 9 and 57 is line 10 (its `lineas` endpoint); an unknown id gives no line. No `start` is set: `created_at` is renewed with the entry every 5 minutes, so it is not when the incident began.
23. **Where Metrovalencia shows incidents: the home page.** Its notices page lists lifts only. The home page's own list (the AJAX answer that builds it, `htmlAlertasPrioritarias` and `htmlAlertas`) is a second source of the network, read every 2 minutes, in three languages. An item of category "incidencia" is a disruption; the others are read by the word rules. Lines come from the line icons. When the page's own count ("(N)") is higher than the items read, the answer is partial. Languages are paired by position when their lists are equally long, else only the longest list is used, because a wrong pair would put two notices in one. The links of an incident and of the network's official page are the home pages `/es/`, `/ca/`, `/en/`.
24. **A repeated notice is merged.** The feed and the home page both carry an incident, and the feed sends it once per line. Within one network, notices with the same Spanish (else first) text, start and end become one, with their lines joined and the more serious kind (changed 2026-12-30, ADR-0033 decision 8). Two lifts of one station with different texts both stay.
25. **Renfe's reason.** An alert often only says "Plan alternativo… Más información: <url>". When the link is on renfe.com and its path has `/avisos/` or `/noticias/`, the server reads that page (each link once, 3 seconds, any failure ignored) and adds the paragraphs of its text blocks after the heading (the heading only when there are none, because the alert's title already says the same), up to about 500 characters, to the Spanish text, in place of the link text; the card keeps the link as a button. The title and the Valencian text do not change. Renfe's official status link is `https://grupo.renfe.com/es/es/sala-de-prensa/avisos` in all languages (the English and Valencian pages are 404).
26. **Renfe notices that name only a station** (changed 2026-12-30, ADR-0033 decision 11). An alert with a station's `stopId` and no route was dropped. It is now kept when the station is one of the València network: the notice has no lines and a `stops` list of station codes, which an older app ignores. Other networks' stations stay dropped.
26. **Airport, a fifth network** with two sources. The *notices* are the `#avisos` section of Aena's page of the airport in three languages (`/es/`, `/va/`, `/en/` `valencia.html`). Aena marks travel advice (Brexit, mpox, the UK entry permit) as urgent, so its level says nothing about operations: the kind comes from the word rules, and a text they do not know is information (not a change, unlike the other networks). The *flights* source counts the cancelled or diverted flights of today on our own Flight Board (the same reader, cache and lag guard as `/api/flights`). It gives no notice at 0, and one notice at 1 or more: a disruption from 10 flights and 10 % of today's board, else information. That threshold is our estimate. One board missing gives a partial answer; both missing, none.
27. **The off switch covers Aena's data.** While `FLIGHT_BOARD_OFF` is `1` (ADR-0027 decision 19) the route does not read Aena for the airport at all: the answer has no `airport` network. The app then hides the airport tab, and leaves it out of the worst level and of the button's name. Before the first answer all five tabs show, as No data.
28. **The sheet holds five tabs** at 320 px with 44 px targets, and the keyboard moves over the visible tabs only.
29. **Privacy and credits** name Aena as the source of the airport notices.

## Alternatives

- **Phones read the operators directly** (as for arrivals): impossible in browsers, and 2.2 MB per check for EMT.
- **One button or a headline** (variants B and C): B hides which network is affected, C is cut off on phones.
- **Machine translation:** a wrong translation of a disruption is worse than a Spanish text.
- **Colour for every active notice:** road works last for months, so the warning would always be on.

## Consequences

- Our server is needed for this one feature. If it is down, the last notices stay for up to 60 minutes, the native apps read some operators themselves (ADR-0040), the rest is No data, and arrivals go on working.
- Three sources are web pages, so a redesign breaks them. They fail to No data, and a test on saved pages plus a check script shows what changed.
- Word lists decide what "suspended" means. A new wording is shown as a change instead of a disruption until the list is extended.

Not included: notices on station boards or in Journeys, push notifications, notices of long-distance trains.
