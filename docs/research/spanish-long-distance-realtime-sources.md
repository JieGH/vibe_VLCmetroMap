# Spanish long-distance real-time sources (Renfe AVE/Avlo/Alvia/Euromed/Intercity, Iryo, Ouigo)

**Date:** 2026-12-22
**System:** Metrovalencia Transit Map (`vib_metroValencia`)
**Scope:** Which real-time sources exist for delay, cancellation, platform and position of Spanish long-distance trains, how open-source projects get them, and what is safe to use for the departure boards at València Estació del Nord (`65000`) and València Joaquín Sorolla (`03216`). Board only, no map markers. Context: [ADR-0024](../adr/0024-all-trains-boards-at-valencia-nord-and-sorolla.md), [ADR-0020](../adr/0020-renfe-trains-from-gtfs-rt.md).

Method: repository files were read through `gh api` and never run. Keyless public endpoints were requested once each on 2026-12-22 with a browser User-Agent. No Adif endpoint was called, and no secret key value is copied here. Where a page could not be read, the text says so.

---

## 1. Summary

1. **Renfe GTFS-RT LD is the only official, keyless source.** It carries delay and cancellation for Renfe LD/AVE trains, and position. It has no platform, no Iryo and no Ouigo.
2. **Iryo and Ouigo real time exists only at Adif.** No NAP, Renfe or Adif open dataset carries it. Adif reaches the public through two undocumented routes: a signed app API (`circulacion.api.adif.es`) and the web board `info.adif.es`.
3. **`info.adif.es` needs no signing.** It is a SignalR (WebSocket) hub that any browser can join with a station code. Two open-source projects use it directly and `radardetrenes.com` builds its station boards from it. It is undocumented, Adif's site blocks curl-style clients with HTTP 403, and Adif's legal notice (not readable by us, see Unknowns) is reported to reserve all rights.
4. **The signed app API is a reverse-engineered, key-extraction route.** Its keys come from the Adif Android app. It is the riskiest option and is not recommended.
5. **`radardetrenes.com` offers a free keyless JSON board per station** (`/api/v1/stations/{code}/board-renfe`). It is a one-person hobby service with an attribution condition and a block policy. At Nord and Sorolla it returned Renfe rows only, no Iryo/Ouigo (section 5).

## 2. Summary table

