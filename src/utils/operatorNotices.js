// Network Status and Operator Notices for the top-bar strip (#293, ADR-0026). Pure: no clock, no network, no browser: the server imports it too.
// The server sends per network `{ checkedAt, notices }` (notices null = No data); each notice has kind (or null), lines, start, end, texts by language, link.

export const NETWORKS = ['metrovalencia', 'emt', 'metrobus', 'renfe', 'airport'];
export const NEW_DAYS = 7; // a change is "new" from its start day up to this many Madrid calendar days later
export const STALE_MS = 60 * 60 * 1000;

// The label "Línea C6." / "#Línia C3." at the start of an operator text. The server cuts the same one from titles (netlify/status-sources/renfe.js).
export const LABEL = /^\s*#?(?:l[ií]nea|l[ií]nia|line)s?\s+[\w-]+(?:(?:\s*,\s*|\s+(?:y|i|and|e)\s+)[\w-]+)*\.\s*/i; // each separator is unambiguous: a loose one takes exponential time

// "Metro abierto hasta las 2:00": the service named as open until an hour is a special timetable; a desk that is, is not.
const OPEN_LATE = '(?:metrovalencia|metro|tranvia|tramvia) (?:(?:estara|permanecera|sera|will|be|stays?|remains?) ){0,3}(?:abiert[oa]s?|abre|abrira|obert[ae]?s?|obre|obrira|opens?) (?:hasta|fins|until|till)(?![a-z])';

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
  // Over at a stop, a Station or a lift (#499). `notYet` in the same clause keeps it current.
  back: 'vuelven? a (?:estar )?(?:en servicio|operativ|funcionar)|(?:torna|tornen) a (?:estar )?(?:en servei|operati|funcionar)|(?:de nuevo|de nou) en serv(?:icio|ei)'
    + '|(?:se|es) (?:recupera|restablece|restableix|reabre|reobre)n? (?:la |las |les |el )?(?:parad|estaci|ascensor)'
    + '|(?:ya|ja) (?:(?:esta|estan|se encuentran?|es troba|ha sido|han sido|ha estat|han estat|queda) )?(?:reparad|reparat|arreglad|arreglat|operativ|operati|en servicio|en servei|en funcionamiento|en funcionament|abiert|obert|funciona)'
    + '|back in service|(?:has|have) been (?:repaired|restored|fixed|reopened)|(?:working|open|operational) again'
    + '|(?:parada|parades|ascensor|estaci|stop |lift|escal)[^,]{0,60}?(?:restablecid|restablert|restablit|restablid)'
    + '|(?:restablecid[ao]s?|restablert[ae]?|restablit|restablida) (?:la |las |les |el )?(?:parada|parades|ascensor)',
  notYet: '(?:no|not|ni|sin|sense|aun|encara|todavia|volvera|sera|seran|estara|estaran|quedara|quede|sea|preve|previst\\w*|pendiente|pendent|debe|will|would|soon|pronto|proximamente|aviat|cuando|quan|when|hasta que|fins que|until|a partir|manana|dema'
    + '|(?:el|this|next) (?:(?:proximo|dia) )?(?:\\d|lunes|martes|miercoles|jueves|viernes|sabado|domingo)|sigue|siguen|continua|segueix|permanece|roman|still|remains?|provisional|trasl?lad\\w*|nueva|nova|ubicaci\\w*)(?![a-z])',
  resolved: 'restablecid|restablecimiento|restablit|restablert|reanudad|reanudaci|repres(?![a-z])|resumed|restored|normalizad|normalitzat|normalidad|normalitat|back to normal|(?:servicio|servei|servici|service) normal|normal service',
  access: 'ascensor|asc(?![a-z])|accesibilidad|accessibilitat|accessibility|lift(?![a-z])|elevator|escal\\w* mecani|escalator',
  // What is not the service: information when one of these is what is broken or suspended (see OTHER).
  thing: 'maquina|expendedor|validador|taquilla|vending|machine|web(?![a-z])|app(?![a-z])|aplicaci|ticket|aseos?(?![a-z])|wi-?fi|aparcamiento|aparcament|parking|cajero|pantalla|oficina|atencion (?:al |a la |presencial)|atencio (?:al |a la |presencial)|venta de|venda de',
  place: 'estaci|station|linea|linia|line(?![a-z])|parada|stop(?![a-z])',
  change: 'stops?(?![a-z])|desv|detour|diver[ts]|obras?(?![a-z])|obres|works?(?![a-z])|roadwork|recorrido|recorregut|routes?(?![a-z])|itinerari|parad|cerrad|cerrar|cierre|tancad|tancament|clos(?:ed|ure|es)|trasllad|traslad|moved|relocat|suprim|cort[ea]|tall(?:s|at)?(?![a-z])|cut(?![a-z])|autobus|autocar|sustitut|substitut|replacement|alternativ|alternatiu',
  info: 'horari|timetable|schedule|tarifa|precio|preu|price|fares?(?![a-z])|abono|abonament|bono|pass(?:es)?(?![a-z])|billete|bitllet|tarjeta|targeta|recarga|recarrega|top-?up|oficina|office|clientes?|customer|ciudadan|ciutadan|navidad|nadal|christmas|festiv|holiday|dispositivo especial|dispositiu especial|special (?:service|operation)'
    + '|servi(?:cio|ci|ei) (?:especial|nocturn|ampliad|ampliat)|night service|extended (?:service|hours)|extends? (?:its |their |the )?(?:opening )?hours|' + OPEN_LATE,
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
  if (R.back.test(c) && !R.notYet.test(c) && !R.shut.test(c)) return 'resolved';
  if (R.stopList.test(c) && !R.change.test(c.replace(/parad\w*/g, ''))) return 'info';
  if (R.change.test(c) && (!lift || R.place.test(c))) return 'change'; // a closed station in a lift notice is a change
  if (lift) return 'access';
  if (ended || R.resolved.test(c)) return 'resolved';
  return R.info.test(c) || R.thing.test(c) ? 'info' : null;
}

