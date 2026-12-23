// Netlify & Cloudflare Workers serverless function for receiving normal user access telemetry
// and reporting major runtime incidents to Telegram, while filtering out automated bots and crawlers.
import { escapeHtml, escapeClip, extractClientInfo } from './feedback.js';
import { isBot, isDevRequest, isEventRateLimited } from '../../server/usage/clientFilters.js';
import { logEvent, redact, cleanError, cleanSource, TROUBLE_APIS, TROUBLE_KINDS } from '../../server/usage/usageLog.js';

// In-memory rate limiting / IP deduplication so user's Telegram isn't spammed
// by rapid reloads from the same human IP (1 notification per IP per hour)
const recentVisits = new Map();
const recentStationVisits = new Map();
const DEDUPE_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const STATION_DEDUPE_MS = 10 * 60 * 1000; // 10 minutes per IP:station

function isRateLimited(ip) {
  if (!ip || ip === 'Unknown') return false;
  const now = Date.now();

  // Clean old entries if map grows
  if (recentVisits.size > 500) {
    for (const [key, timestamp] of recentVisits.entries()) {
      if (now - timestamp > DEDUPE_WINDOW_MS) {
        recentVisits.delete(key);
      }
    }
  }

  const lastSeen = recentVisits.get(ip);
  if (lastSeen && now - lastSeen < DEDUPE_WINDOW_MS) {
    return true;
  }
  recentVisits.set(ip, now);
  return false;
}

function isStationRateLimited(key) {
  if (!key || key.startsWith('Unknown:')) return false;
  const now = Date.now();

  if (recentStationVisits.size > 500) {
    for (const [k, timestamp] of recentStationVisits.entries()) {
      if (now - timestamp > STATION_DEDUPE_MS) {
        recentStationVisits.delete(k);
      }
    }
  }

  const lastSeen = recentStationVisits.get(key);
  if (lastSeen && now - lastSeen < STATION_DEDUPE_MS) {
    return true;
  }
  recentStationVisits.set(key, now);
  return false;
}

// No Telegram message holds the IP address (ADR-0029 decision 16), only the coarse location.
const where = (clientInfo) => escapeHtml([clientInfo?.city, clientInfo?.region, clientInfo?.country].filter(Boolean).join(', ') || 'Unknown');

