# 27. Flight Board for Valencia Airport

Date: 2026-12-23

## Status

Accepted, built in #303 to #309, without aircraft (decision 20). Decision 5 is changed by [ADR-0028](0028-one-colour-language-for-the-boards.md): the row has Status Colours, New time shows only from 5 minutes late, the scheduled time is quiet, and a flight that can no longer be caught goes quiet as a whole. [ADR-0030](0030-station-boards-read-like-a-spanish-station-screen.md) changes it again: three columns, the scheduled time is always the big one and the new time stands below it, and codeshare numbers stand still. Grilling 2026-12-23: the owner chose variant B of the prototype, asked for a phone version, and asked for the recommended answers to be taken as given.

## Context

Metro lines 3 and 5 end at the airport, but the app says nothing about flights. Aena publishes them on its website through an undocumented feed. Aircraft broadcast their position (ADS-B), and volunteers publish it. The facts and measurements are in [airport-flights-sources.md](../research/airport-flights-sources.md).

## Decisions

### Place in the app
1. **A Flight Board that is a sheet like the station boards** (changed 2026-12-23 at the owner's request; first it was a full-screen board that was always dark, variant B). It is the same sheet as the Renfe Station board: a bottom sheet on a phone in portrait, a right panel in landscape, in the app theme (light or dark), with the drag handle and the expand and close buttons, and a Departures and Arrivals pill like Now and Timetable. It opens expanded. It is not modal: the map and the top bar stay usable, and picking a station or pressing the locate button closes it. One swipe down closes it, also when it is expanded (changed 2026-12-24). Opened from the quick button it replaces the sheet on screen, except a running Journey, which stays mounted under it; from the menu row, the Aeroport panel row or the map marker it opens over the sheet, and closing returns to it. It is not a tab of a station panel (A) and not a map view (C). Its header has a Nav button (added 2026-12-26 at the owner's request) that closes the board and starts a Journey to the metro station Aeroport, in that station's sheet, because that sheet owns the trip guards.
2. **Three ways in** (the menu row went in v1.34.0, #408, at the owner's request: the menu holds settings and pages only): a row in the panel of the metro station Aeroport, a quick button with a plane in the top bar (beside the search button), and a plane marker on the map at Terminal 1. The quick button and the marker disappear when the board is off. The address is `?mode=flights`, so back, reload and sharing work. The map marker scales with the zoom like the metro dots, with a minimum of 0.7, so it stays visible zoomed out (added 2026-12-26 at the owner's request).
3. **On by default**, `?flightBoard=0` turns it off on the device.

### Phone first
4. **One list at a time, at every width** (changed 2026-12-23 at the owner's request; first two lists stood side by side from 900 px). The pill switches between Departures and Arrivals, and opens on Departures. A switch starts the other list at the top. A search that matches only the other list offers it with a button.
5. **The rows of the station boards** (changed 2026-12-23 at the owner's request; first six columns from 1100 px and two lines below): the airline's logo, then the city with the operator's full flight number as a badge after it, and under them the gate or belt, the status word and the other numbers of a codeshare. On the right is the expected time (the scheduled one when there is none), with the words New time before it when it differs from the scheduled one, also when earlier or under 5 minutes later, and under it, when they differ, the scheduled time and the delay from 5 minutes (+45 min, and from an hour +1h 10m). There is no minutes countdown, because for a flight the status matters. Nothing in the row is grey and nothing is cut with an ellipsis: a long city and the second line wrap, also at the largest Font size, where the times move up beside the logo. No horizontal scrolling and no city cut to a few letters at 320 px. Every column has a heading, the airline's one only for a screen reader. The whole row is a tap target. While check-in is likely open, a departure also shows its desks before the gate (added 2026-12-23 at the owner's request), in the `go` colour, so that yellow marks only the gate. Aena names the desks about 12 hours ahead but not when they open or close, so the row shows them from 3 hours to 60 minutes before the scheduled time and never once boarding has started; 60 minutes is Ryanair's limit as reported by travel sites, and other airlines may close later. Outside that window the desks are only in the opened flight.
6. **A tap opens the flight in place:** all flight numbers, desks, gate, hall, belt, terminal, aircraft and its live facts (the aircraft facts are on hold, decision 20). Rows and buttons are at least 44 px high.

### What a row says
7. **One row per flight.** Codeshares are merged under the operator's number; the others take turns in the second line, as the next other number with +N for the rest (they stand still with reduced motion), and are all listed on tap. The operator's own number is the badge after the city.
8. **Delay is separate from status**, so a flight can be "Gate closed" and 55 minutes late. It shows from 5 minutes. A Cancelled Flight never shows a delay or an expected time, although Aena sends one.
9. **Leaving the board:** a departed flight 15 minutes after it left, an arrival 30 minutes after its bags, a Cancelled Flight 2 hours after its scheduled time, because people come looking for it. Aena sends no moment of departure and no moment of the bags, so the expected time stands in for both. Any other flight that is not cancelled leaves 3 hours after its expected time (else its scheduled time), so no status can keep a flight on the board for ever. The board ends with the end of tomorrow, Madrid time, by scheduled time, although Aena sends three days; the server drops the rest and the app applies the same rule as time passes.
10. **An unknown status code** shows as scheduled and is logged, never hidden and never guessed.

### Fast and accurate
11. **Aena is asked with a unique address each time.** Its cache answers the plain address with data up to 9 minutes old, so a flight went from departed back to gate closed. Measured on 2026-12-23: the unique address avoids that old copy, but it does not give the newest answer. Aena answers from several servers and some lag minutes behind the others, also on a unique address. Over 243 reads of one board about 120 went back to an earlier version, and in our recording 465 of 647 visible changes were jumps back (a gate appears, vanishes and returns; INI and FLY, 16:40 and 16:30, belt 5 and 11). A lag lasts 10 minutes or more.
12. **An older answer never replaces a newer one, and the server reaches this flight by flight.** The first plan was to compare `Last-Modified`, but it is only the moment of the answer, so it never went back while the content did in about half of the reads, and it is removed. The server now keeps a small history with each good read (`server/flights/lagGuard.js`). For every flight and every field (status, expected time, gate, belt, desks, hall, terminal) a value it has not seen before is shown at once, so a new gate, a new expected time and a cancellation are never held up. A value it has seen before, or one that looks like a step back (a lower status, an empty gate replacing a known one), is shown only after it has been read without a break for 5 minutes, because a real return keeps coming while a lagging server shows it only now and then. A higher status, a cancellation and a diversion always pass at once (a cancellation and a diversion rank together). Of the time in which nobody read, only 90 seconds count towards a hold, so when someone looks only every few minutes a step back needs four or five reads, about 6 to 20 minutes, and nothing wrong stays for ever. A flight missing from an answer stays until it is missing from every answer for 5 minutes, and a dropped flight that a lagging answer still has is not brought back until it is read without a break for 5 minutes. The history keeps nothing for what never changed, expires 30 minutes after a flight leaves, and starts again after a pause of more than 5 minutes between reads. Replayed on the recording, jumps back fall from 197 to about 1 an hour, and no new change was held up (`docs/research/airport-flights-sources.md`, "Replay of the rule"). Its limits: the first answer after a cold start can be a lagging one and is shown; if a newer answer comes first and a lagging one next, the lagging value is shown until the true one has been read for 5 minutes (about 8 in 100 cold starts on a changing field showed a wrong value later, for 3 minutes in the middle and 15 at the worst); a lag that answers more than 5 minutes in a row gets through; a real return to an earlier value appears 5 minutes late; a flight that really leaves Aena's board can stay up to the length of the lag, or longer when the board is read only now and then. The aim stays: an older answer does not replace a newer one.
13. **Our server reads each board at most every 30 s and the aircraft at most every 15 s**, only while someone looks, and shares the answer between everyone. The unique address costs Aena real work, so the client never calls it and no other request uses it. The 30 s limit holds per Cloudflare location, not worldwide, and after a cold start (nobody looked for 10 minutes) visitors who arrive together may each read once.
14. **ADS-B moves a flight forward, never back.** An arrival seen on the ground at the airport is Landed, a departure seen in the air is In the air, and an arrival seen flying is In the air, also when Aena has not said so yet. Gate, belt, expected time and cancellation always come from Aena. We do not compute our own arrival time.
15. **An aircraft is matched by callsign, or by airline, route and time**, using the operator's code (IB2433 flies as ANE74XV). Without a fitting aircraft the flight simply has none. A match never comes from time alone.

### Delivery
16. **One route, `/api/flights`**, one handler for Cloudflare, the LAN server and Vite dev, small JSON in one answer. The native apps call it at `xarxa.net`. Netlify is left as it is and does not get the route (owner, 2026-12-23).
17. **Failure:** the last good board serves for up to 10 minutes with its own time and a warning, then No data with a link to Aena's page. Without aircraft data the board works on.
18. **City names in English, Spanish and Valencian** from our own table by airport code. Aena sends Spanish only. An airport not in the table shows Aena's name, tidied.

### Rights
19. **The owner decided to build and publish without waiting for permission.** Aena's legal notice asks for written authorisation, adsb.fi allows personal, non-commercial use and must be cited with a link, and adsbdb's routes may not be copied into another database. So: sources are credited, adsbdb is asked per callsign and never bundled, and the server has an off switch that needs no new app version. If a source refuses us, the board shows No data; we do not work around a refusal.

### Aircraft, on hold
20. **The Flight Board ships without aircraft** (owner, 2026-12-23). From Cloudflare, adsb.fi refuses us (403) and adsb.lol had no requests left (429). We ask adsb.fi for permission and do not work around the refusal. Decisions 14 and 15 and the aircraft part of 13 apply once a source allows the use (#306); until then only Aena is asked and credited.

### Logos
21. **Airline logos are bundled** in `public/airlines/{code}.png` (changed 2026-12-23 at the owner's request), so a phone never contacts a third party and they work offline and in the native apps. The source is Google Flights' public image server. The logos are trademarks of the airlines. An airline without a file shows only its number. A new airline needs `npm run fetch:airline-logos`.

## Alternatives

- **Aena's plain address:** lighter for Aena, but stale and it goes backwards.
- **A paid flight API:** licensed, but costs money per call and was not compared for accuracy at this airport.
- **Only Aena:** simpler, but no aircraft facts and later news of landings.
- **Flights as rows in the station panel:** it hides two long lists behind a metro board.

## Consequences

- An undocumented feed can change or close without notice. A check script reads the live source with the app's own reader.
- Someone may ask us to stop. The off switch makes that a matter of minutes.
- No real cancellation at Valencia was seen yet; the rule rests on real rows from Barcelona.

Not included: aircraft on the map, notifications, other airports, flight history.