// Sentence ends (not after "av.", "P. Pío" or before "Se encuentra fuera de servicio", which needs its subject; "9:20" and "3.5" have no space), line breaks, ";" and " pero / però / but / mientras".
const ABBREVIATION = /(?<![a-z])([a-z]|av|avda|pl|pza|ctra|pg|sr|sra|dr|num|tel|etc|apdo|km|sta|ll)\./g;
export const clauses = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(ABBREVIATION, '$1')
  .split(/(?<![.!?])[.!?]+\s+(?!se encuentra)|[\n;]+| (?:pero|but|mientras|mentre) /).map((c) => c.replace(/\s+/g, ' ').trim()).filter(Boolean);

// The word "Diversion" (ADR-0033 decision 3): a change that says vehicles take another route for now. A new route counts only with what
// makes it passing (works, a closure, "provisional"). A route changed for good or denied is not one, nor a diversion that is over in any
// language; one that will end still runs.
const ROUTE = '(?:recorr(?:ido|egut)s?|itinerari(?:o|os|s)?)';
const DIVERSION = new RegExp('(?<![a-z])(?:desvi[aeo]\\w*|diver(?:ts?|ted|ting|sions?)(?![a-z])|detour\\w*|route (?:changes?|modifications?)'
  // Up to two words between: "modificación temporal del recorrido", not "modifica su denominación e itinerario".
  + `|(?:modific|cambi|canvi|altera)\\w*(?: \\w+){0,2} (?:l')?${ROUTE}`
  + `|${ROUTE} (?:provisional|temporal|alternati|modifica[dt])|(?:provisional|temporary) (?:new )?routes?`
  + `|(?:nuev[oa]s?|nous?|new) (?:${ROUTE}|routes?)(?=.*(?<![a-z])(?:provisional|temporal|temporary|cort[ea]|tall(?![a-z])|obras|obres|works)))`, 'g');