| Project / source | Data source | Auth | Coverage | Licence | Activity (checked 2026-12-22) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Renfe GTFS-RT LD (`gtfsrt.renfe.com/trip_updates_LD.json`, `vehicle_positions_LD.json`) | Renfe open data | none | Renfe AVE, Avlo, Avant, Alvia, Euromed, Intercity, MD/Regional while running | CC BY 4.0 (CKAN) | Feed live, `timestamp` current; dataset modified 2026-12-21 |
| [iscle/Adif_Unofficial](https://github.com/iscle/Adif_Unofficial) | Adif app API `circulacion.api.adif.es`, `estaciones.api.adif.es` | HMAC-signed, keys from the Adif app | All operators incl. Iryo/Ouigo (per other projects' claims); delay, platforms, state | none stated | 0 stars; last push 2024-01-30; 4 open issues |
| [EncryptEx/widgetrenfe](https://github.com/EncryptEx/widgetrenfe) | Same Adif app API | Same signing; user supplies own keys, none committed | Traffic types ALL/CERCANIAS/AVLDMD/TRAVELERS/GOODS; departures, arrivals | GPL-3.0 | 1 star; created and last pushed 2026-08-21 |
| [mariomnts/pantallas-estaciones](https://github.com/mariomnts/pantallas-estaciones) | `info.adif.es` SignalR hub | none | Whatever Adif's station panel shows | GPL-3.0; README: commercial use needs the author's permission | 75 stars; pushed 2026-12-15 |
| [rubenbupe/adif-panel-configurator](https://github.com/rubenbupe/adif-panel-configurator) | `info.adif.es` WebSocket | none | Same | none | 12 stars; pushed 2025-07-17 |
| radardetrenes.com (closed source; [docs](https://radardetrenes.com/docs), [OpenAPI](https://radardetrenes.com/openapi.json)) | Renfe GTFS-RT plus `info.adif.es` boards (stated) | none for its public API | Renfe positions; boards per station | Own aggregates CC BY 4.0; sources keep own terms | Site live; docs reviewed 2026-12-14; no repo found |
| [gariasf/viapeninsula](https://github.com/gariasf/viapeninsula) | Research notes only (Renfe, FGV, NAP) | n/a | Says Adif is the only Iryo/Ouigo delay source | AGPL-3.0 | 2 stars; pushed 2026-10-24 |
| [StructuralWizard/TrainRadar](https://github.com/StructuralWizard/TrainRadar) | Renfe GTFS-RT, NAP Ouigo timetable | NAP key for Ouigo | Renfe live; Ouigo timetable only | Apache-2.0 | 0 stars; pushed 2026-12-20 |
| [luisgonzaleznf/renfe-cli](https://github.com/luisgonzaleznf/renfe-cli) | Renfe GTFS-RT | none | Renfe | MIT | 123 stars; pushed 2026-12-04 |
| NAP (nap.transportes.gob.es) | Ouigo static GTFS (file 1766) | free API key | Timetable only | MITRAMS licence ("Powered by MITRAMS") | No live feed found |

## 3. Per-source notes

### 3.1 Renfe GTFS-RT LD (official)

- URLs: `https://gtfsrt.renfe.com/trip_updates_LD.json` and `vehicle_positions_LD.json` (also `.pb`). The CKAN record `posicion-vehiculos-av-ld-md` lists both files, says "se actualiza cada 15 segundos" and carries licence `CC-BY-4.0` ([data.renfe.com API](https://data.renfe.com/api/3/action/package_search?q=tiempo+real)).
- Fetched 2026-12-22 (HTTP 200, 79 KB, no auth): 233 entities. 203 are `SCHEDULED` updates with a delay in seconds and one `stopTimeUpdate`. 30 are `CANCELED`, with only a `tripId` and no stop times (`TUCANCEL_<tripId>`). So cancellation is available, as ADR-0024 decision 11 assumes.
- Five entities named our stops: `65000` (delay 900 s and 600 s) and `03216` (delay 2520 s, three trips). Their times were already in the past, so these were trains that had arrived or were about to. This matches the ADR note that the feed gives the next-stop delay only while a train runs.
- No platform field exists in the trip update.
- Other projects read the same files without a key: [luisgonzaleznf/renfe-cli `src/renfe/config.py`](https://github.com/luisgonzaleznf/renfe-cli/blob/main/src/renfe/config.py), [jan-rodson/open-tren `src/config.py`](https://github.com/jan-rodson/open-tren/blob/main/src/config.py), [StructuralWizard/TrainRadar `docs/data-sources.md`](https://github.com/StructuralWizard/TrainRadar/blob/main/docs/data-sources.md) (lines 77-90: credit "Datos: © Renfe Operadora, CC BY 4.0").
- gariasf notes the LD feed's `stop_id` is Adif's 5-digit code and that it joins the static GTFS by trip id ([`docs/research/spain-feeds.md`](https://github.com/gariasf/viapeninsula/blob/main/docs/research/spain-feeds.md) lines 12, 22, 74, 81).

### 3.2 Adif app API (signed): iscle/Adif_Unofficial and widgetrenfe

- Hosts and paths ([`CirculationService.kt`](https://github.com/iscle/Adif_Unofficial/blob/main/app/src/main/java/me/iscle/adifunofficial/elcano/circulation/network/CirculationService.kt) lines 19-39, [`NetworkModule.kt`](https://github.com/iscle/Adif_Unofficial/blob/main/app/src/main/java/me/iscle/adifunofficial/elcano/NetworkModule.kt) lines 55 and 68): `https://circulacion.api.adif.es/portroyalmanager/secure/circulationpaths/{departures,arrivals,betweenstations}/traffictype/`, `.../circulationpathdetails/{onepaths,severalpaths}/`, `.../compositions/path/`, and `https://estaciones.api.adif.es/portroyalmanager/secure/...`. All are POST with a JSON body (`stationCode`, `trafficType`, page number).
- Signing ([`ElcanoAuthInterceptor.kt`](https://github.com/iscle/Adif_Unofficial/blob/main/app/src/main/java/me/iscle/adifunofficial/elcano/ElcanoAuthInterceptor.kt) lines 14-133): an AWS Signature V4 style scheme. Constants hard-coded in the app: an access key id, a secret key, the client name `AndroidElcanoApp`, plus a per-API `User-key` header (`CirculationService.kt` line 15, `StationService.kt` line 16). The signer builds a canonical request (method, path, query, five lowercase headers `content-type`, `x-elcano-host`, `x-elcano-client`, `x-elcano-date`, `x-elcano-userid`, and SHA-256 of the whitespace-stripped body). It derives a key by chained HMAC-SHA256 over the date, the client name and the string `elcano_request`, signs a string-to-sign, and sends `Authorization: HMAC-SHA256 Credential=...,SignedHeaders=...,Signature=...`. The user id is the device's Android ID.
- Key origin: constants taken from the official Adif Android app, which is why gariasf and TrainRadar call the route unofficial. widgetrenfe's [`adif_auth.py`](https://github.com/EncryptEx/widgetrenfe/blob/main/adif_auth.py) header describes the same scheme ("El Cano Móvil", non-alphabetical header order) but commits no keys; its README tells the user to add "ADIF API credentials that you are authorized to use" and warns "API schemas and authentication requirements are not public contracts and may change at any time".
- Response fields ([`PassthroughStepDTO.kt`](https://github.com/iscle/Adif_Unofficial/blob/main/app/src/main/java/me/iscle/adifunofficial/elcano/circulation/model/PassthroughStepDTO.kt)): `forecastedOrAuditedDelay`, `plannedTime`, `timeType`, `circulationState`, platforms (`plannedPlatform`, `ctcPlatform`, `sitraPlatform`, `operatorPlatform`, `resultantPlatform`), `observation`. `CommercialPathInfoDTO.kt` adds `opeProComPro.operator/product/commercialProduct`, so Iryo and Ouigo can be told apart. `CirculationState` includes `SUPPRESSED`.
- Coverage claim: gariasf says the API is "the only source with Iryo/Ouigo delays" ([`live-data-sources.md`](https://github.com/gariasf/viapeninsula/blob/main/docs/research/live-data-sources.md) line 213). This is second-hand; we did not call it.
- Stability signs: iscle's repo has no README and no licence file, last commit 2024-01-30, and 4 open issues, none about auth. No key-rotation report was found in these repos. The key name `and20210615` suggests a 2021 key that was still accepted in 2024, but this is an inference. The API answers 403 or 401 to unsigned calls (ADR-0024 context; widgetrenfe `adif_client.py` line 93 maps 401 to a permission error).

### 3.3 Adif public web board: `info.adif.es`

- A station QR code opens `https://info.adif.es/?s=<code>`. The page is an Angular wrapper around an iframe, and the iframe loads the data over a WebSocket ([rubenbupe blog post](https://github.com/rubenbupe/portfolio/blob/main/src/content/blog/from-adifs-qr-to-building-my-own-tool-to-customize-station-boards.md), 2025-07-15). `radardetrenes.com` lists `wss://info.adif.es` in its Content-Security-Policy `connect-src` header.
- Protocol, from [`mariomnts/pantallas-estaciones src/utils/stationHub.js`](https://github.com/mariomnts/pantallas-estaciones/blob/main/src/utils/stationHub.js): a `@microsoft/signalr` client connects to `https://info.adif.es/InfoStation` with WebSockets and `skipNegotiation: true`, calls `JoinInfo("PRO-ECM-<stationCode>")` then `GetLastMessage(...)`, and receives `ReceiveMessage` with a JSON string whose `station_settings.code` names the station (lines 54-93). No token, key or signature appears in the client. The code refreshes about every 15 s (line 112).
- The README of pantallas-estaciones says "ADIF está bloqueando que su sitio se pueda cargar a través de iframes diferentes a su dominio" and "Marca, logotipos y datos mostrados en el panel son propiedad de ADIF".
- Bot protection: `curl` with a browser User-Agent to `https://info.adif.es/` returned HTTP 403 "Access Denied" (Akamai reference) on 2026-12-22, and `https://www.adif.es/aviso-legal` also returned 403. Other projects report the same ([Tren-ES `docs/ScrapingADIF.md`](https://github.com/xXaceitunaXx/Tren-ES/blob/main/docs/ScrapingADIF.md): plain requests and headless Playwright were both refused). Whether a bare WebSocket client from a server is accepted was not tested.
- The hub's payload field names were not read from source. `radardetrenes.com`'s board output (section 5) uses Adif field names (`trafficType: AVLDMD`, `timeType`, `circulationState`), which suggests the same model as the app API.

### 3.4 Other open-source projects found

- **Arribo** ([Some1sm/Arribo](https://github.com/Some1sm/Arribo), pushed 2026-12-22, licence NOASSERTION): its `docs/research/catalonia-2026/02-rodalies-trains.md` mentions the `portroyalmanager` path; not read further.
- **cp-gtfs-enhanced** ([joaodcp](https://github.com/joaodcp/cp-gtfs-enhanced), 5 stars, pushed 2026-12-15, no licence): `services/adif.py` uses the signed API to add platforms to Portugal's CP GTFS. It shows the signing code is reused in other projects.
- **Radar ES** ([FlorinTodor/radar-es](https://github.com/FlorinTodor/radar-es), 17 stars): its `docs/solicitudes/3-adif.md` is a draft formal request to Adif under Ley 37/2007 for open circulation data. It states that Adif's network-status page "rechaza las consultas automatizadas (respuesta HTTP 403)". It is a draft with placeholders, so nobody has shown that Adif answered.
- **TrainRadar** decided not to use Adif at all ([`docs/data-sources.md`](https://github.com/StructuralWizard/TrainRadar/blob/main/docs/data-sources.md) lines 196-211): "Showing Adif's data would need either a published feed or written authorisation".
- **railboard** ([andreums](https://github.com/andreums/railboard)) is a simulator with synthetic data, not a source.

## 4. Official and documented sources for Iryo and Ouigo

| Source | Finding | Evidence |
| :--- | :--- | :--- |
| NAP Ouigo | Static GTFS only (dataset 1515, file 1766, MERITS export), behind a free `ApiKey`; mirrored as Mobility Database `mdb-2785`. No live feed. | [TrainRadar data-sources.md](https://github.com/StructuralWizard/TrainRadar/blob/main/docs/data-sources.md) lines 134-150; [viapeninsula spain-feeds.md](https://github.com/gariasf/viapeninsula/blob/main/docs/research/spain-feeds.md) lines 96-106 |
| NAP Iryo | No dataset found. A datos.gob.es request (2023) for all operators is still "Asignado", and a 2024 comment says all are on the NAP "excepto los de Iryo". | spain-feeds.md line 112 (second-hand; we could not read the NAP list without a key, and our fetch of `ConjuntoDato/List` showed no Iryo or Ouigo text) |
| Renfe `data.renfe.com` | Five real-time or schedule packages: `posicion-vehiculos-av-ld-md`, `ubicacion-vehiculos`, `incidencias-avisos`, `horarios-viaje-alta-velocidad-larga-media-distancia`, `horarios-viaje-cercanias`, all `CC-BY-4.0`. Renfe operators only. | Our CKAN query, 2026-12-22 |
| Adif open data | Only static infrastructure (rail network WFS/INSPIRE). No circulation or board data. | TrainRadar data-sources.md lines 154-176, 203-204; spain-feeds.md line 172 |

Conclusion: no documented, sanctioned feed carries Iryo or Ouigo real time. ADR-0024 decision 7 (Ouigo and Iryo left out, with a footnote) matches the evidence.

## 5. radardetrenes.com

- It describes itself as "independiente y no oficial" and lists its sources as Renfe open data (GTFS-RT, GTFS, alerts) and "ADIF: tableros operativos de salidas y llegadas consumidos desde info.adif.es" ([/sobre](https://radardetrenes.com/sobre) text, reviewed 2026-11-02; `llms-full.txt` line 172). The code is not published.
- Public API: base `https://radardetrenes.com/api/v1`, no key, CORS `*`, 100 requests per second per IP, `board-renfe` capped at 40 per minute, 15 s cache (`Cache-Control: max-age=15`). Terms: free, attribution to Renfe and Adif and citing RadarDeTrenes as intermediary, "no redistribuyas el API como si fuera tuyo". Abusive clients (continuous polling without cache, bulk harvesting, ignoring 429) "pueden quedar bloqueados" ([docs](https://radardetrenes.com/docs), `docs.md` lines 205-206, 313-322). A descriptive User-Agent with contact is requested.
- It is "un proyecto personal e independiente" funded by ads, with a stated reuse basis of Ley 37/2007. It says its own aggregates are CC BY 4.0, while the original sources keep their own terms.
- Board output, requested once per station on 2026-12-22 (`source: renfe_official`, `mode: estimated`):
  - Nord `65000`: 40 departures: 20 Cercanías, 13 Regional, 5 AVE Euromed, 2 Intercity. Operator `RF` on every row.
  - Sorolla `03216`: 20 departures: 13 AVE, 5 Avant, 2 AVLO. Operator `RF` on every row. No Iryo or Ouigo row, although both operators serve Valencia, so either the feed omits them at this station or only Renfe rows survive its filter. Not resolved.
  - Row fields: `trainCode`, `plannedTime`, `delayMinutes`, `timeType` (SCHEDULED/ESTIMATED), `circulationState` (empty on all sampled rows), `product`, `destinationName`, `line` for Cercanías. No platform field was present on the AVLDMD rows sampled.
  - Its `llms-full.txt` line 200 says boards "pueden identificar servicios de Renfe, Iryo y Ouigo cuando ADIF publica el operador". Its cancellation tool covers "larga y media distancia de Renfe, no Cercanías, Iryo ni Ouigo" (`docs.md` line 258).

## 6. Terms and legal risk

| Source | What the primary text says | Risk |
| :--- | :--- | :--- |
| Renfe open data | CC BY 4.0 on every package in the CKAN record. Credit "Datos: © Renfe Operadora, CC BY 4.0" and link the licence. | Low. Already used (ADR-0020). |
| NAP data | [Licence](https://nap.transportes.gob.es/licencia-datos) (read 2026-12-22): commercial and non-commercial reuse allowed. Cite MITRAMS and show "Powered by MITRAMS" with a link. Keep data current, keep the update date, do not imply endorsement. MITRAMS may block an abusive identifier. Where a source licence conflicts, the stricter one applies. | Low for Ouigo timetable. |
| `radardetrenes.com` API | Free, attribution, rate limits, block on abuse. A third party can change or end it ("No hay ninguna retirada prevista", no SLA). Its own data rights toward Adif are unverified. | Medium. Dependence on one hobby operator and inherited Adif risk. |
| `info.adif.es` | No published terms for the board found. Adif's site returns 403 to non-browser clients. [Adif aviso legal](https://www.adif.es/aviso-legal): we could not load it (HTTP 403). TrainRadar's summary, not verified by us, says it "reserves all rights to the site's content, databases and texts and prohibits reproduction or distribution without Adif's authorisation". pantallas-estaciones says the data is Adif's property and commercial use needs the author's permission. | High until Adif's text is read and a permission or published feed exists. |
| Adif app API (signed) | Uses keys extracted from Adif's app, outside any published terms. The same Adif legal notice applies. Keys can be revoked or rotated at any time. | Highest. |
| Ley 37/2007 | Reuse of public-sector information is allowed where the body makes information available, subject to conditions. [BOE-A-2007-19814](https://www.boe.es/buscar/act.php?id=BOE-A-2007-19814). It lets people request reuse (radardetrenes cites it; Radar ES drafted a request to Adif), but it does not by itself authorise scraping a site that blocks automation. Not legal advice. | Fact only. Whether the law covers Adif's boards was not established. |

## 7. Recommendation for ADR-0024

Options ranked from lowest to highest risk:

- **A. Renfe GTFS-RT LD only (recommended for version 1).** Keep ADR-0024 as written: static GTFS for the rows, `trip_updates_LD` for delay and cancellation, footnote "Iryo and Ouigo trains are not shown." Verified today: the feed is keyless, carries 30 cancellations and per-trip delays, and names both stations. Limits to state in the ADR: no platform and no delay for trains that have not started. Licence CC BY 4.0, so add the Renfe credit line.
- **B. A, plus Ouigo timetable rows from the NAP (low risk, small value).** Needs a free NAP key held outside the client, a "Powered by MITRAMS" credit and the update date. Timetable only, with no delay. This is the "later issue" already in decision 7.
- **C. A, plus `radardetrenes.com` board as an optional layer (medium).** It could add platform-like fields only if they appear, and possibly Adif's delay for Iryo and Ouigo, but our sample showed no Iryo or Ouigo rows at either station and no platform. It would need a written OK from the operator, a contact User-Agent, and a fallback to A when it fails. Low gain for the risk.
- **D. Direct `info.adif.es` SignalR client (high).** The only open-looking path to Iryo, Ouigo and platforms, and no keys are needed. Do not build it before (1) reading Adif's legal notice in a browser, (2) asking Adif for permission, using the Ley 37/2007 route that Radar ES drafted, and (3) testing whether a server-side client is accepted at all.
- **E. Signed Adif app API (not recommended).** Relies on extracted app keys; ADR-0024 already excludes it.

## 8. Unknowns

- Text of Adif's aviso legal and any terms for `info.adif.es`: both URLs returned 403 to our client. Open them in a browser before any decision on D.
- Whether Adif answered anyone's reuse request. The only draft found (Radar ES) has placeholders.
- Whether the `info.adif.es` hub's payload carries platform and Iryo/Ouigo rows for `65000` and `03216`. The field list was not read from source and the hub was not called.
- Why `radardetrenes.com` shows no Iryo or Ouigo at Sorolla (filter or feed gap), and whether its Nord board is Adif-derived or Renfe-derived (`source: renfe_official`).
- Whether the signed Adif API still accepts the app keys in December 2026. No project here reports a rotation, and none was tested.
- NAP's own catalogue of Iryo and Ouigo files and dates (needs a key); the Iryo claim is second-hand.
- How often `trip_updates_LD` includes a not-yet-departed Nord or Sorolla trip: only 5 of 233 entities named these stops in one snapshot, so a multi-hour recording would settle it.
