<table>
  <tr>
    <td valign="middle" width="55%">
      <h1><img src="public/favicon.svg" width="72" height="72" align="absmiddle" alt=""> Xarxa</h1>
      <p>
        <a href="https://xarxa.net"><img src="https://img.shields.io/badge/Open%20the%20map-xarxa.net-2563EB?style=for-the-badge&logo=googlemaps&logoColor=white" alt="Open the live map at xarxa.net"></a>
        &nbsp;
        <a href="https://github.com/JieGH/vibe_VLCmetroMap/releases/latest/download/Xarxa-capacitor.apk"><img src="https://img.shields.io/badge/Android-Download%20the%20app-119EFF?style=for-the-badge&logo=android&logoColor=white" alt="Download the Android app"></a>
      </p>
      <p>
        <a href="https://github.com/JieGH/vibe_VLCmetroMap/releases"><img src="https://img.shields.io/github/v/release/JieGH/vibe_VLCmetroMap?sort=semver&label=release" alt="Latest release"></a>
        <a href="https://github.com/JieGH/vibe_VLCmetroMap/commits/main"><img src="https://img.shields.io/github/check-runs/JieGH/vibe_VLCmetroMap/main?nameFilter=Workers%20Builds%3A%20vibe-vlcmetromap&label=Cloudflare%20build" alt="Cloudflare build status of the website"></a>
      </p>
      <p>
        <i>EN</i> · Where every Valencia metro train is, right now, and when the next one reaches you, with live city-bus arrivals and Renfe trains beside it. Honest by design: trains are drawn from live predictions and fade when their position becomes a guess.<br>
        <i>ES</i> · Dónde está cada tren del metro de Valencia, ahora mismo, y cuándo llega el próximo hasta ti, con las llegadas del autobús urbano y los trenes de Renfe en directo a su lado. Honesto por diseño: los trenes se dibujan con predicciones en directo y se difuminan cuando su posición pasa a ser una suposición.<br>
        <i>VA</i> · On està cada tren del metro de València, ara mateix, i quan t'arriba el pròxim, amb les arribades de l'autobús urbà i els trens de Renfe en directe al costat. Honest per disseny: els trens es dibuixen amb prediccions en directe i es difuminen quan la posició passa a ser una suposició.
      </p>
    </td>
    <td valign="middle" align="center" width="45%">
      <img src="docs/demo-phone.gif" width="300" alt="Screen recording of Xarxa on an iPhone: a pin dropped near Grau - La Marina shows live metro departures and nearby EMT bus stops, then the Xàtiva and Alameda stations open with their next trains, and finally the Grau - La Marina station">
    </td>
  </tr>
</table>

## What you can do

**See what is coming**

