// How often the journey really asks SAE and the GPS layer: the app's own timers (20 s and 30 s) against its own caches, fake clock.
import { app } from './sim.mjs';
const real = Date.now; let now = 1e12; Date.now = () => now;
for (const latency of [150, 400, 1500]) {
  app.clearEmtCache(); let asked = 0; const at = [];
  for (let k = 0; k < 10; k += 1) { // useLiveJourney: every REFRESH_MS = 20000, its own gate has 1000 ms of slack
    now = 1e12 + k * 20000;
    await app.fetchStopArrivals('1590', { fetchFn: async () => { asked += 1; at.push(k * 20); now += latency; return { ok: true, status: 200, headers: { get: () => null }, text: async () => '<e></e>' }; } });
  }
  console.log(`SAE, latency ${latency} ms: 10 polls in 200 s, ${asked} requests, at ${at.join()} s`);
}
// The GPS layer: TTL 30000 equals the timer, counted from the start of the attempt; jitter decides.
for (const jitter of [[0, 0], [2, 1], [1, 2], [5, 0, 5, 0, 5, 0, 5, 0]]) {
  app.clearBusGps(); let asked = 0; now = 2e12;
  for (let k = 0; k < 8; k += 1) { now = 2e12 + k * 30000 + jitter[k % jitter.length]; await app.getLineGps('16', { fetchFn: async () => { asked += 1; return { ok: true, status: 200, headers: { get: () => null }, text: async () => '{"features":[]}' }; } }); }
  console.log(`GPS, timer lateness ${jitter.join('/')} ms: 8 polls, ${asked} requests`);
}
Date.now = real;
await app.close();