// Over, said before the words: "fin del desvío", "se levanta el desvío", "queda anulado el desvío".
const OVER_BEFORE = /(?<![a-z])(?:(?:fin|fi|final|finalizacion|finalitzacio|end) (?:de|del|dels|of)(?: (?:la|el|los|las|els|les|the))?|(?:finalizado|finalitzat|levanta\w*|aixeca\w*|anulad[oa]s?|anullat|anul·lat)(?: (?:el|los|els))?) $/;
// "Finaliza el desvío" too, unless a day follows: then it is still to come.
const ENDING = /(?<![a-z])(?:finaliza|finalitza|termina|acaba)n? (?:el|els|los) $/;
const A_DAY = /(?<![a-z])(?:(?:el|dia) (?:proximo )?(?:\d|lunes|martes|miercoles|jueves|viernes|sabado|domingo)|manana)/;
// Over, said after them. "Ends on Monday" and "finaliza el lunes" are not.
const OVER_AFTER = /^(?: (?:de |of )?[\w-]+){0,4}? (?:(?:ha|han) (?:finalizado|finalitzat|acabado|acabat)|(?:queda|quedan|queden) (?:anulad|anullat|anul·lat|sin efecto)|(?:has |have )?ended|is over)/;
// Once the works are done, the new route stays.
const FOR_GOOD = /(?<![a-z])(?:definitiv|permanent|(?:tras|despues de|despres de|after|finalizad[ao]s|finalitzades|terminadas|acabadas|acabades) (?:(?:la|las|les|the) )?(?:obras|obres|works))/;
const isDiversion = ({ texts }) => {
  const all = Object.values(texts ?? {}).flatMap((t) => clauses(fullText(t)));
  if (all.some((c) => FOR_GOOD.test(c))) return false;
  const said = all.flatMap((c) => [...c.matchAll(DIVERSION)].map((m) => {
    const before = c.slice(0, m.index);
    const after = c.slice(m.index + m[0].length);
    if (OVER_BEFORE.test(before) || OVER_AFTER.test(after) || (ENDING.test(before) && !A_DAY.test(after))) return 'over';
    return NEGATED.test(before) || PAST.test(before) ? null : 'on';
  }));
  return said.includes('on') && !said.includes('over');
};
const wordKind = (n) => (n.kind === 'change' && isDiversion(n) ? 'diversion' : n.kind);
/** The i18n key of the word for a notice whose `kind` is already worked out. Only the word: a diversion is still a change everywhere else. */
export const noticeWord = (notice) => `serviceStatus.kind.${wordKind(notice)}`;

const RANK = ['info', 'resolved', 'access', 'change', 'disruption'];
// A title the server cut from the body's first sentence says nothing the body does not.
const repeats = (title, body) => { const stem = title.replace(/(?<![\s…])[\s…]+$/, ''); return !!stem && (body.startsWith(stem) || body.replace(LABEL, '').startsWith(stem)); };
/** Everything a notice says in one language, a cut title not twice. */
export const fullText = (t) => (repeats(t?.title ?? '', t?.body ?? '') ? t.body : `${t?.title ?? ''}\n${t?.body ?? ''}`);

// FGV names another platform and nothing else (ADR-0033 decision 9). A whole clause must be this sentence: any other word keeps the disruption.
const WORD = "(?:(?!(?:por|per|debido|causa|due|because|tras|after|despues|despres|con|amb|sin|sense|with|without|no|not|y|i|and|o|solo|nomes|hasta|fins|desde)(?![a-z])|retras|retard|delay|supri|cancel|cort|tall|susp|interr|parad|demor|lent|evacu|limit|averi|reduc)[a-z][a-z'.-]*)";
const NAME = `${WORD}(?: ${WORD}){0,3}`;
const PLATFORM = new RegExp('^(?:(?:por|per|debido a|due to) (?:trabajos|treballs|obras|obres|works?)(?: de (?:reparacion|reparacio|mejora|millora|mantenimiento|manteniment))?(?: (?:en|on) (?:el |l\'|the )?(?:anden|andana|platform))?, )?'
  + `(?:(?:(?:los |els )?(?:trenes|trens|trains|tranvias|tramvies|trams))(?: (?:con destino|amb destinacio|direccion|direccio|hacia|cap a|to|towards) ${NAME})? )?`
  + '(?:circulan|circulen|circularan|run|will run) (?:por|per|on|from) (?:la |el )?(?:via|platform|anden|andana) \\d{1,2}'
  + `(?: (?:en|at) (?:(?:la )?estacion (?:de |del )?|l'estacio (?:de |d')|the )?${NAME})?[.]?$`);
const APOLOGY = /^(?:disculpe[nu] l[ae]s mol[ea]stias?|disculp(?:en|eu) les molesties|lamentamos las molestias|(?:we apologi[sz]e|sorry) for (?:the|any) inconvenience)[.!]?$/;
const onlyPlatform = (texts) => {
  const all = Object.values(texts ?? {}).flatMap((t) => clauses(fullText(t).replace(/[´’]/g, "'")));
  return all.some((c) => PLATFORM.test(c)) && all.every((c) => PLATFORM.test(c) || APOLOGY.test(c));
};

/** 'disruption' | 'change' | 'access' | 'info' | 'resolved'. The source's kind wins when it says disruption, access, info or resolved (FGV's incident feed);
 *  otherwise the most serious clause of the text does, and a text where no clause is recognised is a change (ADR-0026 decision 5), or `fallback`. */
