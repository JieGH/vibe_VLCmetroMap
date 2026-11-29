// Browser GPS emulator (DEV only): ?sim=<scenario>[&speed=10]. Loaded from main.jsx behind import.meta.env.DEV, so it never reaches a build.
// Three things: a sim clock (Date), a sim location provider (the one seam, ADR-0004) and no real live arrivals.
import { defaultProvider } from '../../services/userLocation';
import { planJourney, getNetwork } from '../../services/journeyPlanner';
import { SCENARIOS, placeByName, pickJourney, trackFor, liveFor } from './scenarios';
import { stopLookup } from './track';

const FIX_EVERY_MS = 1000;

/** App time = `startMs` + real elapsed x speed. Shims Date.now and new Date() with no arguments; timers stay real. */
const installClock = (startMs, speed) => {
  const RealDate = Date;
  const t0 = RealDate.now();
  const now = () => startMs + (RealDate.now() - t0) * speed;
  // shortcut: Date() called without new still returns the real time; nothing in the app does that.
  globalThis.Date = class SimDate extends RealDate {
    constructor(...args) { if (args.length) super(...args); else super(now()); }
    static now() { return now(); }
  };
  return now;
};

/** @param {string} search window.location.search */
export const installSim = async (search) => {
  const params = new URLSearchParams(search);
  const name = params.get('sim');
  const scn = SCENARIOS.find((s) => s.name === name);
  if (!scn) {
    console.info(`[gpsSim] ${name === 'list' ? 'scenarios' : `unknown scenario "${name}", try`}:\n${SCENARIOS.map((s) => `  ?sim=${s.name}  ${s.title}`).join('\n')}`);
    return;
  }
  const speed = Number(params.get('speed')) || 1;
  const startMs = new Date(scn.at).getTime();

  // Plan once, as the app will: the user who opens the same Journey sees the emulated walk and ride match it.
  // The sim clock starts after the first plan (it loads timetables and walk tiles), so that wait does not run at x speed.
  const origin = { kind: 'user', name: 'You', coordinates: scn.from.coordinates };
  const plan = await planJourney(origin, placeByName(scn.to), new Date(startMs));
  const now = installClock(startMs, speed);
  const journey = pickJourney(plan, scn.pick);
  const track = journey ? trackFor(scn, journey, stopLookup(await getNetwork())) : null;
  globalThis.__xarxaSim = scn.slips && journey ? { live: liveFor(scn, journey, plan.plannedAtMin) } : { noLive: true };

  // The user stays at the origin until they press GO, then follows the track on the sim clock.
  let going = false;
  document.addEventListener('click', (e) => { if (e.target.closest?.('[data-testid="get-me-here"][data-mode="go"]')) going = true; }, true);
  const reading = () => {
    const p = going && track ? track(plan.plannedAtMin + (now() - startMs) / 60000) : { coordinates: scn.from.coordinates, accuracy: 5 };
    return p && { coords: { longitude: p.coordinates[0], latitude: p.coordinates[1], accuracy: p.accuracy }, timestamp: now() };
  };
  const granted = async () => ({ location: 'granted', coarseLocation: 'granted' });
  Object.assign(defaultProvider, {
    checkPermissions: granted,
    requestPermissions: granted,
    getCurrentPosition: async () => reading() ?? Promise.reject(new Error('Location timeout')), // inside a gap
    watchPosition: async (_options, callback) => String(setInterval(() => { const r = reading(); if (r) callback(r); }, FIX_EVERY_MS)),
    clearWatch: async (id) => clearInterval(Number(id)),
  });

  console.info(`[gpsSim] ${scn.name} at ${new Date(startMs).toTimeString().slice(0, 5)} x${speed}`);
};
