import { describe, it, expect, vi } from 'vitest';

vi.mock('../netlify/functions/metro-proxy.js', () => ({ default: vi.fn(async () => new Response('proxied')) }));
vi.mock('../netlify/functions/renfe-proxy.js', () => ({ default: vi.fn(async () => new Response('renfe-ok')) }));
vi.mock('../netlify/functions/feedback.js', () => ({ default: vi.fn(async () => new Response('feedback-ok')) }));
vi.mock('../netlify/functions/telemetry.js', () => ({ default: vi.fn(async () => new Response('telemetry-ok')) }));
vi.mock('../netlify/functions/service-status.js', () => ({ default: vi.fn(async () => new Response('status-ok')) }));
vi.mock('../server/usage/dailyReport.js', () => ({ runDailyReport: vi.fn(async () => {}) }));
vi.mock('../server/flights/flights.js', () => ({ default: vi.fn(async () => new Response('flights-ok')) }));
const { default: flights } = await import('../server/flights/flights.js');
const { default: serviceStatus } = await import('../netlify/functions/service-status.js');
const { runDailyReport } = await import('../server/usage/dailyReport.js');
const { default: worker } = await import('./index.js');

const env = { ASSETS: { fetch: vi.fn(async () => new Response('asset')) } };

describe('worker routing', () => {
  it('sends /api/metro/* to the prevision proxy', async () => {
    const res = await worker.fetch(new Request('https://x.dev/api/metro/horarios-prevision-3/7'), env);
    expect(await res.text()).toBe('proxied');
  });
  it('sends /api/renfe/* to the Renfe proxy', async () => {
    const res = await worker.fetch(new Request('https://x.dev/api/renfe/vehicle_positions.json'), env);
    expect(await res.text()).toBe('renfe-ok');
  });
  it('sends /api/feedback to the feedback handler', async () => {
    const res = await worker.fetch(new Request('https://x.dev/api/feedback', { method: 'POST' }), env);
    expect(await res.text()).toBe('feedback-ok');
  });
  it('sends /api/telemetry to the telemetry handler', async () => {
    const res = await worker.fetch(new Request('https://x.dev/api/telemetry', { method: 'POST' }), env);
    expect(await res.text()).toBe('telemetry-ok');
  });
  it('sends /api/service-status to the service status handler', async () => {
    const ctx = { waitUntil() {} };
    const res = await worker.fetch(new Request('https://x.dev/api/service-status'), env, ctx);
    expect(await res.text()).toBe('status-ok');
    expect(serviceStatus).toHaveBeenCalledWith(expect.any(Request), ctx);
  });
  it('sends /api/flights to the flight board handler', async () => {
    const ctx = { waitUntil() {} };
    const res = await worker.fetch(new Request('https://x.dev/api/flights'), env, ctx);
    expect(await res.text()).toBe('flights-ok');
    expect(flights).toHaveBeenCalledWith(expect.any(Request), ctx);
  });
  it('serves everything else from the assets binding', async () => {
    const res = await worker.fetch(new Request('https://x.dev/basemap/valencia.pmtiles'), env);
    expect(await res.text()).toBe('asset');
    expect(env.ASSETS.fetch).toHaveBeenCalled();
  });
  it('runs the daily report on the scheduled time, and fails when the report fails', async () => {
    await worker.scheduled({ scheduledTime: 1766469600000 }, env);
    expect(runDailyReport).toHaveBeenCalledWith(env, 1766469600000);
    runDailyReport.mockRejectedValueOnce(new Error('no'));
    await expect(worker.scheduled({ scheduledTime: 1 }, env)).rejects.toThrow('no');
  });
});