export function noticeKind({ kind, texts }, fallback = 'change') {
  if (['access', 'info', 'resolved'].includes(kind)) return kind;
  if (onlyPlatform(texts)) return 'change'; // also over FGV's own "disruption"
  if (kind === 'disruption') return kind;
  return Object.values(texts ?? {})
    .flatMap((t) => clauses(fullText(t)))
    .map(clauseKind)
    .reduce((top, k) => (RANK.indexOf(k) > RANK.indexOf(top) ? k : top), null) ?? fallback;
}

/** How serious a notice is, to compare two of them. */
export const seriousness = (notice) => RANK.indexOf(noticeKind(notice));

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

const monthOf = (name) => MONTHS.findIndex((names) => names.includes(name));
/** A date without a year is the occurrence nearest to `today`. */
function nearest(day, month, today) {
  const year = new Date(today).getUTCFullYear();
  return [year - 1, year, year + 1].map((y) => Date.UTC(y, month, day)).sort((a, b) => Math.abs(a - today) - Math.abs(b - today))[0];
}
/** `[first, end]` in ms of one match of SPAN, `end` undefined for one night alone; null when it names no month. */
function spanOf([, , day1, name1, day2, name2], today) {
  const month = monthOf(name1 ?? name2);
  if (month < 0) return null;
  const first = nearest(Number(day1), month, today);
  const end = day2 && [0, 1].map((later) => Date.UTC(new Date(first).getUTCFullYear() + later, monthOf(name2 ?? name1), Number(day2))).find((ms) => ms > first);
  return [first, end || undefined];
}
const keysFrom = (first, count) => Array.from({ length: count }, (_, i) => new Date(first + i * DAY_MS).toISOString().slice(0, 10).replaceAll('-', ''));

/** The nights one match of SPAN names, as YYYYMMDD Service Days: from X to the morning of Y is X to Y minus 1, one night alone is X. */
function nightsOf(hit, sentence, today) {
  const [, night, , , day2] = hit;
  if (!day2 && (!night || OPEN_ENDED.test(sentence.slice(0, hit.index)))) return null;
  const span = spanOf(hit, today);
  if (!span) return null;
  const [first, end = first + DAY_MS] = span;
  const nights = (end - first) / DAY_MS;
  return nights <= MAX_NIGHTS ? keysFrom(first, nights) : null;
}

/** A notice's texts as the date and word rules read them: plain a-z, one per language. */
const plainTexts = (notice) => Object.values(notice.texts ?? {}).map((t) => `${t?.title ?? ''}\n${t?.body ?? ''}`
  .normalize('NFD').replace(/[\p{M}·]/gu, '').toLowerCase().replace(/[´’]/g, "'").replace(/[^\S\n]+/g, ' '));

/** The All-night Service a notice announces, `{ days: [YYYYMMDD Service Days], lines }`, or null. Any one language that gives the
 *  dates is enough; a denial in any language wins. A date without a year is the occurrence nearest to `now`. */
