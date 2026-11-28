# 15. Address search in the journey To field uses CartoCiudad

Date: 2026-11-28

## Status

Accepted. Builds on [ADR-0014](0014-plan-journeys-on-the-device.md) (planning stays on the device).

## Decision

The To field of the journey list (#177) finds addresses with CartoCiudad, the official geocoder of Spain's IGN: `https://www.cartociudad.es/geocoder/api/geocoder/candidates`. It needs no key and answers with CORS `*`, so web, iOS and Capacitor call it the same way.

- **Privacy.** The typed text leaves the device only while the user types in the To field: debounced 300 ms, from 3 characters, latest request wins. There are no background calls, and none after the field closes. Planning itself stays on the device. Metro and EMT matches are local.
- **Coverage.** An address is kept only if it lies within 1 km of any Metro station or EMT stop. CartoCiudad covers all of Spain, so this drops same-named streets elsewhere (for example "Valencia del Ventoso").
- **Result shape.** An address becomes a `pin` Place. Candidates without a point (street-only `callejero`, which comes with `lat: 0`) are dropped, because `find` returns a line geometry, not a destination.

## Considered Options

- **Photon (OSM).** Rejected: a community server with no service guarantee, and OSM address coverage of Spanish house numbers is patchy.
- **An offline address list.** Rejected: a large file to ship and keep current for every platform, for a feature used occasionally.

## Consequences

- Offline or on a geocoder failure, station and stop results still work and the field shows "Addresses unavailable".
- A query matching many places in Spain can fill the 10 candidates with towns outside the network, leaving no kept result.
