# 23. Walk reach fallback

Date: 2026-12-21

## Status

Accepted (roadmap #244, decisions 1 to 4; the planner part is #246, the long walk is #247). Builds on [ADR-0014](0014-plan-journeys-on-the-device.md) and [ADR-0022](0022-renfe-in-the-journey-planner.md).

## Context

The planner said "No journey found" for trips that are possible, for example a far village 20 to 30 minutes on foot from its Renfe station. The 2026-12-18 simulation (1,855 plans per variant on the real planner, `docs/research/routing-coverage/README.md`) found that with EMT buses restored (#245), 570 plans were `noJourney` at the 800 m first/last walk reach. Widening the reach to 2,500 m leaves 135 and 5,000 m leaves 63. For a far end 1.6 km from a Renfe station, 16% of trips got a Ride at 800 m and 88% at 2,500 m. Widening always, not only on failure, changes 292 of 1,271 plans that already work (257 faster, 35 slower). As a fallback it touches only failed plans and rescues 435, 3 of them slower than walking. Cost on a desktop: p95 59 ms at 800 m, 221 ms at 2,500 m, 593 ms at 5,000 m.

## Decisions

1. **Fallback only.** The 800 m pass stays the normal reach. When it finds no Journey with a Ride, the planner runs again at 2,500 m, then 5,000 m, and stops at the first pass that finds one. Both widened passes run only after a failure, so the common plan keeps its 59 ms p95. A widened pass counts only Journeys that arrive before walking would: a Ride slower than the walk is no rescue, and at 03:00 the plan must still say "No service now" (the `journeySim` no-service scenario). When walking beat every widened Ride today, the next-day pass keeps the 800 m reach, so such a trip does not turn into "No service now" with tomorrow's Ride; the long walk (decision 4) answers it instead.
2. **First and last Walk only.** The widened reach applies to the Walk from the Origin and the Walk to the Destination. Transfers stay at 400 m.
3. **Straight line x DETOUR.** Fallback Walks use the straight line times `DETOUR`. The walk graph lookup keeps its cap (`ACCESS_PATH_MAX_METRES`, 1,600 m), so stops past it get the estimate. This is a recorded shortcut (`shortcut:` in `plan.js`): upgrade it if a field Walk of 2.5 km or more proves far from the estimate.
4. **Walks up to 120 min when no Ride exists.** Today a Walk is shown only up to 45 min (`WALK_FALLBACK_MAX_MIN`); 80 `noJourney` plans in the simulation had a 45 to 120 min Walk that stayed hidden. Sibling issue #247 implements it on both no-Ride paths of `plan()`: with no Ride today or on the next Service Day, a 45 to 120 min Walk is returned as `walkOnly`; with a Ride only on the next Service Day, the plan stays "No service now" and lists the Walk up to 120 min first (it was 45). The Walk check runs after the next-day pass, so a Ride tomorrow at 03:00 still gives "No service now".

## Consequences

- `buildNetwork.near()` sweeps as many 0.01 degree cells as the radius needs, instead of a fixed 3x3 grid that covered only 800 m.
- `MAX_ACCESS_STOPS` seeding is unchanged, so a wider pass runs the same number of RAPTOR runs plus the extra direct scan.
- Still unreachable: regional-only stations (ADR-0022), points over 5 km from any stop, the sea.