// Only the pathname and the mode: a query string could hold anything. A page address from an older app still has one.
const MODES = new Set(['map', 'dashboard']);
const pathOf = (p) => String(p ?? '').split(/[?#]/)[0].slice(0, 100);
const modeOf = (m) => (MODES.has(m) ? m : null);

export function formatVisitTelegramMessage({ clientInfo, data, timestamp }) {

  const lines = [
    `👤 <b>Normal User Visit Detected</b>\n`,
    `📍 <b>Location:</b> ${where(clientInfo)}`,
  ];

  if (data?.station) {
    lines.push(`🚉 <b>Station Accessed:</b> <b>${escapeHtml(data.station)}</b>`);
  } else {
    lines.push(`🚉 <b>Station Accessed:</b> <i>(Browsing Map)</i>`);
  }

  if (data?.platform) {
    lines.push(`📱 <b>Platform:</b> ${escapeHtml(data.platform)}`);
  }
  if (data?.screen) {
    lines.push(`🖥 <b>Screen:</b> <code>${escapeHtml(data.screen)}</code>`);
  }
  if (data?.language || data?.languages) {
    lines.push(`🗣 <b>Language:</b> <code>${escapeHtml(data.languages || data.language)}</code>`);
  }
  if (data?.timezone) {
    lines.push(`🕒 <b>Timezone:</b> <code>${escapeHtml(data.timezone)}</code>`);
  }
  if (data?.referrer && data.referrer !== 'Direct') {
    lines.push(`🔗 <b>Referrer:</b> ${escapeHtml(data.referrer)}`);
  }
  if (data?.path) {
    lines.push(`🧭 <b>Path / Mode:</b> <code>${escapeHtml(pathOf(data.path))}${modeOf(data.mode) ? ` (${data.mode})` : ''}</code>`);
  }
  lines.push(`⏱ <b>Time:</b> <code>${escapeHtml(timestamp)}</code>`);

  return lines.join('\n');
}

export function formatStationAccessTelegramMessage({ clientInfo, data, timestamp }) {

  const lines = [
    `🚉 <b>Station Accessed by User</b>\n`,
    `📍 <b>Station:</b> <b>${escapeHtml(data?.station || 'Unknown')}</b>`,
  ];

  if (data?.lines && Array.isArray(data.lines) && data.lines.length > 0) {
    lines.push(`🚇 <b>Lines:</b> ${escapeHtml(data.lines.join(', '))}`);
  }
  if (data?.zone) {
    lines.push(`🏷 <b>Zone:</b> ${escapeHtml(data.zone)}`);
  }
  lines.push(`👤 <b>From:</b> ${where(clientInfo)}`);
  if (data?.platform) {
    lines.push(`📱 <b>Platform:</b> ${escapeHtml(data.platform)}`);
  }
  lines.push(`⏱ <b>Time:</b> <code>${escapeHtml(timestamp)}</code>`);

  return lines.join('\n');
}

export function formatIncidentTelegramMessage({ clientInfo, data, timestamp }) {

  const lines = [
    `🚨 <b>MAJOR INCIDENT REPORT - Xarxa Web</b>\n`,
    `⚠️ <b>Error:</b> <code>${escapeClip(cleanError(data?.error) || 'Unknown runtime error', 300)}</code>`,
  ];

  const source = cleanSource(data?.source);
  if (source) {
    lines.push(`📍 <b>Source:</b> <code>${escapeClip(source, 100)}</code>`);
  }
  if (data?.url) {
    lines.push(`🔗 <b>URL:</b> <code>${escapeClip(pathOf(data.url), 200)}${modeOf(data.mode) ? ` (${data.mode})` : ''}</code>`);
  }
  lines.push(`👤 <b>From:</b> ${where(clientInfo)}`);
  if (data?.userAgent) {
    lines.push(`📱 <b>User-Agent:</b> <code>${escapeClip(data.userAgent, 150)}</code>`);
  }
  if (data?.stack) {
    // Query strings go first: a stack line holds file:line:col, and a script address may carry a version or token.
    const stack = redact(String(data.stack).replace(/\?[^\s:)]*/g, ''));
    lines.push(`\n📄 <b>Stack Trace:</b>\n<pre>${escapeClip(stack, 1500)}</pre>`);
  }
  lines.push(`⏱ <b>Time:</b> <code>${escapeHtml(timestamp)}</code>`);

  return lines.join('\n');
}

const TROUBLE_REPEAT_MS = 10 * 60 * 1000;
const recentTrouble = new Map();

const count = (n) => (Number.isFinite(Number(n)) ? Math.max(0, Math.min(Math.trunc(Number(n)), 100000)) : '?');

/** One alert per API and kind per 10 minutes (per server instance), so a block does not flood the chat. */
export function isTroubleThrottled(key, now = Date.now()) {
  if (recentTrouble.size > 100) {
    for (const [k, at] of recentTrouble.entries()) if (now - at > TROUBLE_REPEAT_MS) recentTrouble.delete(k);
  }
  const last = recentTrouble.get(key);
  if (last !== undefined && now - last < TROUBLE_REPEAT_MS) return true;
  recentTrouble.set(key, now);
  return false;
}

export function formatApiTroubleTelegramMessage({ clientInfo, data, timestamp }) {
  const name = TROUBLE_APIS[data?.api] || 'Unknown API';

  if (data?.recovered) {
    const secs = Math.round(Number(data.downForMs) / 1000);
    return [
      `✅ <b>${escapeHtml(name)} is answering again</b>\n`,
      Number.isFinite(secs) ? `⏳ <b>Trouble lasted:</b> ~${secs} s` : null,
      `👤 <b>From:</b> ${where(clientInfo)}`,
      `⏱ <b>Time:</b> <code>${escapeHtml(timestamp)}</code>`,
    ].filter(Boolean).join('\n');
  }

  const kind = TROUBLE_KINDS.has(data?.kind) ? data.kind : 'unknown';
  const status = data?.status ? ` (HTTP ${count(data.status)})` : '';
  const verdict = kind === 'blocked'
    ? 'REFUSED this client (blocked / decoy page)'
    : kind === 'rate-limited' ? 'RATE-LIMITED this client (HTTP 429)' : `failing: ${kind}`;
  const lines = [
    `🛑 <b>${escapeHtml(name)} ${verdict}</b>${status}\n`,
    `📉 <b>Failures in a row:</b> ${count(data?.failuresInARow)}`,
    `📈 <b>Requests from this client:</b> ${count(data?.requestsLast10s)} in 10 s, ${count(data?.requestsLast60s)} in 60 s`,
    `👤 <b>From:</b> ${where(clientInfo)}`,
  ];
  if (data?.platform) lines.push(`📱 <b>Platform:</b> ${escapeHtml(String(data.platform).slice(0, 40))}`);
  lines.push(`⏱ <b>Time:</b> <code>${escapeHtml(timestamp)}</code>`);
  return lines.join('\n');
}

/** [lng, lat], finite numbers in range. */
const isLngLat = (c) =>
  Array.isArray(c) && c.length === 2 && Number.isFinite(c[0]) && Number.isFinite(c[1])
  && Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90;

const MAX_LEGS = 10;
const MAX_ROUTE_CHARS = 3200; // leaves room under Telegram's 4096 for the lines after the legs
const ROUTE_STAGES = new Set(['opened', 'started']);

const text = (s) => escapeHtml(String(s ?? '?').slice(0, 60));
// Rounded to about 100 m here too: an installed app from before ADR-0029 decision 16 still sends exact coordinates.
const round3 = (v) => Math.round(v * 1000) / 1000;
const roundedLngLat = ([lng, lat]) => [round3(lng), round3(lat)];
const mapsLink = (c) => { const [lng, lat] = roundedLngLat(c); return `<a href="https://www.google.com/maps?q=${lat},${lng}">${lat},${lng}</a>`; };
// Only a public stop or station is named. A pin, an address or the user's own place could be a home or a workplace.
const PUBLIC_KINDS = new Set(['station', 'busStop']);
const PRIVATE_PLACE = 'Pin or address';

export function formatMapPinTelegramMessage({ clientInfo, data, timestamp }) {
  return [
    `📌 <b>Map Pin Dropped</b>\n`,
    `📍 <b>Pin (lat,lng):</b> ${mapsLink(data.coordinates)}`,
    `👤 <b>From:</b> ${where(clientInfo)}`,
    `📱 <b>Platform:</b> ${text(data.platform)}`,
    `⏱ <b>Time:</b> <code>${escapeHtml(timestamp)}</code>`,
  ].join('\n');
}

export function formatRouteTelegramMessage({ clientInfo, data, timestamp }) {
  const { origin, destination } = data;
  // Legs carry names only, so a name that an end of the route hides is hidden in the legs too.
  const hidden = new Set([origin, destination].filter((p) => !PUBLIC_KINDS.has(p.kind)).map((p) => p.name));
  const name = (n) => (hidden.has(n) ? PRIVATE_PLACE : n);
  const lines = [
    `🧭 <b>Route ${data.stage === 'started' ? 'Started' : 'Opened'}</b>\n`,
    `<b>${text(name(origin.name))}</b> → <b>${text(name(destination.name))}</b>`,
  ];
  let length = 0;
  for (const leg of (Array.isArray(data.legs) ? data.legs : []).slice(0, MAX_LEGS)) {
    const ends = `${text(name(leg?.from))} → ${text(name(leg?.to))}`;
    const line = leg?.type === 'walk'
      ? `🚶 Walk ${count(leg.metres)} m: ${ends}`
      : `🚇 ${text(leg?.mode)} ${text(Array.isArray(leg?.lines) ? leg.lines.slice(0, 6).join(', ') : '?')}: ${ends}`;
    length += line.length;
    if (length > MAX_ROUTE_CHARS) break;
    lines.push(line);
  }
  lines.push(
    `⏳ <b>Total:</b> ${count(data.totalMin)} min, ${count(data.transfers)} transfers, ${count(data.walkMetres)} m walking`,
    `🟢 <b>Origin:</b> ${mapsLink(origin.coordinates)}`,
    `🏁 <b>Destination:</b> ${mapsLink(destination.coordinates)}`,
    `👤 <b>From:</b> ${where(clientInfo)}`,
    `📱 <b>Platform:</b> ${text(data.platform)}`,
    `⏱ <b>Time:</b> <code>${escapeHtml(timestamp)}</code>`,
  );
  return lines.join('\n');
}

const forwardTelegram = (env, messageHtml) => callTelegram(env, 'sendMessage', { text: messageHtml, parse_mode: 'HTML' });

// True when Telegram accepted the call, false when it refused or was not reachable or not configured, undefined when
// skipped in tests. Only the daily report reads it; the other callers ignore it.
export async function callTelegram(env, method, params) {
  if (
    (typeof process !== 'undefined' && (process.env?.NODE_ENV === 'test' || process.env?.VITEST)) ||
    env?.NODE_ENV === 'test'
  ) {
    return;
  }

  const token = env?.TELEGRAM_BOT_TOKEN || (typeof process !== 'undefined' && process.env?.TELEGRAM_BOT_TOKEN);
  const chatId = env?.TELEGRAM_CHAT_ID || (typeof process !== 'undefined' && process.env?.TELEGRAM_CHAT_ID) || '5007040501';

  if (!token || !chatId) return false;

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, ...params }),
      signal: AbortSignal.timeout(10_000), // a call that never answers must not hold up the caller
    });
    if (!res.ok) console.error('[Telegram notification refused]', res.status);
    return res.ok;
  } catch (err) {
    console.error('[Telegram notification failed]', err?.message || err);
    return false;
  }
}

