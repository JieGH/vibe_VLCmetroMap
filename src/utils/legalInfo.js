// Copyright, licensing, and third-party legal metadata for Metro Valencia.
// In accordance with App Store release preparation, client-facing surfaces
// display full legal provenance and third-party attributions without exposing
// raw internal developer repository URLs.

export const APP_LEGAL_INFO = {
  name: 'Xarxa',
  subtitle: 'Real-Time Transit Tracker',
  author: 'Jie',
  year: '2026',
  copyright: '© 2026 Jie',
  licenseSpdx: 'LicenseRef-Xarxa-All-Rights-Reserved',
  licenseName: 'All Rights Reserved (source-available)',
  licenseSummary:
    'All rights reserved. You may use the official app as published. The source code is viewable, but you may not copy, modify, or distribute this application or its code, commercially or non-commercially, without prior written permission from the author.',
  disclaimer:
    'This software is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.',
  attributions: {
    operator: {
      title: 'Metrovalencia / FGV',
      text: 'Metrovalencia is a registered brand of Ferrocarrils de la Generalitat Valenciana (FGV). Network lines, line designations, brand colors, and scheduled timetables are the property of FGV. This independent application is not affiliated with, maintained by, or endorsed by FGV.',
    },
    arrivals: {
      title: 'Real-Time Arrivals',
      text: 'Live arrival predictions come from the real-time feed of Ferrocarrils de la Generalitat Valenciana (FGV), operator of Metrovalencia. Countdowns and train positions are estimated by this app from those predictions.',
    },
    notices: {
      title: 'Service notices',
      text: 'Service notices come from FGV (its incident feed), Metrovalencia (its home page and notices page), EMT València (its status page), Met Go (MetroBus notices), Renfe (Cercanías alerts and notice pages) and Aena (the notices on the airport page). The texts belong to each operator and are shown as published, not translated.',
    },
    flights: {
      title: "Flights",
      text: "The flight board shows the departures and arrivals of Valencia Airport as Aena publishes them. The flights belong to Aena and the times are not official: check with your airline or on Aena's page. This independent application is not affiliated with Aena.",
    },
    airlineLogos: {
      title: "Airline logos",
      text: "The airline logos on the flight board are trademarks of their airlines. They come from the public image server of Google Flights and are stored in the app, so your device does not contact Google to show them.",
    },
    osm: {
      title: 'OpenStreetMap Contributors',
      text: 'Street basemap, railway track geometry and landmark names and locations © OpenStreetMap contributors, licensed under the Open Database License (ODbL).',
    },
    protomaps: {
      title: 'Protomaps Vector Tiles',
      text: 'Offline vector basemap extracts powered by Protomaps PMTiles technology.',
    },
    maplibre: {
      title: 'MapLibre GL JS',
      text: 'Interactive web and vector map rendering powered by the open-source MapLibre GL engine (BSD 3-Clause License).',
    },
    overpass: {
      title: 'Overpass',
      text: 'Overpass typeface, Copyright 2021 The Overpass Project Authors, used under the SIL Open Font License, Version 1.1.',
    },
  },
  privacy: {
    title: 'Privacy & Device Data',
    points: [
      "Only if you allow it when the app first asks, and for as long as the switch below stays on, the app sends usage events to the developer: visits; the stations, stops, lines and trains you open; the features you use, such as search, locate and the Flight Board; routes you open or start; and pins you drop, rounded to about 100 m. It also sends errors, and a note when a search or journey finds nothing, never the text you typed.",
      "These go to the developer's private Telegram chat and to a Usage Log on Cloudflare servers in the EU. The log deletes events after 90 days; Telegram does not delete messages automatically. A random Session id, kept only in memory, links the events of one visit; it ends after 30 minutes without use or when you close the app.",
      'The log has no IP address, email, exact position, address or search text. Telegram gets no IP address or exact position either, but shows your approximate location (city, region, country) and device details. Our server sees your IP address, as with any connection, and does not store it in the log.',
      'Feedback you send is stored as you wrote it, in both places. If you give an email, it goes to Telegram only.',
      'When you type in a search field, the text you type is sent from your device to the CartoCiudad geocoder (cartociudad.es) to find addresses. Its server can see your IP address.',
      'The app asks the city of València\'s bus position service (geoportal.valencia.es) for the buses of one line, every 30 seconds while a journey shows the bus you are waiting for. The request names the line, never your location. Its server can see your IP address.',
      "The app asks Xarxa's own server (xarxa.net) for the service status of the networks when it opens, when you return to it and every 5 minutes while it is on screen. The request carries no location, account or other identifier of you; the server can see your IP address. Our server reads the notices from FGV, Metrovalencia, EMT València, Met Go, Renfe and the airport page at aena.es, so those operators see our server and not you.",
      "The flight board asks Xarxa's own server (xarxa.net) for the flights of Valencia Airport, and our server asks Aena (aena.es). Your device does not contact Aena to show the board, so Aena does not get your IP address from us. Only if you open the link to Aena's page does your browser go there. The request carries no location, account or other identifier of you; our server can see your IP address. The times are not official.",
      'No accounts, ads or cookies.',
    ],
  },
  privacyAndroid: 'To offer updates, the app asks GitHub for the newest version at most once a day, and when you tap Check for updates. The request contains no personal data, but GitHub can see your IP address.',
};

