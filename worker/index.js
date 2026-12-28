// Cloudflare Workers entry for the public site. Static files come from the
// `dist/` assets binding; /api/metro/* runs the same prevision proxy Netlify
// runs (netlify/functions/metro-proxy.js), so the two hosts cannot drift apart.
// FGV answers Cloudflare's edge (tested from the Madrid colo), so METRO_SOURCE
// is `fgv` in wrangler.jsonc: FGV only, hedged against its hung requests.
import proxy from '../netlify/functions/metro-proxy.js';
import renfe from '../netlify/functions/renfe-proxy.js';
import feedback from '../netlify/functions/feedback.js';
import telemetry from '../netlify/functions/telemetry.js';
import region from '../netlify/functions/region.js';
import serviceStatus from '../netlify/functions/service-status.js';
import flights from '../server/flights/flights.js';
import flightTimetable from '../server/flights/timetable.js';
import { runDailyReport } from '../server/usage/dailyReport.js';

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/metro/')) return proxy(request);
    if (pathname.startsWith('/api/renfe/')) return renfe(request);
    if (pathname === '/api/feedback') return feedback(request, env, ctx);
    if (pathname === '/api/telemetry') return telemetry(request, env, ctx);
    if (pathname === '/api/region') return region(request);
    if (pathname === '/api/service-status') return serviceStatus(request, ctx);
    if (pathname === '/api/flights') return flights(request, ctx);
    if (pathname === '/api/flight-timetable') return flightTimetable(request, ctx);
    return env.ASSETS.fetch(request);
  },
  // The Usage Log's daily report (ADR-0029). It throws when the report fails, so Cloudflare shows the run as failed.
  async scheduled(event, env) {
    await runDailyReport(env, event.scheduledTime);
  },
};
