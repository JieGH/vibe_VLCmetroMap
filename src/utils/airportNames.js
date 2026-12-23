// City names for the Flight Board (#307, ADR-0027 decision 18). Aena sends Spanish only, so we keep our own short names by IATA code:
// [en, es, ca]; one entry means all three are the same; two mean ca is the same as es. Cities with several airports keep the airport's name.
// Names are our own wording, not copied from a database. `npm run check:airports` lists airports of the live feed that are missing here.
const T = {
  ACE: ['Lanzarote'], AGP: ['Málaga'], ALG: ['Algiers', 'Argel', 'Alger'], AMS: ['Amsterdam', 'Ámsterdam', 'Amsterdam'],
  BCN: ['Barcelona'], BEG: ['Belgrade', 'Belgrado', 'Belgrad'], BER: ['Berlin', 'Berlín', 'Berlín'], BGY: ['Milan Bergamo', 'Milán Bérgamo', 'Milà Bèrgam'],
  BHX: ['Birmingham'], BIO: ['Bilbao'], BLQ: ['Bologna', 'Bolonia', 'Bolonya'], BOD: ['Bordeaux', 'Burdeos', 'Bordeus'], BRI: ['Bari'],
  BRU: ['Brussels', 'Bruselas', 'Brussel·les'], BSL: ['Basel', 'Basilea'], BUD: ['Budapest'], BVA: ['Paris Beauvais', 'París Beauvais'],
  CAI: ['Cairo', 'El Cairo', 'El Caire'], CDG: ['Paris Charles de Gaulle', 'París Charles de Gaulle'], CGN: ['Cologne', 'Colonia', 'Colònia'],
  CLJ: ['Cluj-Napoca'], CMN: ['Casablanca'], CRL: ['Brussels Charleroi', 'Bruselas Charleroi', 'Brussel·les Charleroi'], CTA: ['Catania', 'Catania', 'Catània'],
  DUB: ['Dublin', 'Dublín'], DUS: ['Düsseldorf'], EIN: ['Eindhoven'], EVN: ['Yerevan', 'Ereván', 'Erevan'],
  FCO: ['Rome Fiumicino', 'Roma Fiumicino'], FEZ: ['Fez', 'Fez', 'Fes'], FKB: ['Karlsruhe/Baden-Baden'], FLR: ['Florence', 'Florencia', 'Florència'],
  FMM: ['Memmingen (Munich)', 'Memmingen (Múnich)', 'Memmingen (Múnic)'], FRA: ['Frankfurt', 'Fráncfort', 'Frankfurt'], GHV: ['Brașov'],
  GRX: ['Granada'], GVA: ['Geneva', 'Ginebra'], HEL: ['Helsinki'], IAS: ['Iași'], IBZ: ['Ibiza', 'Ibiza', 'Eivissa'], IST: ['Istanbul', 'Estambul', 'Istanbul'],
  KAO: ['Kuusamo'], KRK: ['Krakow', 'Cracovia', 'Cracòvia'], KUN: ['Kaunas'], LCG: ['A Coruña', 'A Coruña', 'La Corunya'],
  LGW: ['London Gatwick', 'Londres Gatwick'], LHR: ['London Heathrow', 'Londres Heathrow'], LIS: ['Lisbon', 'Lisboa'], LPA: ['Gran Canaria'],
  LTN: ['London Luton', 'Londres Luton'], LUX: ['Luxembourg', 'Luxemburgo', 'Luxemburg'], LXR: ['Luxor'], LYS: ['Lyon', 'Lyon', 'Lió'],
  MAD: ['Madrid'], MAH: ['Menorca (Mahón)', 'Menorca (Mahón)', 'Menorca (Maó)'], MAN: ['Manchester'], MRS: ['Marseille', 'Marsella'],
  MUC: ['Munich', 'Múnich', 'Múnic'], MXP: ['Milan Malpensa', 'Milán Malpensa', 'Milà Malpensa'], NAP: ['Naples', 'Nápoles', 'Nàpols'], NTE: ['Nantes'],
  NUE: ['Nuremberg', 'Núremberg', 'Nuremberg'], OPO: ['Porto', 'Oporto', 'Porto'], ORY: ['Paris Orly', 'París Orly'], OTP: ['Bucharest', 'Bucarest', 'Bucarest'],
  OVD: ['Asturias', 'Asturias', 'Astúries'], PMI: ['Palma de Mallorca', 'Palma de Mallorca', 'Palma'], PMO: ['Palermo'], POZ: ['Poznań'],
  PSA: ['Pisa'], PSR: ['Pescara'], RAK: ['Marrakech', 'Marrakech', 'Marràqueix'], RMO: ['Chișinău', 'Chisináu', 'Chisinau'], RTM: ['Rotterdam', 'Róterdam', 'Rotterdam'],
  SCQ: ['Santiago de Compostela', 'Santiago de Compostela', 'Santiago de Compostel·la'], SDR: ['Santander'], SOF: ['Sofia', 'Sofía', 'Sofia'], STN: ['London Stansted', 'Londres Stansted'], STR: ['Stuttgart'],
  SVQ: ['Seville', 'Sevilla'], TFN: ['Tenerife North', 'Tenerife Norte', 'Tenerife Nord'], TLS: ['Toulouse', 'Toulouse', 'Tolosa'], TNG: ['Tangier', 'Tánger', 'Tànger'],
  TRN: ['Turin', 'Turín', 'Torí'], TRS: ['Trieste'], TSF: ['Venice Treviso', 'Venecia Treviso', 'Venècia Treviso'], TSR: ['Timișoara'],
  VCE: ['Venice Marco Polo', 'Venecia Marco Polo', 'Venècia Marco Polo'], VIE: ['Vienna', 'Viena'], WAW: ['Warsaw', 'Varsovia', 'Varsòvia'], WRO: ['Wrocław'],
  YUL: ['Montreal'], ZRH: ['Zurich', 'Zúrich', 'Zúric'],
};

export const AIRPORT_CODES = Object.keys(T);
const LANG = { en: 0, es: 1, ca: 2 };
const all = (iata) => { const [en, es = en, ca = es] = T[iata] ?? []; return [en, es, ca]; };

/** Short name of an airport's city in `language` (en, es or ca); Aena's name when the code is not in the table; the code as the last resort. */
export const airportName = (iata, language, aenaName) => (T[iata] ? all(iata)[LANG[language] ?? 0] : aenaName || iata || '');

/** Every name of an airport (and Aena's name), for the search: it finds a city in any language. */
export const airportNames = (iata, aenaName) => [...new Set([...(T[iata] ? all(iata) : []), aenaName].filter(Boolean))];
