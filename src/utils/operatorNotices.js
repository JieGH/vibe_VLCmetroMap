// Network Status and Operator Notices for the top-bar strip (#293, ADR-0026). Pure: no clock, no network, no browser: the server imports it too.
// The server sends per network `{ checkedAt, notices }` (notices null = No data); each notice has kind (or null), lines, start, end, texts by language, link.

export const NETWORKS = ['metrovalencia', 'emt', 'metrobus', 'renfe', 'airport'];
export const NEW_DAYS = 7; // a change is "new" from its start day up to this many Madrid calendar days later
export const STALE_MS = 60 * 60 * 1000;

// The label "Línea C6." / "#Línia C3." at the start of an operator text. The server cuts the same one from titles (netlify/status-sources/renfe.js).
export const LABEL = /^\s*#?(?:l[ií]nea|l[ií]nia|line)s?\s+[\w-]+(?:(?:\s*,\s*|\s+(?:y|i|and|e)\s+)[\w-]+)*\.\s*/i; // each separator is unambiguous: a loose one takes exponential time

// A notice is read clause by clause (a clause is a sentence, a line, a part after ";" or "pero"), each clause with the first list it matches,
// most serious first. Texts are compared without accents or case, so every list is written in plain a-z; a stem must start a word
// ("ininterrumpido" is not "interrumpido"). Wordings of a disruption that is over or denied are not in `cut`: see `live`.
const LISTS = {
  cut: 'servicios minimos|serveis minims|cort\\w* de(?:l)? (?:servicio|la circulaci|circulaci)|(?:circulaci\\w*|lin[ei]a) (?:\\w+ ){0,2}(?:cortad|tallad)|(?:trenes|trens) (?:\\w+ ){0,4}(?:suprimid|cancelad|cancellat)|(?:sin|sense) circulaci|(?:servicio|servei|servici) no disponible|suspe[ns]|interr(?:um|om)p|interrupt|interrupci|disrupt|huelga|vagues?(?![a-z])|vaga(?![a-z])|paros?(?![a-z])|aturad|strikes?(?![a-z])|stoppage'
    + '|no circul|no (?:se )?prest\\w* serv(?:i|ei)|no (?:hay|habra|hi ha|hi haura|havera) (?:\\w+ )?(?:servicio|servei|servici|trenes|trens|tren|metros?|buses|autobuses)|no (?:trains?|buses|trams?|metros?)(?![a-z])'
    + '|cancel\\w* (?:(?:el|la|los|las|els|les|the) )?(?:servicio|servei|servici|service)|(?:servicio|servei|servici|service) (?:\\w+ ){0,2}(?:cancelad|cancellat|cancelled|canceled)',
  // "out of service" is a cut of a line, but only a broken lift or a dead ticket machine when the clause is about one.
  out: 'sin servicio|sense servei|sense servici|no service|fuera de servicio|fora de servei|fora de servici|out of service',
  // "no se ha restablecido", "aún no reanudado", "sin restablecer", "not yet restored": still cut. "Se restablecerá" alone is not resolved.
  notRestored: '(?:no|sin|sense|not|ni)(?: \\w+){0,2} (?:restabl|reanud|restor|resum|normaliz|normalitz|repres)',
  ended: 'desconvoc|(?:ha|han) (?:finalizado|finalitzat)|(?:fin|fi|final) de (?:la |el )?(?:huelga|vaga|paro)|(?:strike|huelga|vaga) (?:\\w+ ){0,2}(?:ended|over|finalizad|finalitzad)|called off',
  unaffected: 'no (?:se |es )?(?:vera |veura |sera |va a ser )?afect|not (?:be )?affect|unaffected',
  reopened: 'normalizaci|normalitzaci|normalizad|normalitzad|normalitzat|reapertura|reobertura|servicio habitual|servei habitual', // of a stop or route
  shut: 'salvo|excepto|excepte|except|cortad|tallad|cerrad|tancad|desv|suprim|closed', // still so, in a clause that also says "normalizada"
  resolved: 'restablecid|restablecimiento|restablit|restablert|reanudad|reanudaci|repres(?![a-z])|resumed|restored|normalizad|normalitzat|normalidad|normalitat|back to normal|(?:servicio|servei|servici|service) normal|normal service',
  access: 'ascensor|asc(?![a-z])|accesibilidad|accessibilitat|accessibility|lift(?![a-z])|elevator|escal\\w* mecani|escalator',
  // What is not the service: information when one of these is what is broken or suspended (see OTHER).
  thing: 'maquina|expendedor|validador|taquilla|vending|machine|web(?![a-z])|app(?![a-z])|aplicaci|ticket|aseos?(?![a-z])|wi-?fi|aparcamiento|aparcament|parking|cajero|pantalla|oficina|atencion (?:al |a la |presencial)|atencio (?:al |a la |presencial)|venta de|venda de',
  place: 'estaci|station|linea|linia|line(?![a-z])|parada|stop(?![a-z])',
  change: 'stops?(?![a-z])|desv|detour|diver[ts]|obras?(?![a-z])|obres|works?(?![a-z])|roadwork|recorrido|recorregut|routes?(?![a-z])|itinerari|parad|cerrad|cerrar|cierre|tancad|tancament|clos(?:ed|ure|es)|trasllad|traslad|moved|relocat|suprim|cort[ea]|tall(?:s|at)?(?![a-z])|cut(?![a-z])|autobus|autocar|sustitut|substitut|replacement|alternativ|alternatiu',
  info: 'horari|timetable|schedule|tarifa|precio|preu|price|fares?(?![a-z])|abono|abonament|bono|pass(?:es)?(?![a-z])|billete|bitllet|tarjeta|targeta|recarga|recarrega|top-?up|oficina|office|clientes?|customer|ciudadan|ciutadan|navidad|nadal|christmas|festiv|holiday|dispositivo especial|dispositiu especial|special (?:service|operation)',
  oneTrain: '^(?:(?:el|the) )?(?:tren|train)(?![a-z])', // a clause about one train ("Tren 12345 suprimido") is information
  thisTrain: '^(?:(?:el|the) )?(?:tren|train) (?:\\d{3}|con salida|amb eixida)', // named by its number or time: also when it "no circula"
  whole: 'linea|linia|line(?![a-z])|servicio|servei|servici|circulaci|huelga|vaga(?![a-z])|strike', // unless the clause is about the line, the service or a strike as well
  stopList: '^(?:(?:las|les|the) )?(?:paradas|stops)(?![a-z]) (?:de|en|del|in|of)(?![a-z])', // "Paradas en el entorno de…": a list, unless another word of `change` is in it
  oneStop: '^(?:(?:la|las|les|the) )?(?:parad|stop)', // EMT: "La parada 680 está fuera de servicio" is a closed stop, not a cut
};
// A list that starts with ^ is about the start of the clause; the others match where a word starts.
const R = Object.fromEntries(Object.entries(LISTS).map(([k, v]) => [k, new RegExp(v.startsWith('^') ? v : `(?<![a-z])(?:${v})`)]));
// "sin interrupciones", "no se ha suspendido": a negator up to two words before the trigger. "tras la huelga": only named as past.
const NEGATED = /(?<![a-z])(?:sin|sense|no|ni|cap|without|not) (?:\w+ ){0,2}$/;
const PAST = /(?<![a-z])(?:tras|despues de|despres de|after|following|finalizado|finalitzat|fin de|fi de) (?:(?:la|el|las|los|els|les|the) )?$/;
// "Oficina suspendida", "web fuera de servicio": the thing is named before the trigger. "Línea 5 sin servicio, consulta la app" is a cut.
const OTHER = new RegExp(`(?<![a-z])(?:${LISTS.thing})[^,:]*$`);
const STRIKE = /(?<![a-z])(?:huelga|vagues|vaga|paros?|strikes?)(?![a-z])/g;
const EACH = { cut: new RegExp(R.cut.source, 'g'), out: new RegExp(R.out.source, 'g') };
const live = (key, c) => [...c.matchAll(EACH[key])].some((m) => ![NEGATED, PAST, OTHER].some((no) => no.test(c.slice(0, m.index))));

