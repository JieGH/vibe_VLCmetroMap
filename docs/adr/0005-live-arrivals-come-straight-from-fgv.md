# 5. Live Arrivals come straight from FGV

Date: 2026-10-20

## Status

Accepted. Replaces `metroapi.alexbadi.es` as the source of every live Arrival.

Partly superseded by [ADR-0006](0006-self-host-on-the-lan-with-a-prevision-only-proxy.md): its 1 s dispatch spacing is replaced by a bounded-concurrency queue, its client timeout and retry for the web build by the server's hedge and deadline, and its same-origin proxy for self-hosting by the local server's prevision route. The rest stands.

[ADR-0038](0038-timetable-countdown-when-the-feed-is-down.md) supersedes the part about the retries of the open Station: its board tries once and paces its own retries.

## Context

Live Arrivals came from `metroapi.alexbadi.es`, a third-party wrapper. A sweep of all 143 Stations on 2026-10-20, run against it and against FGV at the same instant, showed:

- **It adds nothing.** It relays FGV's own feed. Where both answered, they returned the same Vehicles, and arrival times agreed within about 1 s (median 0.7 s). Its `trainTimestamp` is just response time + seconds.
- **It refuses often.** It answered 69 Stations and returned HTTP 429 for 72, starting at about the 35th request. Each refusal is a Station whose Vehicles the map never hears about.
- **It costs plumbing.** It required a `User-Agent` containing `contact=`, a header browsers forbid. That needed a Vite proxy, a Netlify Function, and a native-only header to work around.

FGV's own feed was found by reading the open-source Valencia Transit Reloaded app, which says it uses "the same APIs as the official apps". It is `GET https://www.fgv.es/fgv/app/es/api/v1/V/horarios-prevision-3/{stationId}`.
- **Access:** no key, and any User-Agent works.
- **Station ids:** the same space as `paradas_api.json`, so no id migration was needed.
- **Response:** trains grouped under each Line (`previsiones[].trains[]`), each with `seconds`, `destino` and `vehicle`. There is no timestamp, and the `latitude`/`longitude`/`meters` fields are always null.
- **The website's endpoint does not work.** `/ap18/api/...`, the one metrovalencia.es uses, accepts the connection but never answers outside callers. It is not an option.

## Decision

**Fetch every live Arrival directly from FGV's app endpoint.**

- **Native app:** calls FGV directly. CapacitorHttp runs fetch over native networking, which has no CORS.
- **Web build:** calls the same-origin `/api/metro/horarios-prevision-3/{id}`. The Vite dev proxy and `netlify/functions/metro-proxy.js` forward it to FGV, because FGV's `Access-Control-Allow-Origin` admits only FGV's own sites. The proxy now exists for CORS, not for a header.
- **Parsing:** the store flattens the Line groups and anchors the Target Arrival Timestamp on the response time: `fetchedAt + seconds`, minus the Propagation Lag. The lag values stand, because the old `trainTimestamp` was the same quantity.
- **Timeout and retry:** each attempt is abandoned after 4 s and tried exactly once more. About 6% of FGV requests never answer, while the median answer takes about 0.4 s and p90 about 0.9 s. A 5xx is tried once more after 2 s (since 2026-12-30: our proxy answers 5xx when FGV is slow, and three Stations that got a 502 had trains again 3 s later). A network that fails at once gets the same 2 s pause (since 2026-12-31, #534). An open Station sheet looks every 15 s whether one of the Stations around its Station is due: heard from in the last 60 s costs no request, so only a due or a failed one asks; after three failed rounds such a Station is asked once a minute. The open Station and the metro cards at a pin have their own tries (ADR-0038). Before, one failed request left a card empty for 61 s. Any other HTTP error status is an answer and is not retried.

## Consequences

**FGV returns at most 8 trains per Station, shared across every Line and both directions.** A five-Line interchange like Àngel Guimerà therefore hears only one or two trains per Line. The old Major Stations had been chosen to touch every Line, and so saw only 37% of Vehicles due within 20 min (Line 1: 17%). Station choice is now a coverage problem: `npm run sweep` measures it, and `live_stations.json` holds the result. Across three sweeps (2026-10-20, 18:10, 18:20 and 18:30 UTC; 277 sightings due within 20 min):

| Set | Stations | Vehicles seen | Metro | Tram | Weakest Line |
|---|---|---|---|---|---|
| Old Major Stations | 9 | 36% | 41% | 30% | L1 14% |
| New Major Stations | 20 | 86% | 87% | 84% | L10 64% |
| Old Strategic Hubs | 3 | 22% | 34% | 5% | L4, L10 0% |
| New Strategic Hubs | 4 | 29% | 21% | 39% | L1, L3 14% |

On a fourth sweep held out of the choice (18:42 UTC), the new Major Stations saw 82% against the old set's 37%, and the new Hubs 29% against 22%.

**The Strategic Hubs are picked for Lines, not Vehicles.** They are the whole map until the first Network Sync lands, and three Stations picked for Vehicles alone left Lines 5, 8 and 10 with no live Vehicle at all, drawn only with Simulated Trains. No three Stations reach all ten Lines in every sweep; four do.

**The Major Stations start from the Hubs**, so the first Network Sync, which runs straight after boot, skips them. Seeding costs coverage at eighteen (82%, with L1 and L2 down about 15 points), so the list is twenty, which recovers both. A sync costs 16 new requests — about 20 s at the 1 s dispatch spacing, well inside the 120 s interval. All three sweeps fell within one evening hour; re-sweep at other times of day (`npm run sweep`, then `npm run sweep -- report --write data/sweeps/*.json`) before trusting the list off-peak.

**The endpoint is undocumented.** FGV can move or close it without notice. `npm run sweep` doubles as a health check: a sweep with few usable Stations is the first sign. If it moves, the URL lives in three places: `arrivalStore.js`, the Vite proxy and the Netlify Function, plus the sweep script.

**FGV does not answer Netlify.** Observed on 2026-10-20, after the change shipped: the Netlify Function's request to FGV never completes (`fetch failed` after ~11 s), while the same URL answers in 0.4 s from Spain. Local builds and the native app, both on residential connections, were unaffected, which is why testing missed it. The two sources therefore coexist: the native app and `npm run dev` use FGV, and the Netlify Function serves the public website from the relay ADR-0005 otherwise retired, reshaping its rows to FGV's. Its `METRO_SOURCE` environment variable (`relay` by default, `auto` to try FGV first for 1.5 s and fall back, `fgv` for FGV alone) lets a host that FGV does answer switch over without a code change. See `docs/fgv-api.md`.

**No rate limit has been seen.** A full 143-Station sweep at three concurrent requests drew no 429. The store keeps its 429 backoff and 1 s dispatch spacing anyway; they cost nothing and the limit could appear.

**The relay is still a fallback for the web build only.** Thanks to the maintainer of `metroapi.alexbadi.es`, whose wrapper carried the live Arrivals until this change.
