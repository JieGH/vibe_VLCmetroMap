// Netlify & Cloudflare Workers serverless function for receiving direct in-app user feedback.
export function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** HTML-escapes `str`, stopping before the escaped text exceeds `max` characters (Telegram rejects over 4096). */
export function escapeClip(str, max) {
  let out = '';
  for (const ch of String(str ?? '')) {
    const e = escapeHtml(ch);
    if (out.length + e.length > max) break;
    out += e;
  }
  return out;
}

// shortcut: per-isolate limit, use a Durable Object/KV or Cloudflare rate-limit rule if flooding is seen
// Per-key counts per 10 minutes for events that reach the owner's Telegram (pins, routes, incidents, feedback).
// The Map is kept in least-recently-used order and capped, so spoofed IPs cannot grow it without bound.
const EVENT_LIMIT = 20;
const EVENT_WINDOW_MS = 10 * 60 * 1000;
const MAX_TRACKED_KEYS = 2000;
const recentEvents = new Map();

export function isEventRateLimited(key, now = Date.now(), limit = EVENT_LIMIT) {
  const seen = recentEvents.get(key);
  recentEvents.delete(key);
  const entry = !seen || now - seen.since > EVENT_WINDOW_MS ? { since: now, count: 0 } : seen;
  entry.count += 1;
  recentEvents.set(key, entry);
  if (recentEvents.size > MAX_TRACKED_KEYS) recentEvents.delete(recentEvents.keys().next().value);
  return entry.count > limit;
}

export function extractClientInfo(req) {
  const getHeader = (name) => {
    try {
      if (typeof req?.headers?.get === 'function') return req.headers.get(name);
      if (req?.headers && typeof req.headers === 'object') return req.headers[name.toLowerCase()] || req.headers[name];
    } catch {
      // ignore
    }
    return null;
  };

  const ip =
    getHeader('cf-connecting-ip') ||
    getHeader('x-nf-client-connection-ip') ||
    getHeader('x-real-ip') ||
    (getHeader('x-forwarded-for') ? getHeader('x-forwarded-for').split(',')[0].trim() : null) ||
    'Unknown';

  const country =
    getHeader('cf-ipcountry') ||
    getHeader('x-country') ||
    req?.cf?.country ||
    null;

  const city =
    getHeader('cf-ipcity') ||
    req?.cf?.city ||
    null;

  const region =
    req?.cf?.region ||
    null;

  return { ip: String(ip).slice(0, 64), country, city, region };
}

export function formatTelegramMessage({ cleanMsg, email, clientInfo, metadata, timestamp }) {
  const geoParts = [clientInfo?.city, clientInfo?.region, clientInfo?.country].filter(Boolean);
  const geoStr = geoParts.length > 0 ? ` (${escapeHtml(geoParts.join(', '))})` : '';
  const ipStr = clientInfo?.ip ? `<code>${escapeHtml(clientInfo.ip)}</code>${geoStr}` : '<code>Unknown</code>';

  const versionStr = metadata?.appVersion
    ? `v${escapeClip(metadata.appVersion, 40)}${metadata?.gitSha ? ` (${escapeClip(metadata.gitSha, 40)})` : ''}`
    : '';

  const lines = [
    `📬 <b>New Feedback on Xarxa</b>\n`,
    `💬 <b>Message:</b>`,
    `${escapeClip(cleanMsg, 2400)}\n`,
    `👤 <b>User & Device Info:</b>`,
    `• <b>IP:</b> ${ipStr}`,
  ];

  if (metadata?.platform) {
    lines.push(`• <b>Platform:</b> ${escapeClip(metadata.platform, 100)}`);
  }
  if (metadata?.device && metadata.device !== 'Unknown') {
    lines.push(`• <b>Device:</b> ${escapeClip(metadata.device, 100)}`);
  }
  if (metadata?.screen) {
    lines.push(`• <b>Screen:</b> <code>${escapeClip(metadata.screen, 100)}</code>`);
  }
  if (metadata?.timezone) {
    lines.push(`• <b>Timezone:</b> <code>${escapeClip(metadata.timezone, 100)}</code>`);
  }
  if (metadata?.language) {
    lines.push(`• <b>Language:</b> <code>${escapeClip(metadata.language, 100)}</code>`);
  }
  if (versionStr) {
    lines.push(`• <b>Version:</b> <code>${versionStr}</code>`);
  }
  if (email) {
    lines.push(`• <b>Contact:</b> <code>${escapeClip(email, 200)}</code>`);
  }
  lines.push(`⏱ <b>Time:</b> <code>${escapeHtml(timestamp)}</code>`);

  return lines.join('\n');
}

async function forwardToTelegram(env, { cleanMsg, email, clientInfo, metadata, timestamp }) {
  // Never fire real external notifications during tests
  if (
    (typeof process !== 'undefined' && (process.env?.NODE_ENV === 'test' || process.env?.VITEST)) ||
    env?.NODE_ENV === 'test'
  ) {
    return;
  }

  const token = env?.TELEGRAM_BOT_TOKEN || (typeof process !== 'undefined' && process.env?.TELEGRAM_BOT_TOKEN);
  const chatId = env?.TELEGRAM_CHAT_ID || (typeof process !== 'undefined' && process.env?.TELEGRAM_CHAT_ID) || '5007040501';

  if (!token || !chatId) return;

  try {
    const text = formatTelegramMessage({ cleanMsg, email, clientInfo, metadata, timestamp });

    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
      }),
    });
  } catch (err) {
    console.error('[Telegram notification failed]', err?.message || err);
  }
}

export default async (req, env) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json', 'Allow': 'POST' },
    });
  }

  try {
    const data = await req.json();
    if (!data || typeof data.message !== 'string' || !data.message.trim()) {
      return new Response(JSON.stringify({ error: 'message is required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const cleanMsg = data.message.trim().slice(0, 1000);
    const clientInfo = extractClientInfo(req);
    // A missing IP ('Unknown') shares one bucket, so it cannot dodge the limit; the global cap covers spoofed IPs.
    if (isEventRateLimited(`feedback:${clientInfo.ip}`, Date.now(), 5) || isEventRateLimited('feedback:*', Date.now(), 30)) {
      return new Response(JSON.stringify({ error: 'too many requests' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Retry-After': '600' },
      });
    }
    const timestamp = new Date().toISOString();
    const geoParts = [clientInfo.city, clientInfo.region, clientInfo.country].filter(Boolean);

    console.log('\n================== [FEEDBACK RECEIVED] ==================');
    console.log(`Time:     ${timestamp}`);
    console.log(`IP:       ${clientInfo.ip}${geoParts.length ? ` (${geoParts.join(', ')})` : ''}`);
    console.log(`Message:  ${cleanMsg}`);
    if (data.email) console.log(`Email:    ${data.email}`);
    if (data.metadata) console.log(`Metadata: ${JSON.stringify(data.metadata)}`);
    console.log('=========================================================\n');

    // Forward to Telegram if chat ID is configured
    try {
      await forwardToTelegram(env, {
        cleanMsg,
        email: data.email,
        clientInfo,
        metadata: data.metadata,
        timestamp,
      });
    } catch {
      // Non-blocking
    }

    return new Response(JSON.stringify({
      success: true,
      message: 'Feedback received',
      receivedMessage: cleanMsg,
      clientIp: clientInfo.ip,
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch {
    return new Response(JSON.stringify({ error: 'invalid json' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};

export const config = { path: '/api/feedback' };