export function allNightService(notice, now) {
  const texts = plainTexts(notice);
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

// The hours of a day (ADR-0033 decision 6): a range, or "from" an hour. Any other wording means the whole day.
const CLOCK = '(\\d{1,2})(?:[:.](\\d\\d))?( ?h(?:oras|ores)?(?![a-z]))?';
const HOURS = new RegExp(`(?<![a-z])(?:entre (?:las|les) ${CLOCK} (?:y|i) (?:las|les) ${CLOCK}|a partir (?:de las|de les|de la) ${CLOCK})(?!\\d)`, 'g');
const minutes = (h, m = '0') => (Number(m) < 60 && Number(h) * 60 + Number(m) <= 1440 ? Number(h) * 60 + Number(m) : NaN);

// Hours may belong to something else, and a wrong hour hides a disruption. A sentence of hours alone times the notice; any other sentence
// with hours must itself say the change, with no word that hands them to another thing. No other sentence may say a change without hours,
// except the headline above a sentence of hours alone.
const HOUR_END = /(\d ?(?:h|horas|hores))\.(?=\s|$)/gi; // "14:00 h. Consulta" ends a sentence, although "h." reads as an abbreviation
const FILLER = /(?:aproximadamente|aproximadament|approximately|aprox|[\s.,;:()~-])+/g;
const ELSEWHERE = /(?<![a-z])(?:que|qui|cuando|quan|which|that|when|consult\w*|oficina|abiert\w*|obert\w*|restabl\w*)(?![a-z])/;
// Other times beside the hours we read: another clock time, or "the rest of the day".
const MORE_TIMES = /(?<!\d)\d{1,2}[:.]\d\d(?!\d)|(?<![a-z])(?:todo el dia|tot el dia|all day|jornada)(?![a-z])/;
const saysChange = (s) => ['change', 'disruption'].includes(clauseKind(s));
const isHours = ([, , m1, u1, , m2, u2, h3, m3, u3]) => !!(h3 ? m3 || u3 : m1 || u1 || m2 || u2); // "entre las 2 y las 3 paradas" are not hours

/** `{ from, to }` in minutes after midnight, `to` past 1440 when it is in the next day and null for "from"; null when the text has no hours we read, or several. */
export function noticeHours({ texts }) {
  const found = new Map();
  for (const text of Object.values(texts ?? {})) {
    const sentences = clauses(fullText(text).replace(HOUR_END, '$1\n'));
    if (sentences.some((s) => MORE_TIMES.test(s.replace(HOURS, '')))) return null;
    const hits = sentences.map((s) => [...s.matchAll(HOURS)].filter(isHours));
    if (!hits.some((h) => h.length)) continue;
    let alone = true;
    for (const [i, s] of sentences.entries()) {
      if (!hits[i].length || !s.replace(HOURS, '').replace(FILLER, '')) continue;
      if (!saysChange(s) || ELSEWHERE.test(s)) return null;
      alone = false;
    }
    if (sentences.some((s, i) => !hits[i].length && !(alone && i === 0) && saysChange(s))) return null;
    for (const [, h1, m1, , h2, m2, , h3, m3] of hits.flat()) {
      const from = minutes(h3 ?? h1, h3 ? m3 : m1);
      let to = h3 ? null : minutes(h2, m2);
      if (to !== null && to <= from) to += 1440;
      if (Number.isNaN(from) || Number.isNaN(to)) return null;
      found.set(`${from}-${to}`, { from, to });
    }
  }
  return found.size === 1 ? [...found.values()][0] : null;
}

const clockFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
/** The instant at which Madrid's clock shows `mins` minutes after the start of `day`; past 1440 is the next day. */
function madridTime(day, mins) {
  const wall = Date.parse(`${day}T00:00Z`) + mins * 60_000;
  const shown = new Date(wall).toISOString().slice(0, 16).replace('T', ' ');
  // Madrid is 2 or 1 hours ahead. An hour that the spring change skips has neither: it counts as the winter one.
  return [wall - 72e5, wall - 36e5].find((at) => clockFormat.format(at) === shown) ?? wall - 36e5;
}
const dayBefore = (day) => new Date(Date.parse(`${day}T00:00Z`) - DAY_MS).toISOString().slice(0, 10);

const instant = (s) => { const ms = Date.parse(s); return Number.isNaN(ms) ? null : ms; };
// The operators give a date alone as the last minute of its day; any other time is a real one.
const dayOnly = (end) => clockFormat.format(end).endsWith('23:59');

/** The dates and hours of a notice, for every "in force" question: `start` and `end` in ms or null, and `hours` (noticeHours).
 *  An end before the start is a typing error and is ignored (decision 7): with hours, the notice is then for its start day only. */
export function noticePeriod(notice) {
  const start = instant(notice.start);
  let end = instant(notice.end);
  let hours = noticeHours(notice);
  // "From 22:00" of no known day is the whole day. A disruption always is: its hours may be those of the repair, and a wrong hour would hide it.
  const disrupted = noticeKind(notice) === 'disruption';
  const night = disrupted && hours?.to > 1440 ? hours.to : 0;
  if (disrupted || (start === null && hours?.to === null)) hours = null;
  if (end !== null && start !== null && end < start) end = hours ? madridTime(madridDay(start), 1440) - 1 : null;
  if (night && end !== null && dayOnly(end)) end = madridTime(madridDay(end), night); // it runs into the day after its last
  return { start, end, hours };
}

// A range of hours holds on each of its days, and may run into the day after; "from" an hour holds from then on.
function activeIn({ start, end, hours }, now) {
  const today = madridDay(now);
  if (hours?.to != null) {
    return (end === null || dayOnly(end) || now <= end)
      && [today, dayBefore(today)].some((day) => (start === null || day >= madridDay(start)) && (end === null || day <= madridDay(end))
        && now >= madridTime(day, hours.from) && now <= madridTime(day, hours.to));
  }
  const from = hours ? madridTime(madridDay(start), hours.from) : start;
  return (from === null || now >= from) && (end === null || now <= end);
}

/** Is it in force at `now`? */
export const noticeActive = (notice, now) => activeIn(noticePeriod(notice), now);

// Over: the hours of its last day have passed; without a range of hours, its end has.
export function over({ end, hours }, now) {
  if (end === null) return false;
  if (hours?.to == null) return end < now;
  const last = madridTime(madridDay(end), hours.to);
  return now > (dayOnly(end) ? last : Math.min(last, end));
}
/** 'soon' for one that has not started: its card says "From", not "Since". */
export const soonGroup = (start, now) => (start > now ? 'soon' : null);
// The notice as it is shown: with the dates that are used, so an ignored or unreadable one is not shown.
export const shownAs = (notice, { start, end }) => ({
  ...notice,
  ...(notice.start && start === null && { start: null }),
  ...(notice.end && end !== Date.parse(notice.end) && { end: end && new Date(end).toISOString() }),
});

// Special timetable (ADR-0033, decision 16a): words about other hours or another service, on days the text or the fields give.
const SPECIAL = new RegExp('(?<![a-z])(?:(?:horari(?:o|os|s)?|servi(?:cio|cios|ci|cis|ei|eis)) (?:especial(?:es|s)?|ampliad\\w*|ampliat\\w*|nocturn\\w*)'
  + '|special (?:timetables?|hours|schedules?|service)|(?:extended|night) (?:service|hours)'
  + '|(?:amplia|amplian|ampliara|ampliaran|amplien|adapta|adaptan|adaptara|adaptaran|adapten) (?:l\'|(?:(?:su|sus|el|els|los|seu|seus) ){0,2})(?:horari\\w*|servi\\w*)'
  + '|(?:extends?|adapts?) (?:its |their |the )?(?:opening )?(?:timetables?|hours|schedules?)'
  + `|${OPEN_LATE})`);
// "Servicio a Fira València del 26 de diciembre al 4 de enero. Consulta los horarios."
const SERVICE_TO = /^(?:servicio|servei|servici) (?:a|al) [^.!?\n]{0,60}?(?<![a-z])(?:del|des del|desde el) \d/;
const TIMES_ELSEWHERE = /horari|schedule|timetable/;
// Not the trains: fares, offices, phones, machines, named before the words or as what they are for.
const NOT_SERVICE = `(?:${OTHER_THING}|tarifa|precio|preu|price|fares?(?![a-z])|abono|abonament|bono|billete|bitllet|tarjeta|targeta|recarga|oficina|client|customer|atencion|atencio)`;
const NOT_SERVICE_BEFORE = new RegExp(`(?<![a-z])${NOT_SERVICE}`);
const NOT_SERVICE_AFTER = new RegExp(`^[a-z]* (?:de |d'|del |en |at |on |for |by |a |al )(?:[a-z']+ ){0,2}${NOT_SERVICE}`);
const CALLED_OFF = new RegExp(`${NOT}(?: [a-z']+){0,3} $`);
// Longer or night hours, the only words that take "End of service" off a Metro board. A night hour is before 7, or 24.
const NIGHT_HOUR = '(?:0?[0-6]|24)';
const LONGER = new RegExp('(?<![a-z])(?:(?:horari(?:o|os|s)?|servi(?:cio|cios|ci|cis|ei|eis)) nocturn\\w*|horari(?:o|os|s)? ampli(?:ad|at)\\w*'
  + "|(?:amplia|amplian|ampliara|ampliaran|amplien) (?:l'|(?:(?:su|sus|el|els|los|seu|seus) ){0,2})horari\\w*"
  + '|night (?:service|hours)|extended (?:opening )?hours|extends? (?:its |their |the )?(?:opening )?hours'
  + `|(?:hasta|fins|until|till) (?:(?:a )?(?:las|les) ${NIGHT_HOUR}(?![\\d])|${NIGHT_HOUR}(?:[:.]\\d\\d| ?(?:h(?![a-z])|a\\.?m))))`);
/** Does the hit speak of the trains and buses, and is it not called off? */
const ofService = (hit, sentence) => {
  if (!hit) return false;
  const before = sentence.slice(0, hit.index);
  return !NOT_SERVICE_BEFORE.test(before) && !CALLED_OFF.test(before) && !NOT_SERVICE_AFTER.test(sentence.slice(hit.index + hit[0].length));
};
const saysSpecial = (sentence, text) => ofService(SPECIAL.exec(sentence) ?? (TIMES_ELSEWHERE.test(text) ? SERVICE_TO.exec(sentence) : null), sentence);
// "el 19 de julio", "los días 24, 25 y 31 de diciembre"; a single day after "desde" or "a partir del" is a start, not the days.
const DAY_LIST = new RegExp(`(?<![\\d:.])((?:\\d{1,2}(?:, | (?:y|i|and) (?:(?:el|dia|the) )?)){0,12}\\d{1,2}) (?:de |d'|of )?(${MONTHS.flat().join('|')})(?![a-z])`, 'g');
const STARTS = /(?<![a-z])(?:a partir del?|desde(?: el)?|des del?|from|hasta(?: el)?|until) $/;
const MAX_SPECIAL_DAYS = 62; // shortcut: a longer span is taken for a misread
/** Every day a sentence names, as YYYYMMDD. */
function daysNamed(sentence, today) {
  const days = [];
  const rest = sentence.replace(SPAN, (...args) => {
    if (!args[5]) return args[0]; // no second day: left for the list
    const [first, end] = spanOf(args, today) ?? [];
    if (end && (end - first) / DAY_MS < MAX_SPECIAL_DAYS) days.push(...keysFrom(first, (end - first) / DAY_MS + 1));
    return ' ';
  });
  for (const hit of rest.matchAll(DAY_LIST)) {
    if (STARTS.test(rest.slice(0, hit.index))) continue;
    for (const d of hit[1].match(/\d+/g)) days.push(...keysFrom(nearest(Number(d), monthOf(hit[2]), today), 1));
  }
  return days;
}
/** `{ longer, days }` of the dates in the text, without `days` when only the fields give them, null when the notice announces no special timetable. */
function specialTimetable(notice, now) {
  const texts = plainTexts(notice);
  const sentences = texts.map((t) => t.split(SENTENCE).map((s) => s.trim()).filter(Boolean));
  if (!texts.some((text, i) => sentences[i].some((s) => saysSpecial(s, text)))) return null;
  const today = Date.parse(madridDay(now));
  const longer = sentences.some((list) => list.some((s) => ofService(LONGER.exec(s), s)));
  for (const list of sentences) {
    const days = list.flatMap((s) => daysNamed(s, today));
    if (days.length) return { longer, days };
  }
  return notice.start && notice.end ? { longer } : null;
}

const SERVICE_DAY_STARTS = 4; // as in services/stationTimetable.js, which this file cannot import: plain node reads it too
/** The Service Day of an instant, YYYY-MM-DD, and the minutes since its midnight. */
function serviceDay(ms) {
  const wall = clockFormat.format(ms);
  const [h, m] = [Number(wall.slice(11, 13)), Number(wall.slice(14, 16))];
  const early = h < SERVICE_DAY_STARTS;
  return { day: early ? dayBefore(wall.slice(0, 10)) : wall.slice(0, 10), minutes: (early ? h + 24 : h) * 60 + m };
}

/** The Service Day of an instant, YYYYMMDD. */
export const serviceDayKey = (ms) => serviceDay(ms).day.replaceAll('-', '');

const ALL_NIGHT_FROM_MIN = 18 * 60; // the evening the Live tab starts to say it
const isoDay = (key) => `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6)}`;

/** True while an All-night Service on the Service Days `days` (YYYYMMDD) is what to tell about `now`: from 18:00 of the first until the
 *  first timetabled train of the morning after the last (`firstTrain`, Service Day minutes; unknown ends it with the Service Day). */
export function allNightOn(days, now, firstTrain) {
  const { day, minutes } = serviceDay(now);
  const listed = days.map(isoDay);
  if (listed.includes(day)) return day !== listed[0] || minutes >= ALL_NIGHT_FROM_MIN;
  return listed.includes(dayBefore(day)) && minutes < firstTrain;
}

const ORDER = ['disruption', 'allNight', 'change', 'special', 'access']; // access: only as a notice about the board's own Station (stopNotices.js)

/** Two networks' notices as one list, in the order of a board. */
export const noticesBySeriousness = (list) => [...list].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));

