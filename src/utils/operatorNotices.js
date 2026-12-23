// Network Status and Operator Notices for the top-bar strip (#293, ADR-0026). Pure: no clock, no network.
// The server sends per network `{ checkedAt, notices }` (notices null = No data); each notice has kind (or null), lines, start, end, texts by language, link.

export const NETWORKS = ['metrovalencia', 'emt', 'metrobus', 'renfe'];
export const NEW_DAYS = 7; // a change is "new" from its start day up to this many Madrid calendar days later
export const STALE_MS = 60 * 60 * 1000;

// A stem must start a word, so "ininterrumpido" (uninterrupted) is not "interrumpido".
const words = (alts) => new RegExp(`(?<!\\p{L})(?:${alts})`, 'giu');
const STRONG = words('suspend|suspensi|suspes|suspés|interrump|interromp|interrupt|interrupci|huelga|vaga(?!\\p{L})|vagues(?!\\p{L})|strikes?(?!\\p{L})|no presta(?:n)? servi');
// "out of service" is a disruption of a line, but only a broken lift when the text is about a lift.
const OUT = words('sin servicio|sense servici|no service|fuera de servicio|fora de servici|out of service');
// Wordings that end a disruption. Future forms ("se restablecerá") are deliberately absent: the service is still cut.
const RESOLVED = words('restablecid|restablert|reanudad|reprès|représ|resumed|normalizad|normalitzat|normalidad|normalitat|back to normal');
// "Servicio normal en el resto" says nothing about the rest of the text, so it ends a notice only when nothing else in it is a change.
const NORMAL_REST = words('(?:servicio|servici|service) normal|normal service');
const ACCESS = words('ascensor|accesibilidad|accessibilitat|accessibility|lift(?!\\p{L})|elevator|escalera mecánica|escales? mecàni|escalator');
// Words of a change win over words of information; neither: the text is a change too (decision 5).
const CHANGE = words('desv|detour|diver[ts]|obras?(?!\\p{L})|obres|works?(?!\\p{L})|roadwork|recorrido|recorregut|routes?(?!\\p{L})|itinerari|parad|cerrad|tancad|closed|closure|trasllad|traslad|moved|relocat|suprim|cort[ea]|tall(?:s|at)?(?!\\p{L})|cut(?!\\p{L})|autob[uú]s|autocar|sustitut|substitut|replacement|alternativ|alternatiu');
const INFO = words('horari|timetable|schedule|tarifa|precio|preu|price|fares?(?!\\p{L})|abono|abonament|bono|pass(?:es)?(?!\\p{L})|ticket|billete|bitllet|tarjeta|targeta|recarga|recàrrega|top-?up|oficina|office|clientes?|customer|ciudadan|ciutadan|aplicaci|app(?!\\p{L})|web(?!\\p{L})|navidad|nadal|christmas|festiv|holiday|dispositivo especial|dispositiu especial|special (?:service|operation)');
// "sin interrupciones", "no se suspende": a negator right before or one word before the trigger.
const NEGATED = /(?<!\p{L})(?:sin|sense|no|ni|cap|without|not)\s+(?:\p{L}+\s+)?$/iu;
// "restablecido tras la huelga": the disruption is only named as past.
const PAST = /(?<!\p{L})(?:tras|después de|després de|after|following)\s+(?:(?:la|el|las|los|els|les|the)\s+)?$/iu;
// A notice about one train ("Tren con salida prevista...", "Tren 12345 suprimido") is information, after an optional "Línea C6." label.
const LABEL = /^\s*#?(?:l[ií]nea|l[ií]nia|line)s?\s+[\w-]+(?:\s*(?:,|y|i|and|e)\s*[\w-]+)*\.\s*/i; // the server cuts the same one from titles
const ONE_TRAIN = /^(?:(?:el|the)\s+)?(?:tren|train)(?!\p{L})/iu;

const field = (texts, f) => Object.values(texts ?? {}).map((t) => t?.[f] ?? '').join('\n');
const says = (re, text, skip = []) => [...text.matchAll(re)].some((m) => !skip.some((s) => s.test(text.slice(0, m.index))));
const judge = (text) => (says(CHANGE, text) ? 'change' : says(INFO, text) ? 'info' : null);

