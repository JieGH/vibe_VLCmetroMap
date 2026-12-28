# Valencia Airport flight board: data sources

**Date:** 2026-12-23
**Scope:** departures, arrivals, delay, cancellation and aircraft position for Valencia Airport (VLC), next to the metro station Aeroport (id 121).
**Status:** research for the prototype on branch `prototype/airport-flights`. The board is built, see [ADR-0027](../adr/0027-flight-board-for-valencia-airport.md); aircraft are on hold (decision 20).

Method: every endpoint below was requested on 2026-12-23 between 11:50 and 11:55 local time, a few times each. Status meanings come from other projects' source, not from Aena.

## Summary

1. **Aena's own website feed has everything the board needs**, without a key: flight number, scheduled and estimated time, status, gate, check-in desks, arrival hall, baggage belt, aircraft type and codeshares.
2. **It has no registration, callsign or position**, so tracking a plane needs a second source (adsb.fi) and a matching step.
3. **Permission is the open problem, not the technology.** Aena's legal notice forbids reuse without written authorisation, and adsb.fi is for personal, non-commercial use only. The owner decided to build and publish without waiting for either (ADR-0027, decision 19).

## 1. Flights: Aena Infovuelos

`GET https://www.aena.es/sites/Satellite?pagename=AENA_ConsultarVuelos&airport=VLC&flightType=S&dosDias=si`

- `flightType=S` is departures, `L` is arrivals. A browser User-Agent was sent; Aena also answers without one (see "Freshness, measured").
- No usable CORS header (`access-control-allow-origin: (null)`), so the website needs a proxy, as for Renfe and FGV.
- `dosDias=si`: 291 departures and 300 arrivals, about 320 KB each. Without it: 14 days and about 2.3 MB each.
- Finished flights leave the feed soon: at 11:50 the oldest departure was the 10:45, which was running late.

| Need | Field |
|---|---|
| Flight number | `iataCompania` + `numVuelo` (can end in a letter: `FR7471A`) |
| Scheduled / estimated | `fecha` + `horaProgramada` / `fechaEstimada` + `horaEstimada`, Madrid time |
| Delay | estimated minus scheduled; there is no delay field |
| Status, cancellation | `estado` |
| Other airport | `iataOtro`, `ciudadIataOtro` |
| Departure | `puertaPrimera` (gate), `mostradorDesde`/`Hasta` (desks) |
| Arrival | `salaPrimera` (hall), `cintaPrimera` (belt) |
| Aircraft type | `tipoAeronave` |

### Status codes

