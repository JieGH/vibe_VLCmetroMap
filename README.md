<h1 align="center"><img src="public/favicon.svg" width="72" height="72" align="absmiddle" alt=""> Xarxa</h1>

<p align="center">
  <a href="https://xarxa.net"><img src="https://img.shields.io/badge/Open%20the%20map-xarxa.net-2563EB?style=for-the-badge&logo=googlemaps&logoColor=white" alt="Open the live map at xarxa.net"></a>
  &nbsp;
  <a href="https://github.com/JieGH/vibe_VLCmetroMap/releases/latest/download/Xarxa-capacitor.apk"><img src="https://img.shields.io/badge/Android-Download%20the%20app-119EFF?style=for-the-badge&logo=android&logoColor=white" alt="Download the Android app"></a>
  <br>
  <a href="https://github.com/JieGH/vibe_VLCmetroMap/releases"><img src="https://img.shields.io/github/v/release/JieGH/vibe_VLCmetroMap?sort=semver&label=release" alt="Latest release"></a>
  <a href="https://github.com/JieGH/vibe_VLCmetroMap/commits/main"><img src="https://img.shields.io/github/check-runs/JieGH/vibe_VLCmetroMap/main?nameFilter=Workers%20Builds%3A%20vibe-vlcmetromap&label=Cloudflare%20build" alt="Cloudflare build status of the website"></a>
</p>

<p align="center"><b>Valencia's public transport, live in one map</b></p>

<p align="center">Metro, tram, EMT and MetroBus buses, Renfe trains and airport flights. See what leaves near you and when, find the way to your stop on a clear map with street names that turns to where you look, read the station boards with departures, arrivals, platforms and delays, plan a journey door to door, and check the service status of every network from any station, stop or airport board, with disruptions and changes marked on the lines they affect. In English, Español and Valencià, on a phone or a computer.</p>

<p align="center"><img src="docs/screenshots/0-banner.webp" width="100%" alt="Xarxa: all of Valencia, live. Metro, tram, EMT bus, MetroBus, Cercanías, AVE, flights and walking; one plan from door to door; see your bus coming, 1 minute away; the station board in your pocket, with the platform"></p>

<table>
  <tr>
    <td width="33%"><img src="docs/screenshots/1-live-metro.webp" alt="Xarxa on a phone: the metro station Colón with live trains of lines 3, 5, 7 and 9 on the map and the next departures counting down below"></td>
    <td width="33%"><img src="docs/screenshots/2-near-you.webp" alt="Xarxa on a phone: the city centre beside Estació del Nord with metro, Renfe, EMT and MetroBus departures side by side"></td>
    <td width="33%"><img src="docs/screenshots/3-journey.webp" alt="Xarxa on a phone: a journey to the airport by EMT bus 94 and then metro line 3 or 5, with the transfer on the map and the steps below"></td>
  </tr>
  <tr>
    <td width="33%"><img src="docs/screenshots/6-warnings.webp" alt="Xarxa on a phone: a bus stop with live times in green, two diverted lines with a red question mark, a MetroBus timetable time with a calendar because its feed is down, and a red Disruption button"></td>
    <td width="33%"><img src="docs/screenshots/4-station-boards.webp" alt="Xarxa on a phone: the València-Estació del Nord board at midday, with tabs for departures, arrivals and timetable, a delayed Euromed, a cancelled Cercanías train, a bus replacing a train, and platforms on the next trains only"></td>
    <td width="33%"><img src="docs/screenshots/5-airport.webp" alt="Xarxa on a phone: the Valencia Airport departures at midday, with tabs for departures, arrivals and timetable, last call, boarding, a new gate, a cancelled flight, a delay and check-in desks"></td>
  </tr>
</table>

<p align="center"><img src="docs/screenshots/10-timeline.webp" width="100%" alt="How Xarxa grew, in 2026: live metro trains (20 Oct), city buses (26 Oct), the journey planner (28 Nov), MetroBus (15 Dec), Renfe trains (16 Dec) and airport flights (23 Dec)"></p>

<p align="center"><sub>The station, airport, nearby, journey and warnings screens show example data for a busy midday, not real delays, cancellations or disruptions.</sub></p>

<p align="center"><a href="docs/features.md">Everything it can do</a></p>

## Get Xarxa

- **Web:** open [xarxa.net](https://xarxa.net) in any phone or computer browser. Nothing to install, and always the newest version.
- **iPhone:** there is no app yet. Open [xarxa.net](https://xarxa.net) in Safari, tap Share, then **Add to Home Screen**.
- **Android** (Android 7 or newer, with an up-to-date Android System WebView):
  1. Open the **[download link](https://github.com/JieGH/vibe_VLCmetroMap/releases/latest/download/Xarxa-capacitor.apk)** on your phone.
  2. Open the file when it has downloaded, and allow installing from your browser if Android asks, because the app is not on Google Play.
  3. To update, install the new file over the old app. The app tells you when a new version is out. What changed in each version: [Releases](https://github.com/JieGH/vibe_VLCmetroMap/releases).

## Good to know

Xarxa is an independent project. FGV, EMT València, MetroBus, Renfe and Aena do not run, endorse or support it. Train positions are estimated from the operators' live predictions, and live data can be late, wrong or missing, so check the operator when it matters. When live times fail, the boards show the timetable instead and say so. If Xarxa's server cannot be reached, the Android app reads the airport timetable and the notices of Metrovalencia, MetroBus, Renfe and the airport from those operators itself, and keeps showing the last notices it had for up to an hour. It reads EMT's notices too, but only when you open the EMT tab of the service status, because that downloads about 2 MB. The live flight board (gates and delays) and the website need the server. Bus times are fetched only when you tap a stop. The app sends usage and error reports from the start, and you can turn them off at any time in the menu under Privacy. The log keeps the approximate place (city and country), never your IP address or exact position. See the [privacy policy](https://xarxa.net/privacy). Something wrong or missing? [Open an issue](https://github.com/JieGH/vibe_VLCmetroMap/issues), or write to the author from the app menu.

## For developers

How it works, running and releasing: [DEVELOPERS.md](DEVELOPERS.md) and [docs/development.md](docs/development.md). The glossary is in [CONTEXT.md](CONTEXT.md) and the design decisions are in [docs/adr/](docs/adr/).

## Credits and license

Made in Valencia by Jie Lei. Code: source-available, all rights reserved, see [LICENSE](LICENSE); reuse, redistribution or modification needs written permission. Thanks to FGV for the live data. Map data © OpenStreetMap contributors (ODbL), offline map by Protomaps, rendering by MapLibre GL (BSD 3-Clause), Overpass typeface by The Overpass Project Authors (SIL Open Font License 1.1). Metrovalencia is a brand of FGV, and airline logos belong to their airlines. Full notices: **About, Sources and licences** in the app menu.