/** The kind one clause says, or null when no list knows it. */
function clauseKind(c) {
  const lift = R.access.test(c);
  const ended = R.ended.test(c);
  if (R.thisTrain.test(c) && !R.whole.test(c)) return 'info';
  const cut = live('cut', ended ? c.replace(STRIKE, '') : c) || (!lift && !R.oneStop.test(c) && live('out', c));
  if (R.notRestored.test(c) || (cut && !R.unaffected.test(c))) return 'disruption';
  if (R.oneTrain.test(c)) return 'info';
  if (R.reopened.test(c) && !R.shut.test(c)) return 'resolved';
  if (R.stopList.test(c) && !R.change.test(c.replace(/parad\w*/g, ''))) return 'info';
  if (R.change.test(c) && (!lift || R.place.test(c))) return 'change'; // a closed station in a lift notice is a change
  if (lift) return 'access';
  if (ended || R.resolved.test(c)) return 'resolved';
  return R.info.test(c) || R.thing.test(c) ? 'info' : null;
}

// Sentence ends (not after "av.", "P. Pío" or before "Se encuentra fuera de servicio", which needs its subject; "9:20" and "3.5" have no space), line breaks, ";" and " pero / però / but / mientras".
const ABBREVIATION = /(?<![a-z])([a-z]|av|avda|pl|pza|ctra|pg|sr|sra|dr|num|tel|etc|apdo|km|sta)\./g;
const clauses = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(ABBREVIATION, '$1')
  .split(/(?<![.!?])[.!?]+\s+(?!se encuentra)|[\n;]+| (?:pero|but|mientras|mentre) /).map((c) => c.replace(/\s+/g, ' ').trim()).filter(Boolean);