/** The lines of a board: the listed ones and, in a steady order, any other that its live rows show. */
export function withRowLines(listed = [], rows = []) {
  const known = listed.map(String);
  const extra = new Set(rows.map((r) => String(r.line ?? '')).filter((l) => l && !known.includes(l)));
  return [...known, ...[...extra].sort()];
}

/** One board's line notices with those about its own stop, which stand first within their kind. */
export const withStopNotices = (byLine, byStop) => (byStop.length
  ? noticesBySeriousness([...byStop, ...byLine.filter((n) => !byStop.some((s) => s.id === n.id))])
  : byLine);

/** `{ line: 'disruption' | 'change' | 'diversion' }` of what noticesAt says counts now: the Line Mark (ADR-0033, decision 10). One network's
 *  list. 'diversion' has the sign of a change and its own word, when every change of the line is one. */
export function lineMarks(counted) {
  const marks = {};
  for (const n of counted.filter((c) => c.kind === 'disruption' || c.kind === 'change')) {
    const kind = wordKind(n);
    for (const line of n.lines) {
      const had = marks[line];
      if (!had || kind === 'disruption') marks[line] = kind;
      else if (had !== 'disruption' && had !== kind) marks[line] = 'change';
    }
  }
  return marks;
}

/** The notices that count on a board of `lines` of one network, most serious first: on the Service Day `day` (YYYYMMDD), or else at `now`
 *  (ADR-0033, decisions 3, 5, 6, 13 and 16a). The one rule for the Notice Lines, the day dots and the Line Mark.
 *  `anyAge`: the Line Card also lists the older changes. */