- **Trains move live** on the real track, with a live countdown for every station. On every network, a departure more than 60 minutes away shows its clock time instead of minutes.
- **City buses too:** live EMT València arrivals at any stop, loaded when you tap it.
- **Renfe Cercanías and Regional trains:** lines C1, C2, C3, C5 and C6 are on the map in the official Renfe colours, with a red train on a white square at each station. Like Metro, the lines stay soft until you tap a station: then its lines light up and the live trains on them appear, with a delay badge from 5 minutes. Tap a train for its destination, next station with arrival time, delay and platform. A station opens a departure board like the EMT one: Now from the bundled timetable plus the live delay and platform, a Timetable tab with the day stepper, and Go to plan a journey there. Renfe trains from stations within 450 m show as Connecting trains and in the station sheet's Train tab; tap a card to open that station's board. Boards list Cercanías trains only; stations served only by Regional trains stay on the map without a board. València Nord and Joaquín Sorolla are the exception: their boards list every train, long-distance and Regional included, from Adif's station screens, with each train's name on a badge in its operator's colour (Cercanías keep their line colours) and Adif's own short station names. The list is as long as Adif's, with a "Tomorrow" line where the next day starts, and Adif's note, such as a trip by road, shows under the train (the board shows "Long-distance trains unavailable right now" when Adif sends nothing). Joaquín Sorolla shows its operators, Renfe, Iryo and Ouigo, in one block beside its name when you zoom in close. Long-distance trains are not drawn on the map. A cancelled Cercanías train stays on every board until its scheduled time, struck through and marked "Cancelled"; cancelled long-distance and Regional trains are not marked yet. Renfe live data is best-effort: when the feed fails, markers fade and boards fall back to the timetable.
- **MetroBus (yellow ATMV buses):** the metropolitan buses are on the map as yellow stops. Tap one for a board with live times and a timetable, open a line to see its yellow route and stops, and find them in search, nearby and as Connecting buses. The station sheet has a MetroBus tab of its own next to EMT, each listing only its network; where a stop is shared with EMT, its board lists both. The offline map covers every MetroBus stop and the whole Renfe network except the C5 beyond Barracas and the C6 beyond Castelló, and a stop's timetable is bundled with the app so it opens at once; live times replace it when they arrive.
- **Boards that read like a station screen:** the boards of the Renfe stations and the airport share one row with three columns: destination, platform (or gate or belt) and time. The big time is always the scheduled one, the time on your ticket. When a train or flight is late, the new time stands below it, in orange from 5 minutes; a train on time counts down there in the last 10 minutes, in red within 2 minutes. Under the destination are the train or flight number and any news: soft green is go now (check-in desks, boarding, landed), orange is late or changed, a red label is last call, and soft red with the name and the time struck through is cancelled. "On time" and "Scheduled" are not written, but a screen reader hears them. The platform, gate or belt is black on yellow, with the sector of the platform when Adif gives it ("3C"). A flight you can no longer catch goes quiet as a whole. On these boards a word or a number always says the same as the colour. The Connecting Trains cards and the panel of a tapped Renfe train use the same colours but still count down up to 60 minutes (a late train on a card is only orange, without a word, because the card has one line); Metro, EMT and MetroBus keep their countdown colours, from green (far) to red (due).
- **Service status of every network:** the Status quick button beside the search button shows the worst state of Metrovalencia (metro and tram), EMT, MetroBus, Renfe and the airport: disrupted, new changes, active notices, no data or normal (no data is never shown as normal). Tap it to open a sheet like the station boards on that network, with the five networks as tabs, and read the operator's notices with their lines and dates, in the operator's own words (not translated), with a link to each notice and to the page where the operator publishes them. A Metrovalencia incident shows the operator's message and the line, a Renfe notice that points to a page shows that page's text, and the airport tab shows Aena's notices and how many of today's flights are cancelled or diverted. Our server reads the operators every few minutes; when one cannot be read, its tab says No data. `?serviceStatus=0` hides only that button. Beside the search button, quick buttons open the Airport flights board and the boards of València-Estació del Nord and València-Joaquín Sorolla, which open expanded. A quick button replaces the sheet on screen (a journey stays open under Airport and Status), and one swipe down on the top of a sheet closes it. To send feedback, use Contact Author in the menu.
- **Flights at Valencia Airport:** from Airport flights in the menu, the plane quick button beside the search button, the plane marker on the map at the airport or the panel of the metro station Aeroport, a sheet like the station boards (in the app theme) with the departures and arrivals, one list at a time with a Departures and Arrivals switch. Each row shows the airline's logo, the city in your language with the full flight number, the check-in desks (from 3 hours to 60 minutes before the scheduled time, our estimate, because Aena does not say when they open or close), the airline's other numbers and the status, the gate or belt in its own column, and on the right the scheduled time with the new time under it when it changes. Nav in its header plans a journey to the metro station Aeroport. Tap a flight for its terminal, check-in desks, hall and aircraft type, or search by flight number, city or airline. A cancelled flight stays for 2 hours after its scheduled time, struck through. On Android, Back closes the open flight, then the search, then the board, and so does Escape; in a browser, Back closes the board. The flights come from Aena through our server, so your device does not contact Aena to show the board (only if you open the link to Aena's page does your browser go there), and the times are not official. `?flightBoard=0` hides it on a device.
- **Metro and bus side by side:** drop a pin or find yourself to see trains within 450 m and buses within 300 m.
- **Nearest station in one tap**, with the walk time. While the app is open, your position follows you; nothing runs in the background.
- **Timetable for every Metro station and bus stop:** switch between Now and Timetable, pick any of the next 8 days and an hour, jump to the first or last departures, or show one line only.
- **Scheduled departures after the live ones:** the live list adds the next 2 hours, also when a stop has no live buses.

**Get there**

- **Search that puts your station first:** the search button finds metro stations, Renfe stations, places, street addresses, lines and bus stops, in that order; for a line or stop number, lines and stops come first. Spanish names work as well as Valencian ones, such as "plaza España" for Pl. Espanya.
- **"Where are you going?"** searches stations, bus stops (by name or number), street addresses and landmarks, and suggests popular ones before you type. MetroBus stops and Renfe stations, and places near them, work as destinations; a Renfe station board has Get me here.
- **Compare journeys** by Metro, EMT bus, MetroBus, Renfe Cercanías and on foot, including towns that Metro and EMT do not reach. You change between EMT and MetroBus at Shared Stops, with no walk. They are ranked by arrival, changes, waiting and walking. A journey is never planned on a train known to be cancelled (Cercanías). The fastest and the best direct ride stay in the list, and walking is always offered. When no ride is close, the planner looks up to 5 km for a stop and offers walks of up to 120 minutes marked "Long walk"; if it still finds nothing, it says why.
- **See the route on the map:** Metro on the real track, buses along the street (MetroBus in yellow, re-timed by its live times), Renfe trains on their track in the line colour (re-timed by the live delay, with the platform; when Renfe stops sending the delay, it is worked out from the predicted arrival), walks on streets and footpaths, with entry, exit and transfer signs.
- **The trip follows you:** tap Navigate, then Go. Steps and map follow your location and detect when you board and get off. Once you are at the second stop of the ride, the trip moves on by itself. When GPS is weak, the timetable takes over. After the last departure it says that service has ended.
- **See your bus coming:** while you plan, walk or wait, the map shows the bus you will board, by GPS or estimated from its arrival time, with the minutes left. For a Renfe train it shows the train you will board when the live feed has it.

**Make it yours**

- **Light, dark or auto**, with the same round buttons and solid panels on every screen, and text up to XXL that also scales the map markers.
- **English, Español and Valencià.**
- **Follow one line** to highlight it on the map.
- **Departures board** for a spare screen: [?mode=dashboard](https://xarxa.net/?mode=dashboard).
- **Works on a poor connection:** on the website only the parts of the map you look at are downloaded, in small pieces that the browser keeps; the Android app has the map built in. Live times need a connection. On the website, if the map or a train board cannot load, only that part shows a message with **Try again**.

---

## Get Xarxa

| | |
|---|---|
| **Web** | Open **[xarxa.net](https://xarxa.net)** in any phone or computer browser. Nothing to install, and always the newest version. |
| **Android** | **[Download the app](https://github.com/JieGH/vibe_VLCmetroMap/releases/latest/download/Xarxa-capacitor.apk)** (free APK, Android 7 or newer). From 1.14.1 the app tells you when a new version is out, and its menu has **Check for updates**. |
| **iPhone** | There is no iPhone app yet. Open [xarxa.net](https://xarxa.net) in Safari, tap Share, then **Add to Home Screen**. |

### Install on Android

1. On your phone, open the **[download link](https://github.com/JieGH/vibe_VLCmetroMap/releases/latest/download/Xarxa-capacitor.apk)**.
2. When it has finished downloading, open the file.
3. If Android asks, allow installing from your browser. The app is not on Google Play yet.

**Updating:** from 1.11.0 or newer, install over the old app; your settings stay. From 1.8.1 to 1.9.2, uninstall it first, which deletes its saved settings: the signing key changed.

Prefer automatic updates? Add `https://github.com/JieGH/vibe_VLCmetroMap` to [Obtainium](https://obtainium.imranr.dev) and set the APK filter to `.*capacitor\.apk`.

What changed in each version: **[Releases](https://github.com/JieGH/vibe_VLCmetroMap/releases)**.

## How the trains are placed

Metrovalencia publishes when a train is due at a station, but not where it is. Xarxa works that out: it takes the live predictions and walks each train backwards along the real rail geometry, to the point those predictions imply. Against live data this is about 130 m off on average. The details are in [DEVELOPERS.md](DEVELOPERS.md).

## Questions

- **Is it official?** No. It is an independent project, not affiliated with or endorsed by [FGV](https://www.fgv.es), which owns the Metrovalencia name, brand and data, nor by EMT València, ATMV (MetroBus) or Renfe, whose public arrival times it shows.
- **How does it get the bus times?** Only when you ask: tapping a stop, or opening a pin or your own location, fetches that stop's arrivals from EMT València's public service, briefly cached. The same holds for MetroBus stops. Xarxa never polls all stops in the background.
- **What about my privacy?** No accounts, ads or cookies. The app does send usage events to the developer (visits, the stations, stops, lines and trains you open, the features you use, routes you open or start, pins you drop, searches and journeys that found nothing, error reports, and feedback when you send it). They go to the developer's private Telegram chat and to a Usage Log in a Cloudflare database restricted to the EU, where events are deleted after 90 days. Pins and the ends of routes are rounded to about 100 m. The log has no IP address, email, user agent, exact position, address or search text; Telegram no longer gets your IP address or exact positions, but shows your approximate location (city, region, country), device details and, with feedback, your email if you give one. Feedback text is stored as you wrote it, in both places, and Telegram does not delete messages automatically. A switch under About, Privacy, "Send usage and error reports", turns the reports off (feedback is not affected). The app asks our server for the service status of the networks when it opens and every 5 minutes while it is on screen, without your location (our server reads the operators' notices, so they see our server, not you). The flight board asks our server for Valencia Airport's flights while it is open; our server asks Aena, so Aena sees our server, not you, and the request carries no location. Only if you open the link to Aena's page does your browser go there. The Android app asks GitHub for the newest version at most once a day, so GitHub sees your IP address. See the [privacy policy](docs/capacitor/privacy-policy.md).
- **Something is wrong or missing?** [Open an issue](https://github.com/JieGH/vibe_VLCmetroMap/issues), or write to the author from the menu inside the app.
- **Where is the old address?** The previous site (`tangerine-panda-1aeea5.netlify.app`) now just points visitors to xarxa.net.

## For developers

Building, running, hosting, data sources, architecture and releasing: **[DEVELOPERS.md](DEVELOPERS.md)**.

## Credits and license

Made in Valencia by Jie Lei. Code: source-available, all rights reserved, see [LICENSE](LICENSE); reuse, redistribution or modification needs written permission. Thanks to FGV for the live data, to OpenStreetMap's contributors for the track geometry, and to Protomaps for the offline map. FGV's data, OpenStreetMap's and the Metrovalencia brand carry their own terms.