// Spanish (Spain) translation of the same legal metadata, mirroring
// APP_LEGAL_INFO's shape exactly so AboutModal can pick either by language.
export const APP_LEGAL_INFO_ES = {
  name: 'Xarxa',
  subtitle: 'Seguimiento en tiempo real',
  author: 'Jie',
  year: '2026',
  copyright: '© 2026 Jie',
  licenseSpdx: 'LicenseRef-Xarxa-All-Rights-Reserved',
  licenseName: 'Todos los derechos reservados (código disponible)',
  licenseSummary:
    'Todos los derechos reservados. Puedes usar la app oficial tal como se publica. El código fuente es visible, pero no puedes copiar, modificar ni distribuir esta aplicación ni su código, ni con fines comerciales ni no comerciales, sin permiso previo y por escrito del autor.',
  disclaimer:
    'Este software se distribuye "TAL CUAL", SIN GARANTÍAS NI CONDICIONES DE NINGÚN TIPO, ni expresas ni implícitas.',
  attributions: {
    operator: {
      title: 'Metrovalencia / FGV',
      text: 'Metrovalencia es una marca registrada de Ferrocarrils de la Generalitat Valenciana (FGV). Las líneas de la red, sus denominaciones, los colores de marca y los horarios programados son propiedad de FGV. Esta aplicación independiente no está afiliada, mantenida ni respaldada por FGV.',
    },
    arrivals: {
      title: 'Llegadas en tiempo real',
      text: 'Las predicciones de llegada en directo proceden del servicio en tiempo real de Ferrocarrils de la Generalitat Valenciana (FGV), operadora de Metrovalencia. Las cuentas atrás y las posiciones de los trenes las estima esta aplicación a partir de esas predicciones.',
    },
    notices: {
      title: 'Avisos de servicio',
      text: 'Los avisos de servicio proceden de FGV (su feed de incidencias), Metrovalencia (su página de inicio y su página de avisos), EMT València (su página de estado del servicio), Met Go (avisos de MetroBus), Renfe (alertas de Cercanías y páginas de avisos) y Aena (los avisos de la página del aeropuerto). Los textos son de cada operador y se muestran tal como los publica, sin traducir.',
    },
    flights: {
      title: "Vuelos",
      text: "El panel de vuelos muestra las salidas y llegadas del Aeropuerto de València tal como las publica Aena. Los vuelos son de Aena y las horas no son oficiales: consúltalas con tu aerolínea o en la página de Aena. Esta aplicación independiente no está afiliada a Aena.",
    },
    airlineLogos: {
      title: "Logotipos de aerolíneas",
      text: "Los logotipos de las aerolíneas del panel de vuelos son marcas de sus aerolíneas. Vienen del servidor público de imágenes de Google Flights y están guardados en la app, así que tu dispositivo no contacta con Google para mostrarlos.",
    },
    osm: {
      title: 'Colaboradores de OpenStreetMap',
      text: 'El mapa base de calles, la geometría de las vías y los nombres y ubicaciones de los lugares © colaboradores de OpenStreetMap, con licencia Open Database License (ODbL).',
    },
    protomaps: {
      title: 'Mosaicos vectoriales de Protomaps',
      text: 'Extractos de mapa base vectorial sin conexión impulsados por la tecnología PMTiles de Protomaps.',
    },
    maplibre: {
      title: 'MapLibre GL JS',
      text: 'Renderizado de mapas web y vectoriales interactivos impulsado por el motor de código abierto MapLibre GL (licencia BSD de 3 cláusulas).',
    },
    overpass: {
      title: 'Overpass',
      text: 'Tipografía Overpass, Copyright 2021 The Overpass Project Authors, usada bajo la SIL Open Font License, Version 1.1.',
    },
  },
  privacy: {
    title: 'Privacidad y datos del dispositivo',
    points: [
      "Solo si lo permites cuando la app te lo pregunta por primera vez, y mientras el interruptor de abajo siga activado, la app envía al desarrollador eventos de uso: visitas; las estaciones, paradas, líneas y trenes que abres; las funciones que usas, como buscar, localizarte y el panel de vuelos; las rutas que abres o inicias; y los marcadores que pones en el mapa, redondeados a unos 100 m. También envía errores y un aviso cuando una búsqueda o un trayecto no da resultado, nunca el texto que escribiste.",
      "Van al chat privado del desarrollador en Telegram y a un Registro de uso en servidores de Cloudflare en la UE. El registro borra los eventos a los 90 días; Telegram no borra los mensajes automáticamente. Un identificador de sesión aleatorio, que solo se guarda en memoria, une los eventos de una visita; termina tras 30 minutos sin uso o al cerrar la app.",
      'El registro no tiene dirección IP, correo, posición exacta, dirección postal ni texto de búsqueda. Telegram tampoco recibe la dirección IP ni posiciones exactas, pero muestra tu ubicación aproximada (ciudad, región, país) y datos del dispositivo. Nuestro servidor ve tu dirección IP, como en cualquier conexión, y no la guarda en el registro.',
      'Los comentarios que envías se guardan tal como los escribes, en los dos sitios. Si indicas un correo, llega solo a Telegram.',
      'Cuando escribes en un buscador, el texto que escribes se envía desde tu dispositivo al geocodificador de CartoCiudad (cartociudad.es) para encontrar direcciones. Su servidor puede ver tu dirección IP.',
      'La app pide al servicio de posición de autobuses del Ayuntamiento de València (geoportal.valencia.es) los autobuses de una línea, cada 30 segundos mientras un trayecto muestra el autobús que esperas. La petición nombra la línea, nunca tu ubicación. Su servidor puede ver tu dirección IP.',
      'La app pide al servidor propio de Xarxa (xarxa.net) el estado del servicio de las redes cuando se abre, cuando vuelves a ella y cada 5 minutos mientras está en pantalla. La petición no lleva tu ubicación, ninguna cuenta ni otro identificador tuyo; el servidor puede ver tu dirección IP. Nuestro servidor lee los avisos de FGV, Metrovalencia, EMT València, Met Go, Renfe y la página del aeropuerto en aena.es, así que esos operadores ven nuestro servidor y no a ti.',
      "El panel de vuelos pide al servidor propio de Xarxa (xarxa.net) los vuelos del Aeropuerto de València, y nuestro servidor se los pide a Aena (aena.es). Tu dispositivo no contacta con Aena para mostrar el panel, así que Aena no recibe tu dirección IP por nuestra parte. Solo si abres el enlace a la página de Aena, tu navegador va allí. La petición no lleva tu ubicación, ninguna cuenta ni otro identificador tuyo; nuestro servidor puede ver tu dirección IP. Las horas no son oficiales.",
      'Sin cuentas, anuncios ni cookies.',
    ],
  },
  privacyAndroid: 'Para ofrecerte actualizaciones, la app pregunta a GitHub cuál es la versión más reciente, como máximo una vez al día y cuando pulsas Buscar actualizaciones. La petición no lleva datos personales, pero GitHub puede ver tu dirección IP.',
};

