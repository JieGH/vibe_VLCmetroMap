// True when Telegram accepted the call, false when it refused or was not reachable or not configured, undefined when
// skipped in tests. The daily report and the feedback form act on it; telemetry ignores it.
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
