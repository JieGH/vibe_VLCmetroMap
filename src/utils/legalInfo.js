// What the app sends and to whom (the Privacy view), in each language. The sources and licences are in sources.js, the packages in virtual:licenses (#410).

export const APP_LEGAL_INFO = {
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
