import { describe, it, expect, beforeEach, vi } from 'vitest';

// Fresh limiter state per test: the counters live in module scope.
let telemetry, feedback, formatIncident, formatFeedback;
beforeEach(async () => {
  vi.resetModules();
  ({ default: telemetry, formatIncidentTelegramMessage: formatIncident } = await import('../functions/telemetry.js'));
  ({ default: feedback, formatTelegramMessage: formatFeedback } = await import('../functions/feedback.js'));
});

const post = (url, body, ip) => new Request(`https://xarxa.net${url}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'user-agent': 'Mozilla/5.0', ...(ip && { 'cf-connecting-ip': ip }) },
  body: JSON.stringify(body),
});
const incident = (ip, n = 0) => telemetry(post('/api/telemetry', { type: 'incident', error: `boom ${n}`, userAgent: 'Mozilla/5.0' }, ip));
const send = (ip, message = 'hello') => feedback(post('/api/feedback', { message }, ip));

describe('incident events', () => {
  it('throttle one IP after 10 reports per 10 minutes, answering 200', async () => {
    for (let i = 0; i < 10; i++) expect(await (await incident('198.51.100.1', i)).json()).toEqual({ ok: true, type: 'incident' });
    const res = await incident('198.51.100.1', 11);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, throttled: true });
  });

  it('give a request with no IP one shared bucket instead of an unlimited one', async () => {
    for (let i = 0; i < 10; i++) await incident(undefined, i);
    expect(await (await incident(undefined, 99)).json()).toEqual({ ok: true, throttled: true });
  });

  it('cap all IPs together at 30 per 10 minutes', async () => {
    const answers = [];
    for (let i = 0; i < 40; i++) answers.push((await (await incident(`203.0.113.${i}`, i)).json()).throttled === true);
    expect(answers.filter((throttled) => !throttled)).toHaveLength(30);
    expect(answers.slice(30).every(Boolean)).toBe(true);
  });

  it('keep every line of the message under Telegram\'s 4096 characters', () => {
    const text = formatIncident({
      clientInfo: { ip: '1.2.3.4' },
      data: { error: '<'.repeat(5000), source: '<'.repeat(5000), url: '<'.repeat(5000), userAgent: '<'.repeat(5000), stack: '<'.repeat(5000) },
      timestamp: 't',
    });
    expect(text.length).toBeLessThan(4096);
  });
});

describe('feedback', () => {
  it('answers 429, not success, after 5 messages from one IP', async () => {
    for (let i = 0; i < 5; i++) expect((await send('198.51.100.2')).status).toBe(200);
    const res = await send('198.51.100.2');
    expect(res.status).toBe(429);
    expect((await res.json()).success).toBeUndefined();
  });

  it('does not count a rejected empty message', async () => {
    for (let i = 0; i < 10; i++) expect((await send('198.51.100.3', '  ')).status).toBe(400);
    expect((await send('198.51.100.3')).status).toBe(200);
  });

  it('shares one bucket when the IP is unknown', async () => {
    for (let i = 0; i < 5; i++) await send(undefined);
    expect((await send(undefined)).status).toBe(429);
  });

  it('caps all IPs together at 30 per 10 minutes', async () => {
    const statuses = [];
    for (let i = 0; i < 35; i++) statuses.push((await send(`203.0.113.${i}`)).status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(30);
    expect(statuses.slice(30)).toEqual([429, 429, 429, 429, 429]);
  });

  it('keeps the message under Telegram\'s 4096 characters even when everything is hostile', () => {
    const big = '<'.repeat(5000);
    const text = formatFeedback({
      cleanMsg: '<'.repeat(1000),
      email: big,
      clientInfo: { ip: '1.2.3.4' },
      metadata: { platform: big, device: big, screen: big, timezone: big, language: big, appVersion: big, gitSha: big },
      timestamp: 't',
    });
    expect(text.length).toBeLessThan(4096);
  });
});
