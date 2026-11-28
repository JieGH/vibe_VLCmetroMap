// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { installSim } from './browser';
import { defaultProvider } from '../../services/userLocation';
import { SCENARIOS } from './scenarios';

const RealDate = Date;
afterEach(() => { globalThis.Date = RealDate; delete globalThis.__xarxaSim; vi.restoreAllMocks(); });

describe('browser emulator', () => {
  it('runs the clock from the scenario time, serves the origin until GO, then the track', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    await installSim('?sim=metro-happy&speed=600');
    expect(info).toHaveBeenCalledWith('[gpsSim] metro-happy at 18:00 x600');
    expect(new Date().getDay()).toBe(6); // Saturday 2026-11-28
    expect(Date.now() - new RealDate(2026, 10, 28, 18, 0).getTime()).toBeLessThan(60 * 1000 * 10); // started at 18:00, x600
    expect(new Date(2020, 0, 1).getFullYear()).toBe(2020); // dated constructors untouched
    expect(globalThis.__xarxaSim).toEqual({ noLive: true });

    const origin = SCENARIOS[0].from.coordinates;
    expect((await defaultProvider.checkPermissions()).location).toBe('granted');
    const before = await defaultProvider.getCurrentPosition();
    expect([before.coords.longitude, before.coords.latitude]).toEqual(origin);

    const go = document.createElement('button');
    go.dataset.testid = 'get-me-here';
    go.dataset.mode = 'go';
    document.body.append(go);
    go.click();
    await new Promise((r) => setTimeout(r, 30)); // 30 ms real = 18 s sim at x600
    const after = await defaultProvider.getCurrentPosition();
    expect(after.accuracy ?? after.coords.accuracy).toBe(5);
  });

  it('lists the scenarios for ?sim=list and installs nothing', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    await installSim('?sim=list');
    expect(info.mock.calls[0][0]).toContain('?sim=metro-happy');
    expect(globalThis.Date).toBe(RealDate);
  });

  it('a scenario with live slips scripts the live arrivals instead', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    await installSim('?sim=live-delay');
    expect(typeof globalThis.__xarxaSim.live).toBe('function');
  });
});
