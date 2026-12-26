<h1 align="center"><img src="public/favicon.svg" width="72" height="72" align="absmiddle" alt=""> Xarxa</h1>

<p align="center">
  <a href="https://xarxa.net"><img src="https://img.shields.io/badge/Open%20the%20map-xarxa.net-2563EB?style=for-the-badge&logo=googlemaps&logoColor=white" alt="Open the live map at xarxa.net"></a>
  &nbsp;
  <a href="https://github.com/JieGH/vibe_VLCmetroMap/releases/latest/download/Xarxa-capacitor.apk"><img src="https://img.shields.io/badge/Android-Download%20the%20app-119EFF?style=for-the-badge&logo=android&logoColor=white" alt="Download the Android app"></a>
  <br>
  <a href="https://github.com/JieGH/vibe_VLCmetroMap/releases"><img src="https://img.shields.io/github/v/release/JieGH/vibe_VLCmetroMap?sort=semver&label=release" alt="Latest release"></a>
  <a href="https://github.com/JieGH/vibe_VLCmetroMap/commits/main"><img src="https://img.shields.io/github/check-runs/JieGH/vibe_VLCmetroMap/main?nameFilter=Workers%20Builds%3A%20vibe-vlcmetromap&label=Cloudflare%20build" alt="Cloudflare build status of the website"></a>
</p>

<p align="center">Xarxa shows where every Valencia metro train is right now and when the next one reaches you, with city buses, Renfe trains and airport flights beside it. It works on a phone, a phone turned sideways and a wide window, in English, Español and Valencià.</p>

<table>
  <tr>
    <td width="33%"><img src="docs/screenshots/1-live-map.webp" alt="Xarxa on a phone: the map around Colón with live metro trains drawn on their lines and the next departures listed below"></td>
    <td width="33%"><img src="docs/screenshots/2-station.webp" alt="Xarxa on a phone: the Xàtiva metro station with the next trains of lines 3, 5 and 9 counting down in minutes"></td>
    <td width="33%"><img src="docs/screenshots/3-metro-and-bus.webp" alt="Xarxa on a phone: metro trains and EMT buses near Colón side by side in two columns"></td>
  </tr>
  <tr>
    <td width="33%"><img src="docs/screenshots/4-journey.webp" alt="Xarxa on a phone: a journey from Colón to the airport with its route drawn on the map and the steps listed below"></td>
    <td width="33%"><img src="docs/screenshots/5-nord.webp" alt="Xarxa on a phone: the departure board of València-Estació del Nord with Renfe Cercanías trains, platforms and times"></td>
    <td width="33%"><img src="docs/screenshots/6-flights.webp" alt="Xarxa on a phone: the Valencia Airport departures board with airline logos, gates, status and times"></td>
  </tr>
</table>

<p align="center"><a href="docs/features.md">Everything it can do</a></p>

## Get Xarxa

- **Web:** open [xarxa.net](https://xarxa.net) in any phone or computer browser. Nothing to install, and always the newest version.
- **iPhone:** there is no app yet. Open [xarxa.net](https://xarxa.net) in Safari, tap Share, then **Add to Home Screen**.
- **Android** (Android 7 or newer):
  1. Open the **[download link](https://github.com/JieGH/vibe_VLCmetroMap/releases/latest/download/Xarxa-capacitor.apk)** on your phone.
  2. Open the file when it has downloaded, and allow installing from your browser if Android asks, because the app is not on Google Play.
  3. To update, install the new file over the old app. The app tells you when a new version is out. What changed in each version: [Releases](https://github.com/JieGH/vibe_VLCmetroMap/releases).

## Good to know

Xarxa is an independent project. FGV, EMT València, MetroBus, Renfe and Aena do not run, endorse or support it. Train positions are estimated from the operators' live predictions, and live data can be late, wrong or missing, so check the operator when it matters. Bus times are fetched only when you tap a stop. The app sends usage and error reports unless you switch them off; see the [privacy policy](docs/capacitor/privacy-policy.md). Something wrong or missing? [Open an issue](https://github.com/JieGH/vibe_VLCmetroMap/issues), or write to the author from the app menu.

## For developers

How it works, running and releasing: [DEVELOPERS.md](DEVELOPERS.md) and [docs/development.md](docs/development.md). The glossary is in [CONTEXT.md](CONTEXT.md) and the design decisions are in [docs/adr/](docs/adr/).

## Credits and license

Made in Valencia by Jie Lei. Code: source-available, all rights reserved, see [LICENSE](LICENSE); reuse, redistribution or modification needs written permission. Thanks to FGV for the live data. Map data © OpenStreetMap contributors (ODbL), offline map by Protomaps, rendering by MapLibre GL (BSD 3-Clause), Overpass typeface by The Overpass Project Authors (SIL Open Font License 1.1). Metrovalencia is a brand of FGV, and airline logos belong to their airlines. Full notices: **About & Legal / Licenses** in the app menu.