const RANK = ['info', 'resolved', 'access', 'change', 'disruption'];
// A title the server cut from the body's first sentence says nothing the body does not.
const repeats = (title, body) => { const stem = title.replace(/(?<![\s…])[\s…]+$/, ''); return !!stem && (body.startsWith(stem) || body.replace(LABEL, '').startsWith(stem)); };

/** 'disruption' | 'change' | 'access' | 'info' | 'resolved'. The source's kind wins when it says disruption, access, info or resolved (FGV's incident feed);
 *  otherwise the most serious clause of the text does, and a text where no clause is recognised is a change (ADR-0026 decision 5), or `fallback`. */
export function noticeKind({ kind, texts }, fallback = 'change') {
  if (['disruption', 'access', 'info', 'resolved'].includes(kind)) return kind;
  return Object.values(texts ?? {})
    .flatMap((t) => clauses(repeats(t?.title ?? '', t?.body ?? '') ? t.body : `${t?.title ?? ''}\n${t?.body ?? ''}`))
    .map(clauseKind)
    .reduce((top, k) => (RANK.indexOf(k) > RANK.indexOf(top) ? k : top), null) ?? fallback;
}

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' });
/** The Madrid calendar day of an instant, as YYYY-MM-DD. */
export const madridDay = (ms) => dayFormat.format(ms);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00Z`) - Date.parse(`${a}T00:00Z`)) / 864e5);

// All-night Service (ADR-0033, decisions 13 to 16), read from the same plain a-z text as the lists above.
// What says that trains run all night. "24 hours" counts only next to the service: a phone line open 24 hours does not.
const ALL_NIGHT = '(?:servi(?:cio|ci|ei) (?:ininterrump\\w*|ininterromp\\w*)|non-?stop service|toda la noche|tota la nit|all night'
  + '|(?:circul\\w*|servicio|servei|servici) (?:las |les )?24 (?:horas|hores)|(?:run|runs|running|operat\\w*) (?:for )?24 hours|24-hour service)';
const HERE = new RegExp(ALL_NIGHT);
const NOT = '(?<![a-z])(?:no|not|sin|sense|without|cancel\\w*|suspe\\w*|anul\\w*)(?![a-z])';
// After the words only what calls them off counts: "sin transbordos" and "no te preocupes" do not.
const OFF = '(?<![a-z])(?:cancel\\w*|suspe\\w*|anul\\w*|sin efecto|sense efecte'
  + "|(?:no|not) (?:(?:se|es|sera|va|a|be) ){0,3}(?:s')?(?:prest|ofrec|ofer|ofir|realiz|habra|hi haura|havera|tendra|tindra|estara|funcion|circul|run|operat|provid|offer|availab|tak|disponib))";
const DENIED = new RegExp(`${NOT}(?: [a-z']+){0,3} ${ALL_NIGHT}|${ALL_NIGHT}[^.!?\\n]{0,300}?${OFF}`);
// A phone line, a machine or a desk open 24 hours is not the trains, when it is named before the words or right after them.
const OTHER_THING = `(?:${LISTS.thing}|atencion telefonica|atencio telefonica|telefon|telephone|phone)`;
const NOT_TRAINS = new RegExp(`(?<![a-z])${OTHER_THING}`);
const FOR_OTHER = new RegExp(`${ALL_NIGHT} (?:de|d'|en|at|on|for|by) ?(?:[a-z']+ ){0,2}${OTHER_THING}`);
// "All night" alone may be about works or a closed station: it counts only where something runs.
const ONLY_NIGHT = /toda la noche|tota la nit|all night/;
const RUNS = /(?<![a-z])(?:circul|metro|servi|tren|tranvi|trams?|trains?|run|operat|durante|durant|during|throughout)/;
const SHUT = /(?<![a-z])(?:cerrad|cierre|tancad|tancament|clos(?:ed|ure)|obras|obres|works|fuera de servicio|fora de serve?i|out of service|sin servicio|sense servei)/;

// The lookbehind here and in the two below lets a run of dots or spaces be tried from its start only, not from each of its characters.
const SENTENCE = /(?<![.!?…])[.!?…]+(?:\s|$)|\n/;
const MONTHS = ['enero|gener|january', 'febrero|febrer|february', 'marzo|marc|march', 'abril|april', 'mayo|maig|may', 'junio|juny|june',
  'julio|juliol|july', 'agosto|agost|august', 'septiembre|setembre|september', 'octubre|october', 'noviembre|novembre|november', 'diciembre|desembre|december'].map((m) => m.split('|'));
const DATE = `(?:(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo|dilluns|dimarts|dimecres|dijous|divendres|dissabte|diumenge|monday|tuesday|wednesday|thursday|friday|saturday|sunday),? )?(\\d{1,2})(?:st|nd|rd|th)?(?![\\d:])(?: (?:de |d'|of )?(${MONTHS.flat().join('|')}))?`;
const MORNING = `(?:(?:manana|matinada|mati|madrugada|morning) (?:del?|of)(?: the)? )?`;
// "noche del X [al Y]", "del X al Y", "entre el X y el Y", "desde el X hasta la madrugada del Y".
const SPAN = new RegExp(`(?<![a-z])(?:((?:noche|nit|night|evening) (?:del?|of))|del|desde(?: el)?|des del?|entre(?: el| els)?|from|between)(?: the)? (?:l')?${DATE}`
  + `(?: (?:al|hasta|fins(?: al)?|a|y|i|to|until|and) (?:(?:el|la|the) )?${MORNING}(?:l')?${DATE})?`, 'g');
const OPEN_ENDED = /(?:desde|des de|from)(?: la| the)? $/;
const DAY_MS = 864e5;
const MAX_NIGHTS = 10; // shortcut: a longer span is taken for a misread; raise it if an operator announces one

/** The nights one match of SPAN names, as YYYYMMDD Service Days: from X to the morning of Y is X to Y minus 1, one night alone is X. */
function nightsOf(hit, sentence, today) {
  const [, night, day1, name1, day2, name2] = hit;
  if (!day2 && (!night || OPEN_ENDED.test(sentence.slice(0, hit.index)))) return null;
  const monthOf = (name) => MONTHS.findIndex((names) => names.includes(name));
  const month = monthOf(name1 ?? name2);
  if (month < 0) return null;
  const year = new Date(today).getUTCFullYear();
  const [first] = [year - 1, year, year + 1].map((y) => Date.UTC(y, month, Number(day1))).sort((a, b) => Math.abs(a - today) - Math.abs(b - today));
  const end = day2 ? [0, 1].map((later) => Date.UTC(new Date(first).getUTCFullYear() + later, monthOf(name2 ?? name1), Number(day2))).find((ms) => ms > first) : first + DAY_MS;
  const nights = (end - first) / DAY_MS;
  return nights <= MAX_NIGHTS ? Array.from({ length: nights }, (_, i) => new Date(first + i * DAY_MS).toISOString().slice(0, 10).replaceAll('-', '')) : null;
}

/** The All-night Service a notice announces, `{ days: [YYYYMMDD Service Days], lines }`, or null. Any one language that gives the
 *  dates is enough; a denial in any language wins. A date without a year is the occurrence nearest to `now`. */
export function allNightService(notice, now) {
  const texts = Object.values(notice.texts ?? {}).map((t) => `${t?.title ?? ''}\n${t?.body ?? ''}`
    .normalize('NFD').replace(/[\p{M}·]/gu, '').toLowerCase().replace(/[´’]/g, "'").replace(/[^\S\n]+/g, ' '));
  if (!texts.some((t) => HERE.test(t)) || texts.some((t) => DENIED.test(t)) || ['disruption', 'access'].includes(noticeKind(notice))) return null;
  const today = Date.parse(madridDay(now));
  const tells = (s) => HERE.test(s) && !SHUT.test(s) && !NOT_TRAINS.test(s.slice(0, s.search(HERE))) && !FOR_OTHER.test(s) && !(ONLY_NIGHT.test(s) && !RUNS.test(s));
  for (const text of texts) {
    const sentences = text.split(SENTENCE).map((s) => s.trim()).filter(Boolean);
    for (let i = 0; i < sentences.length; i += 1) {
      if (!tells(sentences[i])) continue;
      let sentence = sentences[i];
      let hits = [...sentence.matchAll(SPAN)];
      // "Servicio ininterrumpido en Fallas. Del 15 al 20 de marzo.": the very next sentence, when it opens with the dates.
      if (!hits.length) {
        sentence = sentences[i + 1] ?? '';
        hits = SHUT.test(sentence) ? [] : [...sentence.matchAll(SPAN)].filter((h) => h.index === 0);
      }
      for (const hit of hits) {
        const days = nightsOf(hit, sentence, today);
        if (days) return { days, lines: notice.lines ?? [] };
      }
    }
  }
  return null;
}

/** Every All-night Service still listed that names one of `lines`, each with its notice ready for the card. */
export function allNightsAt(notices, lines, now) {
  return (notices ?? []).flatMap((n) => {
    if ((n.end && Date.parse(n.end) < now) || !n.lines?.some((l) => lines.includes(l))) return [];
    const night = allNightService(n, now);
    return night ? [{ ...night, notice: { ...n, kind: 'allNight', group: 'allnight' } }] : [];
  });
}

const GROUP = { disruption: 0, allnight: 1, new: 2, soon: 3, older: 4 };

/** The Network Status of one network: level, number of notices in force, the notices in order and the folded information.
 *  `partial`: one source of the network could not be read, so an empty list is not Normal. */
export function networkStatus(notices, now, partial = false) {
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
    if (allNightService(n, now)) { shown.push({ ...n, kind: 'allNight', group: 'allnight' }); continue; } // good news: listed, never counted
    if (kind === 'info' || kind === 'resolved') { folded.push({ ...n, kind }); continue; }
    if (soon) group = 'soon';
    else if (kind === 'disruption') group = 'disruption';
    else if (kind === 'change' && start !== null && daysBetween(madridDay(start), today) <= NEW_DAYS) group = 'new';
    else group = 'older';
    shown.push({ ...n, kind, group });
  }
  shown.sort((a, b) => GROUP[a.group] - GROUP[b.group]
    || (a.group === 'soon' ? 1 : -1) * ((Date.parse(a.start) || 0) - (Date.parse(b.start) || 0)));
  const count = shown.filter((n) => n.group !== 'soon' && n.group !== 'allnight').length;
  const level = shown.some((n) => n.group === 'disruption') ? 'disrupted'
    : shown.some((n) => n.group === 'new') ? 'new'
      : count ? 'active' : partial ? 'nodata' : 'normal';
  return { level, count, notices: shown, folded };
}

/** One network's answer if it can still be used: it has a list and its own check is at most an hour old. */
export const usableEntry = (entry, now) => {
  const at = Date.parse(entry?.checkedAt);
  return Array.isArray(entry?.notices) && at <= now + 60_000 && now - at <= STALE_MS ? entry : null;
};

/** The operators' own hosts; nothing else is shown as a link. */
const HOSTS = ['renfe.com', 'emtvalencia.es', 'metrovalencia.es', 'fgv.es', 'metgovalencia.com', 'aena.es'];
export function safeLink(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.password && HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`)) ? u.href : null;
  } catch { return null; }
}

// The operator's status page; MetroBus and Renfe have one language (Renfe's page is 404 in en and va). Metrovalencia's home page is the one that shows incidents.
const OFFICIAL = {
  metrovalencia: { es: 'https://www.metrovalencia.es/es/', ca: 'https://www.metrovalencia.es/ca/', en: 'https://www.metrovalencia.es/en/' },
  emt: { es: 'https://www.emtvalencia.es/wp/estado-del-servicio/', ca: 'https://www.emtvalencia.es/wp/ca/estat-del-servei/', en: 'https://www.emtvalencia.es/wp/en/breaking-news/' },
  metrobus: { es: 'https://metgovalencia.com/avisos-de-lineas/' },
  renfe: { es: 'https://grupo.renfe.com/es/es/sala-de-prensa/avisos' },
  airport: { es: 'https://www.aena.es/es/valencia.html', ca: 'https://www.aena.es/va/valencia.html', en: 'https://www.aena.es/en/valencia.html' },
};
export const officialLink = (network, language) => OFFICIAL[network][language] ?? OFFICIAL[network].es;

/** The notice's text in the user's language, else Spanish, else any: `lang` says which one it is. `link` is that language's own page, when it has one. */
export function pickText(texts, language) {
  const lang = [language, 'es', ...Object.keys(texts ?? {})].find((l) => texts?.[l]?.title || texts?.[l]?.body);
  return lang ? { lang, title: texts[lang].title ?? '', body: texts[lang].body ?? '', link: texts[lang].link } : null;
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
