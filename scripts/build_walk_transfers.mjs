// Walking metres between stops within TRANSFER_MAX_M (straight line) of each other, along the walk graph, for the
// journey planner's Transfers (src/data/walk-transfers.json). Runs the real router through vite, so it needs the
// tiles from build_walk_graph.cjs. Each pair is stored once, under the smaller stop key; a pair the router rejects
// or cannot route is left out and the planner estimates it.
//
// MetroBus stops are keyed metrobus:<code>; run it after build:metrobus-timetables, because only stops on a bundled line are included.
// Renfe stations are keyed renfe:<id> and need the Renfe switch (ADR-0022), so the script turns it on before the planner loads its network.
// Usage: npm run build:walk-graph   (runs after the tiles)
import fs from 'fs';
import { createServer } from 'vite';

const TRANSFER_MAX_M = 400; // plan.js TRANSFER_MAX_METRES
const MAX_PATH_M = 800; // walkRouteOk allows at most max(2 x 400, 400 + 400)

const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
try {
  (await vite.ssrLoadModule('/src/utils/renfeRouteSwitch.js')).setRenfeRoute(true);
  const { getNetwork } = await vite.ssrLoadModule('/src/services/journeyPlanner/index.js');
  const { walkLengths } = await vite.ssrLoadModule('/src/services/journeyPlanner/walkRoute.js');
  const net = await getNetwork();
  const out = {};
  let pairs = 0;
  let straight = 0;
  for (let a = 0; a < net.stops.length; a += 1) {
    const here = net.stops[a];
    if (!here.coordinates) continue;
    const near = net.near(here.coordinates, TRANSFER_MAX_M).filter((n) => net.stops[n.stop].key > here.key);
    if (!near.length) continue;
    const metres = await walkLengths(here.coordinates, near.map((n) => net.stops[n.stop].coordinates), MAX_PATH_M);
    near.forEach((n, i) => {
      straight += 1;
      if (metres[i] == null) return;
      (out[here.key] ??= {})[net.stops[n.stop].key] = metres[i];
      pairs += 1;
    });
  }
  const body = JSON.stringify(out);
  fs.writeFileSync('src/data/walk-transfers.json', body);
  console.log(`${pairs} of ${straight} stop pairs routed, ${(body.length / 1024).toFixed(0)} KB`);
} finally {
  await vite.close();
}