// Valencian translation of the same legal metadata, same shape as APP_LEGAL_INFO.
export const APP_LEGAL_INFO_CA = {
  name: 'Xarxa',
  subtitle: 'Seguiment en temps real',
  author: 'Jie',
  year: '2026',
  copyright: '© 2026 Jie',
  licenseSpdx: 'LicenseRef-Xarxa-All-Rights-Reserved',
  licenseName: 'Tots els drets reservats (codi disponible)',
  licenseSummary:
    'Tots els drets reservats. Pots usar l\'app oficial tal com es publica. El codi font és visible, però no pots copiar, modificar ni distribuir esta aplicació ni el seu codi, ni amb fins comercials ni no comercials, sense permís previ i per escrit de l\'autor.',
  disclaimer:
    'Este programari es distribuïx "TAL QUAL", SENSE GARANTIES NI CONDICIONS DE CAP MENA, ni expresses ni implícites.',
  attributions: {
    operator: {
      title: 'Metrovalencia / FGV',
      text: 'Metrovalencia és una marca registrada de Ferrocarrils de la Generalitat Valenciana (FGV). Les línies de la xarxa, les seues denominacions, els colors de marca i els horaris programats són propietat de FGV. Esta aplicació independent no està afiliada, mantinguda ni avalada per FGV.',
    },
    arrivals: {
      title: 'Arribades en temps real',
      text: 'Les prediccions d\'arribada en directe procedixen del servici en temps real de Ferrocarrils de la Generalitat Valenciana (FGV), operadora de Metrovalencia. Els comptes enrere i les posicions dels trens els estima esta aplicació a partir d\'eixes prediccions.',
    },
    notices: {
      title: 'Avisos de servei',
      text: "Els avisos de servei provenen de FGV (el seu feed d'incidències), Metrovalencia (la seua pàgina d'inici i la pàgina d'avisos), EMT València (la seua pàgina d'estat del servei), Met Go (avisos de MetroBus), Renfe (alertes de Rodalies i pàgines d'avisos) i Aena (els avisos de la pàgina de l'aeroport). Els textos són de cada operador i es mostren tal com els publica, sense traduir.",
    },
    flights: {
      title: "Vols",
      text: "El panell de vols mostra les eixides i arribades de l'Aeroport de València tal com les publica Aena. Els vols són d'Aena i les hores no són oficials: consulta-les amb la teua aerolínia o en la pàgina d'Aena. Esta aplicació independent no està afiliada a Aena.",
    },
    airlineLogos: {
      title: "Logotips de companyies aèries",
      text: "Els logotips de les companyies aèries del panell de vols són marques de les seues companyies. Vénen del servidor públic d'imatges de Google Flights i estan guardats en l'app, així que el teu dispositiu no contacta amb Google per a mostrar-los.",
    },
    osm: {
      title: 'Col·laboradors d\'OpenStreetMap',
      text: 'El mapa base de carrers, la geometria de les vies i els noms i ubicacions dels llocs © col·laboradors d\'OpenStreetMap, amb llicència Open Database License (ODbL).',
    },
    protomaps: {
      title: 'Mosaics vectorials de Protomaps',
      text: 'Extractes de mapa base vectorial sense connexió impulsats per la tecnologia PMTiles de Protomaps.',
    },
    maplibre: {
      title: 'MapLibre GL JS',
      text: 'Renderitzat de mapes web i vectorials interactius impulsat pel motor de codi obert MapLibre GL (llicència BSD de 3 clàusules).',
    },
    overpass: {
      title: 'Overpass',
      text: 'Tipografia Overpass, Copyright 2021 The Overpass Project Authors, usada baix la SIL Open Font License, Version 1.1.',
    },
  },
  privacy: {
    title: 'Privacitat i dades del dispositiu',
    points: [
      "Només si ho permets quan l'app t'ho pregunta per primera vegada, i mentre l'interruptor de baix continue activat, l'app envia al desenvolupador esdeveniments d'ús: visites; les estacions, parades, línies i trens que obris; les funcions que uses, com buscar, localitzar-te i el panell de vols; les rutes que obris o inicies; i els marcadors que poses en el mapa, arredonits a uns 100 m. També envia errors i un avís quan una cerca o un trajecte no dona resultat, mai el text que has escrit.",
      "Van al xat privat del desenvolupador a Telegram i a un Registre d'ús en servidors de Cloudflare a la UE. El registre esborra els esdeveniments als 90 dies; Telegram no esborra els missatges automàticament. Un identificador de sessió aleatori, que només es guarda en la memòria, unix els esdeveniments d'una visita; acaba després de 30 minuts sense ús o en tancar l'app.",
      "El registre no té adreça IP, correu, posició exacta, adreça postal ni text de cerca. Telegram tampoc rep l'adreça IP ni posicions exactes, però mostra la teua ubicació aproximada (ciutat, regió, país) i dades del dispositiu. El nostre servidor veu la teua adreça IP, com en qualsevol connexió, i no la guarda en el registre.",
      "Els comentaris que envies es guarden tal com els escrius, als dos llocs. Si indiques un correu, arriba només a Telegram.",
      'Quan escrius en un cercador, el text que escrius s\'envia des del teu dispositiu al geocodificador de CartoCiudad (cartociudad.es) per a trobar adreces. El seu servidor pot veure la teua adreça IP.',
      'L\'app demana al servei de posició d\'autobusos de l\'Ajuntament de València (geoportal.valencia.es) els autobusos d\'una línia, cada 30 segons mentre un trajecte mostra l\'autobús que esperes. La petició nomena la línia, mai la teua ubicació. El seu servidor pot veure la teua adreça IP.',
      "L'app demana al servidor propi de Xarxa (xarxa.net) l'estat del servei de les xarxes quan s'obri, quan hi tornes i cada 5 minuts mentre és en pantalla. La petició no du la teua ubicació, cap compte ni altre identificador teu; el servidor pot veure la teua adreça IP. El nostre servidor llig els avisos de FGV, Metrovalencia, EMT València, Met Go, Renfe i la pàgina de l'aeroport en aena.es, així que eixos operadors veuen el nostre servidor i no a tu.",
      "El panell de vols demana al servidor propi de Xarxa (xarxa.net) els vols de l'Aeroport de València, i el nostre servidor els demana a Aena (aena.es). El teu dispositiu no contacta amb Aena per a mostrar el panell, així que Aena no rep la teua adreça IP per part nostra. Només si obris l'enllaç a la pàgina d'Aena, el teu navegador hi va. La petició no du la teua ubicació, cap compte ni altre identificador teu; el nostre servidor pot veure la teua adreça IP. Les hores no són oficials.",
      'Sense comptes, anuncis ni galetes.',
    ],
  },
  privacyAndroid: 'Per a oferir-te actualitzacions, l\'app pregunta a GitHub quina és la versió més recent, com a màxim una vegada al dia i quan prems Busca actualitzacions. La petició no du dades personals, però GitHub pot veure la teua adreça IP.',
};