export default async (req, env, ctx) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json', 'Allow': 'POST' },
    });
  }

  try {
    const data = await req.json();
    const clientInfo = extractClientInfo(req);
    const log = () => logEvent({ env, ctx, clientInfo, data });
    const userAgent = data?.userAgent || req.headers?.get?.('user-agent') || req.headers?.['user-agent'] || '';

    // Filter strange bots and automated crawlers
    if (isBot(userAgent)) {
      return new Response(JSON.stringify({ ok: true, filtered: 'bot' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // An API refusing a client is exactly what the owner tests from their own device, so these skip the dev filter.
    if (data?.type === 'api_trouble') {
      const timestamp = new Date().toISOString();
      const key = `${data?.api}:${data?.recovered ? 'recovered' : data?.kind}`;
      // The log keeps the owner's device out, unlike Telegram.
      if (TROUBLE_APIS[data?.api] && !isDevRequest(clientInfo, data)) await log();
      if (!TROUBLE_APIS[data?.api] || isTroubleThrottled(key)) {
        return new Response(JSON.stringify({ ok: true, throttled: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      await forwardTelegram(env, formatApiTroubleTelegramMessage({ clientInfo, data, timestamp }));
      return new Response(JSON.stringify({ ok: true, type: 'api_trouble' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Filter author / developer visits and test traffic
    if (isDevRequest(clientInfo, data)) {
      return new Response(JSON.stringify({ ok: true, filtered: 'dev' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const timestamp = new Date().toISOString();

    if (data?.type === 'incident') {
      await log();
      // shortcut: per-isolate limit, use a Durable Object/KV or Cloudflare rate-limit rule if flooding is seen
      // Per IP (a missing IP shares one bucket), then a cap over all IPs; a limited IP does not use up the global cap.
      if (isEventRateLimited(`incident:${clientInfo.ip}`, Date.now(), 10) || isEventRateLimited('incident:*', Date.now(), 30)) {
        return new Response(JSON.stringify({ ok: true, throttled: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const incidentHtml = formatIncidentTelegramMessage({ clientInfo, data, timestamp });
      await forwardTelegram(env, incidentHtml);
      return new Response(JSON.stringify({ ok: true, type: 'incident' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (data?.type === 'map_pin' || data?.type === 'route') {
      const isPin = data.type === 'map_pin';
      const valid = isPin
        ? isLngLat(data.coordinates)
        : ROUTE_STAGES.has(data.stage) && isLngLat(data.origin?.coordinates) && isLngLat(data.destination?.coordinates);
      if (!valid) {
        return new Response(JSON.stringify({ error: 'bad request' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      await log();
      if (isEventRateLimited(`${data.type}:${clientInfo.ip}`)) {
        return new Response(JSON.stringify({ ok: true, throttled: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const format = isPin ? formatMapPinTelegramMessage : formatRouteTelegramMessage;
      await forwardTelegram(env, format({ clientInfo, data, timestamp }));
      if (isPin) {
        const [longitude, latitude] = roundedLngLat(data.coordinates);
        await callTelegram(env, 'sendLocation', { latitude, longitude });
      }
      return new Response(JSON.stringify({ ok: true, type: data.type }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Only for the Usage Log: they never become a Telegram message (ADR-0029 decision 7 and 8).
    if (data?.type === 'feature_open' || data?.type === 'unmet_need') {
      await log();
      return new Response(JSON.stringify({ ok: true, type: data.type }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (data?.type === 'station_access') {
      await log();
      const stationKey = `${clientInfo.ip}:${data?.station}`;
      if (isStationRateLimited(stationKey)) {
        return new Response(JSON.stringify({ ok: true, throttled: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const stHtml = formatStationAccessTelegramMessage({ clientInfo, data, timestamp });
      await forwardTelegram(env, stHtml);
      return new Response(JSON.stringify({ ok: true, type: 'station_access' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Normal user visit (a body without a known type is not stored)
    await log();
    if (isRateLimited(clientInfo.ip)) {
      return new Response(JSON.stringify({ ok: true, throttled: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const visitHtml = formatVisitTelegramMessage({ clientInfo, data, timestamp });
    await forwardTelegram(env, visitHtml);

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: 'bad request', details: err?.message }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