/** 'disruption' | 'change' | 'access' | 'info' | 'resolved'. A source kind of 'disruption' (FGV's incident feed) wins whatever the text says. */
export function noticeKind({ kind, texts }) {
  if (['disruption', 'access', 'info', 'resolved'].includes(kind)) return kind;
  if (kind === 'works') return 'change';
  const titles = field(texts, 'title');
  const bodies = field(texts, 'body');
  const text = `${titles}\n${bodies}`;
  if (Object.values(texts ?? {}).some((t) => ONE_TRAIN.test(((t?.body || t?.title) ?? '').replace(LABEL, '')))) return 'info';
  const access = says(ACCESS, text);
  if (says(STRONG, text, [NEGATED, PAST]) || (!access && says(OUT, text, [NEGATED, PAST]))) return 'disruption';
  if (says(RESOLVED, text, [NEGATED]) || (says(NORMAL_REST, text, [NEGATED]) && !says(CHANGE, text))) return 'resolved';
  if (access) return 'access';
  return judge(titles) ?? judge(bodies) ?? 'change'; // 'incident' (a detour for works) and a kind we cannot read: never hidden
}

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' });
/** The Madrid calendar day of an instant, as YYYY-MM-DD. */
export const madridDay = (ms) => dayFormat.format(ms);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00Z`) - Date.parse(`${a}T00:00Z`)) / 864e5);

const GROUP = { disruption: 0, new: 1, soon: 2, older: 3 };

/** The Network Status of one network: level, number of notices in force, the notices in order and the folded information. */
export function networkStatus(notices, now) {
  if (!Array.isArray(notices)) return { level: 'nodata', count: 0, notices: [], folded: [] };
  const today = madridDay(now);
  const shown = [];
  const folded = [];
  for (const n of notices) {
    const end = n.end ? Date.parse(n.end) : null;
    if (end !== null && end < now) continue; // ended
    const start = n.start ? Date.parse(n.start) : null;
    const kind = noticeKind(n);
    const soon = start !== null && start > now;
    let group;
    if (kind === 'info' || kind === 'resolved') { folded.push({ ...n, kind }); continue; }
    if (soon) group = 'soon';
    else if (kind === 'disruption') group = 'disruption';
    else if (kind === 'change' && start !== null && daysBetween(madridDay(start), today) <= NEW_DAYS) group = 'new';
    else group = 'older';
    shown.push({ ...n, kind, group });
  }
  shown.sort((a, b) => GROUP[a.group] - GROUP[b.group]
    || (a.group === 'soon' ? 1 : -1) * ((Date.parse(a.start) || 0) - (Date.parse(b.start) || 0)));
  const count = shown.filter((n) => n.group !== 'soon').length;
  const level = shown.some((n) => n.group === 'disruption') ? 'disrupted'
    : shown.some((n) => n.group === 'new') ? 'new'
      : count ? 'active' : 'normal';
  return { level, count, notices: shown, folded };
}

/** One network's answer if it can still be used: it has a list and its own check is at most an hour old. */
export const usableEntry = (entry, now) => {
  const at = Date.parse(entry?.checkedAt);
  return Array.isArray(entry?.notices) && at <= now + 60_000 && now - at <= STALE_MS ? entry : null;
};

/** The operators' own hosts; nothing else is shown as a link. */
const HOSTS = ['renfe.com', 'emtvalencia.es', 'metrovalencia.es', 'fgv.es', 'metgovalencia.com'];
export function safeLink(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.password && HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`)) ? u.href : null;
  } catch { return null; }
}

const RENFE = (l) => `https://www.renfe.com/es/${l}/cercanias/cercanias-valencia`;
// The operator's status page; MetroBus has one language.
const OFFICIAL = {
  metrovalencia: { es: 'https://www.metrovalencia.es/es/avisos-e-incidencias/', ca: 'https://www.metrovalencia.es/ca/avisos-i-incidencies/', en: 'https://www.metrovalencia.es/en/service-updates/' },
  emt: { es: 'https://www.emtvalencia.es/wp/estado-del-servicio/', ca: 'https://www.emtvalencia.es/wp/ca/estat-del-servei/', en: 'https://www.emtvalencia.es/wp/en/breaking-news/' },
  metrobus: { es: 'https://metgovalencia.com/avisos-de-lineas/' },
  renfe: { es: RENFE('es'), ca: RENFE('va'), en: RENFE('en') },
};
export const officialLink = (network, language) => OFFICIAL[network][language] ?? OFFICIAL[network].es;

/** The notice's text in the user's language, else Spanish, else any: `lang` says which one it is. */
export function pickText(texts, language) {
  const lang = [language, 'es', ...Object.keys(texts ?? {})].find((l) => texts?.[l]?.title || texts?.[l]?.body);
  return lang ? { lang, title: texts[lang].title ?? '', body: texts[lang].body ?? '' } : null;
}

/** The title always, and what the body adds. When the title is the start of the body (the server cuts it from there),
 *  the rest continues the same sentence instead of repeating it. */
export function splitText({ title, body }) {
  const head = title || body;
  const stem = head.replace(/[\s…]+$/, '');
  if (!body || body === head) return { head, rest: '' };
  const bare = body.replace(LABEL, ''); // the title was cut after the line label, so the label is not part of the continuation
  return { head, rest: bare.startsWith(stem) ? bare.slice(stem.length).replace(/^[\s,;:]+/, '') : body };
}