/**
 * The legal metadata for `lang`, falling back to the English (canonical)
 * object for any language this app doesn't ship a translation for.
 * @param {string} lang
 */
export function getLegalInfo(lang) {
  if (lang === 'es') return APP_LEGAL_INFO_ES;
  if (lang === 'ca') return APP_LEGAL_INFO_CA;
  return APP_LEGAL_INFO;
}

/**
 * Checks if a string contains raw GitHub, GitLab, or git repository links.
 * @param {string} text
 * @returns {boolean}
 */
export function containsRepoUrls(text) {
  if (typeof text !== 'string') return false;
  return /(?:https?:\/\/)?(?:www\.)?github\.com|\bgit@github\.com|\.git\b/i.test(text);
}

/**
 * Recursively scans an object for any raw repository links.
 * @param {unknown} obj
 * @returns {boolean}
 */
export function hasRawRepoLinks(obj) {
  if (!obj) return false;
  if (typeof obj === 'string') {
    return containsRepoUrls(obj);
  }
  if (Array.isArray(obj)) {
    return obj.some((item) => hasRawRepoLinks(item));
  }
  if (typeof obj === 'object') {
    return Object.values(obj).some((val) => hasRawRepoLinks(val));
  }
  return false;
}

/**
 * Validates legal metadata completeness and ensures no repository links leak to client surfaces.
 * @returns {{ isValid: boolean, violations: string[] }}
 */
export function validateLegalMetadata() {
  const violations = [];
  if (!APP_LEGAL_INFO.copyright) violations.push('Missing copyright');
  if (!APP_LEGAL_INFO.licenseSpdx) violations.push('Missing license SPDX');
  if (!APP_LEGAL_INFO.attributions?.operator) violations.push('Missing operator attribution');
  if (!APP_LEGAL_INFO.attributions?.osm) violations.push('Missing OSM attribution');
  if (!APP_LEGAL_INFO.attributions?.protomaps) violations.push('Missing Protomaps attribution');
  if (!APP_LEGAL_INFO.attributions?.maplibre) violations.push('Missing MapLibre attribution');

  if (hasRawRepoLinks(APP_LEGAL_INFO)) {
    violations.push('Legal metadata contains raw repository links');
  }
  if (hasRawRepoLinks(APP_LEGAL_INFO_ES)) {
    violations.push('Spanish legal metadata contains raw repository links');
  }

  return {
    isValid: violations.length === 0,
    violations,
  };
}
