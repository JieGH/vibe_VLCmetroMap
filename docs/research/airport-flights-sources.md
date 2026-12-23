# Valencia Airport flight board: data sources

**Date:** 2026-12-23
**Scope:** departures, arrivals, delay, cancellation and aircraft position for Valencia Airport (VLC), next to the metro station Aeroport (id 121).
**Status:** research for the prototype on branch `prototype/airport-flights`. Nothing here is shipped.

Method: every endpoint below was requested on 2026-12-23 between 11:50 and 11:55 local time, a few times each. Status meanings come from other projects' source, not from Aena.

## Summary

1. **Aena's own website feed has everything the board needs**, without a key: flight number, scheduled and estimated time, status, gate, check-in desks, arrival hall, baggage belt, aircraft type and codeshares.
2. **It has no registration, callsign or position**, so tracking a plane needs a second source (adsb.fi) and a matching step.
3. **Permission is the open problem, not the technology.** Aena's legal notice forbids reuse without written authorisation, and adsb.fi is for personal, non-commercial use only. Settle both before this goes on the public site.

## 1. Flights: Aena Infovuelos

`GET https://www.aena.es/sites/Satellite?pagename=AENA_ConsultarVuelos&airport=VLC&flightType=S&dosDias=si`

- `flightType=S` is departures, `L` is arrivals. A browser User-Agent was sent; a plain client was not tested.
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

- **Aena caches by address.** At 12:11:15 the plain address answered data last modified at 12:02:17, a POST like the website's 12:04:00, and `l=en_GB` 12:10:46. Adding a new parameter value (`&t=<time>`) missed the cache and gave data of that second, in about 0.6 s.
- **The plain address goes backwards.** Over 21 reads it changed 4 times, and AY1704 went CER, BOR, CER, BOR, CER, because different cache servers hold different versions. A minute later 38 rows differed from the fresh answer.
- **Consequence:** the status and delay figures of the first test (section 3) came from this older data.
- `limit=60` works (67 KB), the language parameter does not change the city names, and gzip brings a two-day board from 320 KB to 19 KB. A call without a User-Agent also answered.
- **ADS-B positions were 0.3 s old** (median within 60 NM) at both adsb.fi and adsb.lol, answering in 0.15 to 0.18 s. Landings and takeoffs showed at once: FIN2AU (AY1704) was seen in the air at 12:15:00.
- **Not known:** how often Aena itself updates, whether its "departed" means leaving the gate or the runway, and how much earlier ADS-B is. One 13-minute sample is too short; the last 4 minutes of the recording are missing.
- **A second route source:** `https://vrs-standing-data.adsb.lol/routes/SW/SWR245T.json` also gives ZRH-VLC. Its licence was not checked.

## Map limit

The app's offline map and its camera stop at the metro region. Most planes are outside it, so the prototype releases the camera and shows an empty background there. Shipping plane tracking on the map needs a simple wide-area map.

## Before shipping

1. Permission: the owner decided on 2026-12-23 to go ahead without waiting for it (ADR-0027, decision 19).
2. Whether Aena, adsb.fi and adsbdb answer Cloudflare's servers. Not tested.
3. A real cancellation at VLC. None existed on the day, so the prototype's `demo=cancel` simulates one.
