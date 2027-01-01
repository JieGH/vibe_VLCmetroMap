import { describe, it, expect, vi, afterEach } from 'vitest';
import feedback, { extractClientInfo, formatTelegramMessage } from '../functions/feedback.js';
import { memoryD1 } from '../../server/usage/memoryD1.js';

describe('netlify feedback function', () => {
  it('returns 200 with success: true and clientIp for a valid message', async () => {
    const req = new Request('https://xarxa.net/api/feedback', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'cf-connecting-ip': '198.51.100.42',
        'cf-ipcountry': 'ES',
      },
      body: JSON.stringify({ message: 'Verified feedback message' }),
    });

    const res = await feedback(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.clientIp).toBe('198.51.100.42');
  });

  it('returns 400 when message is missing or whitespace', async () => {
    const req = new Request('https://xarxa.net/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '   ' }),
    });

    const res = await feedback(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toBe('message is required');
  });

  it('returns 405 for non-POST requests', async () => {
    const req = new Request('https://xarxa.net/api/feedback', {
      method: 'GET',
    });

    const res = await feedback(req);
    expect(res.status).toBe(405);
  });

  describe('extractClientInfo', () => {
    it('extracts IP and geo headers from Cloudflare', () => {
      const req = new Request('https://xarxa.net/api/feedback', {
        headers: {
          'cf-connecting-ip': '80.25.10.1',
          'cf-ipcountry': 'ES',
          'cf-ipcity': 'Valencia',
        },
      });
      const info = extractClientInfo(req);
      expect(info.ip).toBe('80.25.10.1');
      expect(info.country).toBe('ES');
      expect(info.city).toBe('Valencia');
    });

    it('extracts IP and country from Netlify headers', () => {
      const req = new Request('https://xarxa.net/api/feedback', {
        headers: {
          'x-nf-client-connection-ip': '92.40.1.2',
          'x-country': 'CA',
        },
      });
      const info = extractClientInfo(req);
      expect(info.ip).toBe('92.40.1.2');
      expect(info.country).toBe('CA');
    });

    it('falls back to x-forwarded-for first address', () => {
      const req = new Request('https://xarxa.net/api/feedback', {
        headers: {
          'x-forwarded-for': '203.0.113.195, 70.41.3.18',
        },
      });
      const info = extractClientInfo(req);
      expect(info.ip).toBe('203.0.113.195');
    });
  });

  describe('formatTelegramMessage', () => {
    it('formats a complete HTML message with geo, device, and version info, and no IP address', () => {
      const text = formatTelegramMessage({
        cleanMsg: 'Station times look super fast & smooth <now>',
        email: 'user@example.com',
        clientInfo: { ip: '80.25.10.1', country: 'ES', city: 'Valencia' },
        metadata: {
          platform: 'iOS Native App',
          device: 'iPhone',
          screen: '390x844 (dpr: 3)',
          timezone: 'Europe/Madrid',
          language: 'ca',
          appVersion: '2026.10.25',
          gitSha: '62e1e3c',
        },
        timestamp: '2026-10-25T17:50:00.000Z',
      });

      expect(text).toContain('📬 <b>New Feedback on Xarxa</b>');
      expect(text).toContain('Station times look super fast &amp; smooth &lt;now&gt;');
      expect(text).toContain('• <b>From:</b> Valencia, ES');
      expect(text).not.toContain('80.25.10.1');
      expect(text).toContain('• <b>Platform:</b> iOS Native App');
      expect(text).toContain('• <b>Device:</b> iPhone');
      expect(text).toContain('• <b>Screen:</b> <code>390x844 (dpr: 3)</code>');
      expect(text).toContain('• <b>Timezone:</b> <code>Europe/Madrid</code>');
      expect(text).toContain('• <b>Language:</b> <code>ca</code>');
      expect(text).toContain('• <b>Version:</b> <code>v2026.10.25 (62e1e3c)</code>');
      expect(text).toContain('• <b>Contact:</b> <code>user@example.com</code>');
    });
  });
});

// Live mode: callTelegram does nothing under test, so these tests switch it on with a fake token and a stubbed fetch.
describe('when Telegram does not take the message (#342)', () => {
  const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
  const post = (body, ip) => new Request('https://xarxa.net/api/feedback', { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': UA, 'cf-connecting-ip': ip }, body: JSON.stringify(body) });
  const live = () => { vi.stubEnv('NODE_ENV', 'production'); vi.stubEnv('VITEST', ''); vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'error').mockImplementation(() => {}); };
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('answers 502 and writes no row (so a retry cannot double it) when Telegram refuses with 429', async () => {
    live();
    vi.stubGlobal('fetch', async () => new Response('{"ok":false}', { status: 429 }));
    const db = memoryD1();
    const res = await feedback(post({ message: 'Call me', email: 'p@example.org', metadata: { userAgent: UA } }, '198.51.100.1'), { TELEGRAM_BOT_TOKEN: 'fake', OWNER_CHAT_ID: '1', USAGE_DB: db });
    expect(res.status).toBe(502);
    expect(db.rows()).toEqual([]);
  });

  it('answers 502 with a token but no chat id, so the message is not lost silently', async () => {
    live();
    vi.stubEnv('OWNER_CHAT_ID', '');
    const res = await feedback(post({ message: 'no chat', metadata: { userAgent: UA } }, '198.51.100.4'), { TELEGRAM_BOT_TOKEN: 'fake' });
    expect(res.status).toBe(502);
  });

  it('answers 502 when Telegram cannot be reached', async () => {
    live();
    vi.stubGlobal('fetch', async () => { throw new Error('down'); });
    const broken = { prepare: () => { throw new Error('d1 down'); } };
    const res = await feedback(post({ message: 'Lost', metadata: { userAgent: UA } }, '198.51.100.2'), { TELEGRAM_BOT_TOKEN: 'fake', OWNER_CHAT_ID: '1', USAGE_DB: broken });
    expect(res.ok).toBe(false);
  });

  it('gives up on a Telegram that never answers and answers 502', async () => {
    live();
    // AbortSignal.timeout runs on a native clock that fake timers do not move, so hand over a signal that has already fired.
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort());
    let signal;
    vi.stubGlobal('fetch', (u, init) => { signal = init.signal; return init.signal.aborted ? Promise.reject(new Error('timeout')) : new Promise(() => {}); });
    const res = await feedback(post({ message: 'hang', metadata: { userAgent: UA } }, '198.51.100.3'), { TELEGRAM_BOT_TOKEN: 'fake', OWNER_CHAT_ID: '1' });
    expect(timeout).toHaveBeenCalledWith(10_000);
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(res.status).toBe(502);
  });

  it('logs the row once Telegram took the message', async () => {
    live();
    vi.stubGlobal('fetch', async () => new Response('{"ok":true}'));
    const db = memoryD1();
    const res = await feedback(post({ message: 'Thanks', metadata: { userAgent: UA } }, '198.51.100.4'), { TELEGRAM_BOT_TOKEN: 'fake', OWNER_CHAT_ID: '1', USAGE_DB: db });
    expect(res.status).toBe(200);
    expect(db.rows()).toHaveLength(1);
  });

  it('without a bot token it still answers success and logs the row, as before', async () => {
    live();
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '');
    vi.stubGlobal('fetch', async () => { throw new Error('must not be called'); });
    const db = memoryD1();
    const res = await feedback(post({ message: 'Local', metadata: { userAgent: UA } }, '198.51.100.5'), { USAGE_DB: db });
    expect(res.status).toBe(200);
    expect(db.rows()).toHaveLength(1);
  });
});
