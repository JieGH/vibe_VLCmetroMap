/**
 * Normalizes text for Valencian/Catalan and Spanish diacritics.
 * Equates all accented and unaccented vowels:
 * a = à, á
 * e = è, é
 * i = í, ï
 * o = ò, ó
 * u = ú, ü
 * c = ç
 * n = ñ
 *
 * Also normalizes punctuation (middle dots, apostrophes, hyphens).
 *
 * @param {string} str
 * @returns {string}
 */
export const normalizeAccents = (str) => {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
};

// Each word of a name is followed by its Spanish or English twin, so a query in either language finds it while typing.
const ALIASES = {
  pl: 'placa pl plaza', placa: 'placa plaza', av: 'avinguda av avenida', avinguda: 'avinguda avenida',
  dr: 'doctor dr', carrer: 'carrer calle', platja: 'platja playa', aeroport: 'aeroport aeropuerto airport',
  espanya: 'espanya espana', estacio: 'estacio estacion', nord: 'nord norte', universitat: 'universitat universidad',
  ajuntament: 'ajuntament ayuntamiento', mercat: 'mercat mercado', 'malva rosa': 'malva rosa malvarrosa',
  sagunt: 'sagunt sagunto', castello: 'castello castellon', alzira: 'alzira alcira', xativa: 'xativa jativa', 'vila real': 'vila real villarreal',
};
const ALIAS_RE = new RegExp(`\\b(${Object.keys(ALIASES).join('|')})\\b\\.?`, 'g');

/**
 * Expands common Valencian transit abbreviations and adds the Spanish or English twin of a word, on cleaned, accent-free text
 * (\b breaks at accented letters). E.g. 'Pl. Espanya' -> 'placa pl plaza espanya espana'
 *
 * @param {string} str
 * @returns {string}
 */
export const expandTransitAliases = (str) => {
  if (!str) return '';
  return cleanSearchText(str).replace(ALIAS_RE, (_, w) => ALIASES[w]);
};

/** A whole name in its other spelling, each known word swapped for its twin: 'Castelló de la Plana' -> 'castellon de la plana'. */
export const twinName = (str) => cleanSearchText(str).replace(ALIAS_RE, (_, w) => ALIASES[w].split(' ').at(-1));

/** Every spelling of a whole name, cleaned: each known word as it is or as one of its twins. */
export const spellings = (name) => cleanSearchText(name).split(ALIAS_RE).reduce((done, part, i) => {
  if (!(i % 2)) return done.map((d) => d + part); // split() puts the known words at the odd places
  const twins = ALIASES[part].split(' ');
  return done.flatMap((d) => [...new Set([part, ...(part.includes(' ') ? twins.slice(-1) : twins)])].map((w) => d + w));
}, ['']);

/**
 * Cleans and normalizes text for search comparison.
 *
 * @param {string} str
 * @returns {string}
 */
export const cleanSearchText = (str) => {
  return normalizeAccents(str)
    .replace(/[·'’/\\_-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Calculates a fuzzy match score between target text and user query.
 * Returns a number > 0 if matched (higher = better rank), or null if no match.
 *
 * @param {string} target - The text being searched (e.g. station name)
 * @param {string} query - The user search input
 * @returns {number | null} Score or null
 */
export const fuzzyScore = (target, query) => {
  if (!target || !query) return null;

  const rawNormTarget = cleanSearchText(target);
  const normQuery = cleanSearchText(query);
  if (!normQuery) return null;

  // Exact match
  if (rawNormTarget === normQuery) return 1000;

  // Prefix match
  if (rawNormTarget.startsWith(normQuery)) {
    return 800 - (rawNormTarget.length - normQuery.length);
  }

  // Handle compact representations (e.g. "leliana" matching "L'Eliana")
  const compactTarget = rawNormTarget.replace(/\s+/g, '');
  const compactQuery = normQuery.replace(/\s+/g, '');
  if (compactTarget.startsWith(compactQuery)) {
    return 750 - (compactTarget.length - compactQuery.length);
  }

  // Word prefix match (e.g. "guimera" matching "Àngel Guimerà")
  const targetWords = rawNormTarget.split(' ');
  for (const word of targetWords) {
    if (word.startsWith(normQuery)) {
      return 650;
    }
  }

  // Check with expanded transit aliases (e.g. "Pl. Espanya" matching "placa")
  const expandedTarget = cleanSearchText(expandTransitAliases(target));
  if (expandedTarget !== rawNormTarget) {
    if (expandedTarget.startsWith(normQuery)) return 620;
    const expandedWords = expandedTarget.split(' ');
    for (const word of expandedWords) {
      if (word.startsWith(normQuery)) return 600;
    }
  }

  // Substring match
  if (rawNormTarget.includes(normQuery)) {
    return 500 - rawNormTarget.indexOf(normQuery);
  }
  if (compactTarget.includes(compactQuery)) {
    return 480;
  }
  if (expandedTarget.includes(normQuery)) {
    return 450;
  }

  // Multi-token match (all query words present in target, e.g. "pobla farnals" -> "La Pobla de Farnals")
  const queryWords = normQuery.split(' ');
  if (queryWords.length > 1 && queryWords.every((qw) => expandedTarget.includes(qw) || compactTarget.includes(qw))) {
    return 400;
  }

  // Subsequence match for queries >= 3 characters (characters appear in order), only for a typo with dropped letters:
  // in a long text it would match nearly anything.
  if (compactQuery.length >= 3 && compactTarget.length <= compactQuery.length + 2) {
    let tIdx = 0;
    let qIdx = 0;
    while (tIdx < compactTarget.length && qIdx < compactQuery.length) {
      if (compactTarget[tIdx] === compactQuery[qIdx]) {
        qIdx++;
      }
      tIdx++;
    }
    if (qIdx === compactQuery.length) {
      return 250 - (compactTarget.length - compactQuery.length);
    }
  }

  return null;
};

/**
 * Searches and ranks an array of items using fuzzy matching.
 *
 * @template T
 * @param {T[]} items - Array of items to filter
 * @param {string} query - User search query
 * @param {(item: T) => string} getText - Extractor for search text
 * @returns {T[]} Sorted matching items
 */
export const searchFuzzy = (items, query, getText) => {
  if (!query || !query.trim()) return [];

  const scored = [];
  for (const item of items) {
    const text = getText(item);
    const score = fuzzyScore(text, query);
    if (score !== null) {
      scored.push({ item, score, textLength: text.length });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.textLength - b.textLength;
  });

  return scored.map((s) => s.item);
};

export default searchFuzzy;