export function noticesAt(notices, lines, now, { day, firstTrain, anyAge } = {}) {
  const wanted = lines.map(String);
  if (!wanted.length) return [];
  const today = serviceDay(now).day;
  const shown = day ? isoDay(day) : today;
  const counted = (raw) => {
    if (!raw.lines?.some((l) => wanted.includes(l))) return null;
    const period = noticePeriod(raw);
    if (over(period, now)) return null;
    const n = shownAs(raw, period);
    const night = allNightService(n, now);
    if (night) return (day ? night.days.includes(day) : allNightOn(night.days, now, firstTrain)) ? { ...n, kind: 'allNight', group: 'allnight', days: night.days } : null;
    const kind = noticeKind(n);
    const { start, end } = period;
    const first = start === null ? null : madridDay(start);
    // An end after midnight belongs to the evening's Service Day.
    const last = end === null ? null : dayOnly(end) ? madridDay(end) : serviceDay(end).day;
    const group = soonGroup(start, now);
    if (kind === 'info') {
      // `special`: the server knows it for one, without days (MetroBus, #526). It counts today, for as long as it is listed.
      const special = specialTimetable(n, now) ?? (raw.special && { listed: true });
      const covers = special && (special.listed ? shown === today : special.days ? special.days.includes(shown.replaceAll('-', '')) : shown >= first && shown <= last);
      return covers ? { ...n, kind: 'special', longer: special.longer, group: group ?? 'older' } : null;
    }
    if (kind !== 'disruption' && kind !== 'change') return null;
    const old = kind === 'change' && first !== null && daysBetween(first, shown) > NEW_DAYS;
    if (old && !anyAge) return null;
    if (!day) return activeIn(period, now) ? { ...n, kind, group: old ? 'older' : kind === 'change' ? 'new' : kind } : null;
    if (first === null ? shown !== today : shown < first) return null; // no start: today only
    if (last !== null ? shown > last : kind === 'disruption' && shown > today && shown !== first) return null;
    return { ...n, kind, group: group ?? (kind === 'change' ? 'new' : kind) };
  };
  return (notices ?? []).map(counted).filter(Boolean).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

const GROUP = { disruption: 0, allnight: 1, new: 2, soon: 3, older: 4 };

/** The Network Status of one network: level, number of notices in force, the notices in order and the folded information.
 *  `partial`: one source of the network could not be read, so an empty list is not Normal. */
export function networkStatus(notices, now, partial = false) {
  if (!Array.isArray(notices)) return { level: 'nodata', count: 0, notices: [], folded: [] };
  const today = madridDay(now);
  const shown = [];
  const folded = [];
  for (const raw of notices) {
    const period = noticePeriod(raw);
    const { start, hours } = period;
    if (over(period, now)) continue;
    const n = shownAs(raw, period);
    const kind = noticeKind(n);
    // Outside its hours a disruption or a change is listed with those that start soon: it does not count yet (ADR-0026 decision 3, "in force").
    const soon = (start !== null && start > now) || (hours !== null && ['disruption', 'change'].includes(kind) && !activeIn(period, now));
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