Read from [torre](https://github.com/PlatanosVerdes/torre) and [PantallaVuelosESP](https://github.com/Fernius07/PantallaVuelosESP). "Seen" means the code was in a real answer on 2026-12-23.

| Code | Meaning | Seen |
|---|---|---|
| `SCH`, empty | scheduled | VLC |
| `INI`, `HOR` | on time (the two projects disagree on `INI`: on time or scheduled) | VLC, BCN |
| `RET` | delayed | VLC |
| `EMB`, `ULL`, `CER` | boarding, last call, gate closed | VLC |
| `FLY`, `FNL`, `LND`, `IBK` | in the air, approaching, landed, bags on belt | VLC |
| `BOR` | departed, or arrival finished | VLC |
| `CAN` | cancelled | BCN only |
| `RDY`, `LSC` | ready; not confirmed, probably last call | MAD |
| `NPT`, `NPR`, `DES` | new gate, new gate and delayed, diverted | no |

### Traps

- **A cancelled flight still has an estimated time.** Barcelona's LL2627 to New York (`CAN`) was scheduled 22/12 18:45 and "estimated" 23/12 14:00. A board that only subtracts would show a 19-hour delay.
- **Status hides delay.** FR994 to Rome was `CER` (gate closed) and 115 minutes late.
- **Codeshares are separate rows.** One Madrid departure appeared seven times. Group by scheduled time, estimated time, airport and aircraft type. Do not group by belt, because codeshares of one flight can carry different values. The first row looked like the operating airline in every group checked.
- **Missing values** are an empty string, the text `null`, or no field at all.
- **Some airlines have no code in `iataCompania`** (Air Serbia, JAL); `codigosCompania` has it.

### Permission

The [legal notice](https://www.aena.es/es/aviso-legal.html), section 8, lists databases among the protected content and says any reproduction or other exploitation is "estrictamente prohibidos salvo autorización previa por escrito de Aena". It does not mention bots or APIs. Section 7 lets Aena refuse access at any time.

## 2. Aircraft position

| Source | Result | Limits |
|---|---|---|
| [adsb.fi](https://github.com/adsbfi/opendata) | works, no key, 290 aircraft within 250 NM | 1 request/s; personal, non-commercial; must cite and link |
| [adsb.lol](https://github.com/adsblol/api) | works, no key | the answer's headers say 500 requests a day; data under ODbL |
| airplanes.live | 403 | now needs a key |
| [OpenSky](https://openskynetwork.github.io/opensky-api) | not tested | non-commercial; its docs warn of blocking cloud hosts |

adsb.fi and adsb.lol sent no CORS header either, so they also need the proxy. The proxy can share one answer among all users.

## 3. Matching a flight to its plane

The radio callsign often differs from the flight number, and Aena gives no registration.

- **Direct match** (airline code + number) found 1 aircraft at VLC: `VLG3581`.
- **Route match**: look up the callsign's route at [adsbdb](https://github.com/mrjackwills/adsbdb), then compare airline, route and time. This also found `SWR245T` (LX2140 from Zurich), `ANE74XV` (IB2433 from Ibiza), `VOE72YV` (V73582 from Asturias), `RYR39YU` (FR497 from Bergamo) and `EZY41LU` (U28010 to Gatwick).
- **Use the operator's code, not the seller's.** IB2433 has `oaciCompania` IBE but flies as `ANE74XV` (Air Nostrum). The second item of `codigosCompania` is the operator's code.
- In the first run of the prototype, 8 to 9 of 32 active flights had a plane. Most of the others had no matching callsign in range yet.
- Two flights of one airline on the same route at similar times can still be confused, so the board should say how a plane was matched.
- adsbdb's route data may not be copied into other databases without its author's permission, so do not bundle it.

## Freshness, measured

Measured on 2026-12-23 from a home connection in Spain, between 12:10 and 12:23 local time.

- **Aena caches by address.** At 12:11:15 the plain address answered data last modified at 12:02:17, a POST like the website's 12:04:00, and `l=en_GB` 12:10:46. Adding a new parameter value (`&t=<time>`) missed the cache and gave data of that second, in about 0.6 s. `Last-Modified` is only the moment of that answer: it never went back, so it cannot tell a lagging server from a current one (see "Aena lags also on a unique address").
- **The plain address goes backwards.** Over 21 reads it changed 4 times, and AY1704 went CER, BOR, CER, BOR, CER, because different cache servers hold different versions. A minute later 38 rows differed from the fresh answer.
- **Consequence:** the status and delay figures of the first test (section 3) came from this older data.
- **Aena lags also on a unique address.** See the next sections: the unique address avoids the 9-minute copy, but the servers behind it still differ by minutes.
- `limit=60` works (67 KB), the language parameter does not change the city names, and gzip brings a two-day board from 320 KB to 19 KB. A call without a User-Agent also answered.
- **ADS-B positions were 0.3 s old** (median within 60 NM) at both adsb.fi and adsb.lol, answering in 0.15 to 0.18 s. Landings and takeoffs showed at once: FIN2AU (AY1704) was seen in the air at 12:15:00.
- **Not known:** how often Aena itself updates, whether its "departed" means leaving the gate or the runway, and how much earlier ADS-B is. One 13-minute sample is too short; the last 4 minutes of the recording are missing.
- **A second route source:** `https://vrs-standing-data.adsb.lol/routes/SW/SWR245T.json` also gives ZRH-VLC. Its licence was not checked.

## Aena lags also on a unique address

Recorded 2026-12-23 from 13:28 UTC, one read of each board a minute (`recordings/flights/aena.jsonl`, 110 reads), unique address each time.

- Aena answers from several servers and some lag minutes behind the others. Over 243 reads of one board about 120 went back to an earlier version, and 465 of 647 visible changes in the departures were jumps back: a gate appears, vanishes and returns; INI and FLY; 16:40 and 16:30; IBK and BOR; belt 5 and 11. A lag lasts 10 minutes or more, and a single stale value was read up to 7 times in a row.
- `Last-Modified` is only the moment of the answer, so the rule "an older `Last-Modified` never replaces a newer answer" caught nothing and was removed from `/api/flights`.
- The difference is almost always one-sided in one answer: in a step, the statuses of all flights moved forward, or all back, not some of each. A server can still be ahead for one flight or field and behind for another, so the server decides per flight and per field.
- Only 3.5% of the flight fields (173 of 4872) ever changed, so a history of what changed stays small.

## Replay of the rule

The rule is in ADR-0027 decision 12 and `server/flights/lagGuard.js`: a new value shows at once, a value seen before or a step back needs 5 minutes without a break. The replay used the recording above, 609 flights, 8 fields each (status, expected time, gate, belt, desks, hall, terminal, and whether the flight is on the board).

- **Truth** was defined afterwards, from the whole recording: the piecewise constant series per flight and field that fits the reads best, where a disagreement costs 1, a switch to a value never read before costs 1, and a return to a value read before costs 4.5, so a return counts as true only when it lasts about 5 reads. It has 218 true changes where the reads show 991.
- **Cold start** was tried at every second read, on every flight field that ever changed, over the next 30 reads. The first read of a cold start was wrong in 2.9% of the cases whatever the rule.
- The recording has 2 real returns to an earlier value and no cancellation, so those two bounds are known from tests with made-up reads, not from the day.

Replayed one read a minute (the real timing):

| Rule | Jumps back an hour | New change held up | Real return held up | Cold starts wrong later | Wrong stretch (median / 95th / longest) |
| --- | --- | --- | --- | --- | --- |
| Every read shown | 197.2 | 0% | 0 | 31.7% | 1 / 3 / 5 min |
| No return to a left value for 10 min | 24.8 | 0% | 0 | 13.5% | 5 / 10 / 11 min |
| The same, 15 min | 6.3 | 0% | 0 | 10.4% | 5 / 15 / 16 min |
| A seen value needs 3 reads in a row | 17.2 | 0% | 5 min | 13.7% | 3 / 7 / 11 min |
| Majority of the last 9 reads | 96.5 | 0% | 5 min | 30.7% | 3 / 7 / 11 min |
| Shown value missing for 5 min | 1.4 | 0% | 7 min | 10.2% | 5 / 10 / 20 min |
| The same, with status progress and empty places (chosen) | 1.1 | 0% | 7 min | 7.6% | 3 / 8 / 15 min |

Replayed 30 s apart (the same answers, so time is compressed to half): jumps back an hour 394.4, 9.3, 6.0, 34.4, 193.1, 0.5 and 0.5 in the same order, and cold starts wrong later 31.7%, 10.2%, 10.2%, 13.7%, 30.7%, 10.2% and 7.6%. Reading each 30 s therefore needs 10 reads for the same 5 minutes, and the lag is then even less likely to get through.

- **Remaining jumps** (1 an hour) are lags longer than 5 minutes. **Remaining wrong time** is a cold start whose first answer comes from the newer server and the second from a lagging one: the lagging value is shown until the true one has been read for 5 minutes.
- Progress and empty places add little (7.6% against 10.2% wrong cold starts), but the status rule is also what lets a cancellation, or any step forward, through at once.
- **A real step back is held too.** The guard cannot tell a real step back from a lagging answer, so boarding to delayed shows the status up to 5 minutes late, while the new expected time shows at once.
- **A codeshare group can split.** The reader groups rows by scheduled and expected time, airport and aircraft. If the rows of one group change their expected time at different reads, the group splits for a while into two flights, and the guard treats the new one as a flight that arrived. This was not seen in the real data.
- A flight that really leaves Aena's board stays up to 5 minutes after the last answer with it, and up to the length of the lag when lagging answers keep it (22 minutes at most in the replay).

## Measured from Cloudflare, 2026-12-23

250 reads of each board from Madrid between 14:04 and 16:20, every 30 s, no failure, no refusal and no User-Agent.

- Answer time: median 0.73 s, 95th percentile 1.5 to 1.7 s, worst 4.9 s. About 325 KB before compression.
- `Last-Modified` never went back although the content did in about half of the reads. A really new version came in roughly one read in five, so 30 s is short enough.
- adsbdb answered 200 in 0.17 s. adsb.fi answered 403 (asked twice, the second time with a browser User-Agent by mistake). adsb.lol answered 429, with its 500 requests a day used up.
- `caches.default` shares a value between requests in one location.
- Only the Madrid location was measured, so how several locations at once behave is not known.

## Processor time of the timetable route (#467)

Measured 2026-12-28 on the owner's Mac (Apple M5), with nothing uploaded: the Worker in workerd 1.20261019.1 (Miniflare from an installed wrangler), the page's function in Node 26.7.0. The input was Aena's long list of departures read that day: 2,230,500 bytes, 2,034 rows, 14 days (97 KB gzip). Arrivals: 2,176,736 bytes, 2,033 rows. Cloudflare's processors are likely slower than this Mac, and no preview deployment was measured.

Worker times are wall time inside workerd, in whole milliseconds, less the 3 ms that an empty request showed (the clock only moves on I/O, so each sample waits twice). Network and decompression of Aena's answer are not in them.

**Choice 1, the small answer made on the server** (rows outside the days dropped before `readBoard`). Tried first and rejected:

| Call | Samples | 50th | 99th |
| --- | --- | --- | --- |
| Reads the list, first request of a fresh workerd | 100 | 14 ms | 31 ms |
| Reads the list, isolate already warm | 200 | 6 ms | 8 ms |
| `JSON.parse` of the list alone, warm | 200 | 3 ms | 4 ms |
| Served from `caches.default` | 500 | 1 ms | 4 ms |

**Choice 2, the list passed through** (built). The server decodes only its two ends and keeps the bytes as a cache entry of their own. "Body read" means the measuring Worker also read the whole answer into JavaScript; the app's Worker only streams it, so "body left" is the closer figure.

| Call | Samples | Body read: 50th / 99th | Body left: 50th / 99th |
| --- | --- | --- | --- |
| Reads the list, first request of a fresh workerd | 100 | 7 / 8 ms | 6 / 7 ms |
| Reads the list, isolate already warm | 200 | 3 / 9 ms | 3 / 9 ms |
| Served from `caches.default` | 500 | 2 / 7 ms | 1 / 4 ms |

The page's `readTimetable` (parse, eight days, `readBoard`): departures 4.2 ms (50th) and 5.5 ms (99th) over 200 calls, arrivals 4.1 and 4.4 ms, first call of a fresh process 8.4 and 8.7 ms over 50. It gives 935 departures and 939 arrivals (Aena lists some flights twice; the second copies are left out), about 109 KB as JSON. A phone is several times slower, and this is once per opening of the Timetable tab.

**Choice:** 2, because a choice 1 call that read the list on a cold isolate was far over the ticket's 8 ms (99th percentile). Its cost: the page gets 97 KB compressed behind Cloudflare (about 2.2 MB from the LAN server and Vite dev, which send it uncompressed) instead of about 10 KB, and the server can no longer tell a list with no usable row from a good one.

## Map limit

The app's offline map and its camera stop at the metro region. Most planes are outside it, so the prototype releases the camera and shows an empty background there. Shipping plane tracking on the map needs a simple wide-area map.

## Before shipping

1. Permission: the owner decided on 2026-12-23 to go ahead without waiting for it (ADR-0027, decision 19).
2. Whether Aena, adsb.fi and adsbdb answer Cloudflare's servers: Aena and adsbdb do (Madrid, 2026-12-23); adsb.fi answered 403 and adsb.lol 429 (see "Measured from Cloudflare").
3. A real cancellation at VLC. None existed on the day, so the prototype's `demo=cancel` simulates one.
