import { describe, it, expect } from 'vitest';
import {
  APP_LEGAL_INFO,
  APP_LEGAL_INFO_CA,
  APP_LEGAL_INFO_ES,
  containsRepoUrls,
  hasRawRepoLinks,
  validateLegalMetadata,
} from './legalInfo';

describe('APP_LEGAL_INFO metadata', () => {
  it('has correct copyright owner and current year', () => {
    expect(APP_LEGAL_INFO.copyright).toBe('© 2026 Jie');
    expect(APP_LEGAL_INFO.author).toBe('Jie');
    expect(APP_LEGAL_INFO.year).toBe('2026');
  });

  it('specifies the all-rights-reserved source-available license', () => {
    expect(APP_LEGAL_INFO.licenseSpdx).toBe('LicenseRef-Xarxa-All-Rights-Reserved');
    expect(APP_LEGAL_INFO.licenseName).toBe('All Rights Reserved (source-available)');
    expect(APP_LEGAL_INFO.licenseSummary).toContain('All rights reserved');
  });

  it('includes required third-party legal attributions', () => {
    const { attributions } = APP_LEGAL_INFO;
    expect(attributions).toBeDefined();

    // FGV / Metrovalencia operator & trademark notice
    expect(attributions.operator.title).toContain('FGV');
    expect(attributions.operator.text).toContain('Ferrocarrils de la Generalitat Valenciana');
    expect(attributions.operator.text).toContain('Metrovalencia');

    // OpenStreetMap
    expect(attributions.osm.title).toContain('OpenStreetMap');
    expect(attributions.osm.text).toContain('OpenStreetMap contributors');
    expect(attributions.osm.text).toContain('ODbL');

    // Protomaps
    expect(attributions.protomaps.title).toContain('Protomaps');
    expect(attributions.protomaps.text).toContain('Protomaps');

    // MapLibre
    expect(attributions.maplibre.title).toContain('MapLibre');
    expect(attributions.maplibre.text).toContain('MapLibre GL');

    // Live arrival feed
    expect(attributions.arrivals.title).toContain('Arrivals');
  });

  // Live Arrivals come straight from FGV's own feed (ADR-0005); crediting a
  // relay, or calling the feed GTFS-RT, would misstate where they come from.
  it.each([['en', APP_LEGAL_INFO], ['es', APP_LEGAL_INFO_ES]])(
    'credits FGV for live arrivals in %s, naming no third-party API',
    (_lang, info) => {
      const { text } = info.attributions.arrivals;
      expect(text).toContain('Ferrocarrils de la Generalitat Valenciana');
      expect(text).not.toMatch(/alexbadi|GTFS-RT|https?:\/\//i);
    },
  );

  // #131: the typeface is Overpass under the SIL Open Font License, which asks for the notice to travel with it.
  it.each([['en', APP_LEGAL_INFO], ['es', APP_LEGAL_INFO_ES], ['ca', APP_LEGAL_INFO_CA]])(
    'credits the Overpass typeface and its SIL Open Font License in %s',
    (_lang, info) => {
      expect(info.attributions.overpass.title).toContain('Overpass');
      expect(info.attributions.overpass.text).toContain('SIL Open Font License');
      expect(info.attributions.overpass.text).toContain('The Overpass Project Authors');
    },
  );

  it.each([['en', APP_LEGAL_INFO], ['es', APP_LEGAL_INFO_ES], ['ca', APP_LEGAL_INFO_CA]])(
    'names the sources of the service notices in %s',
    (_lang, info) => {
      for (const name of ['FGV', 'EMT', 'Met Go', 'Renfe']) expect(info.attributions.notices.text).toContain(name);
    },
  );

  it.each([['en', APP_LEGAL_INFO], ['es', APP_LEGAL_INFO_ES], ['ca', APP_LEGAL_INFO_CA]])(
    'discloses what is sent in %s',
    (_lang, info) => {
      const text = info.privacy.points.join(' ');
      expect(info.privacy.points).toHaveLength(9);
      for (const fact of ['Telegram', 'IP', '100 m', 'cookies|galetes', 'CartoCiudad', 'geoportal.valencia.es', 'xarxa.net', 'Met Go', 'Renfe', 'EMT']) expect(text).toMatch(new RegExp(fact));
    },
  );

  // ADR-0029 decisions 4, 15, 16: what the Usage Log keeps and leaves out, said the same way in every language.
  it.each([['en', APP_LEGAL_INFO, /Usage Log on Cloudflare servers in the EU/, /90 days/, /Telegram does not delete messages automatically/, /30 minutes/, /no IP address, email, exact position, address or search text/, /Telegram gets no IP address or exact position/, /stored as you wrote it, in both places/, /never the text you typed/, /exact coordinates|IP address, approximate location and device details/],
    ['es', APP_LEGAL_INFO_ES, /Registro de uso en servidores de Cloudflare en la UE/, /90 días/, /Telegram no borra los mensajes automáticamente/, /30 minutos/, /no tiene dirección IP, correo, posición exacta, dirección postal ni texto de búsqueda/, /Telegram tampoco recibe la dirección IP ni posiciones exactas/, /se guardan tal como los escribes, en los dos sitios/, /nunca el texto que escribiste/, /coordenadas exactas|con tu dirección IP, ubicación aproximada y datos del dispositivo/],
    ['ca', APP_LEGAL_INFO_CA, /Registre d'ús en servidors de Cloudflare a la UE/, /90 dies/, /Telegram no esborra els missatges automàticament/, /30 minuts/, /no té adreça IP, correu, posició exacta, adreça postal ni text de cerca/, /Telegram tampoc rep l'adreça IP ni posicions exactes/, /es guarden tal com els escrius, als dos llocs/, /mai el text que has escrit/, /coordenades exactes|amb la teua adreça IP, ubicació aproximada i dades del dispositiu/]])(
    'names the Usage Log, its limits and what is left out in %s',
    (_lang, info, ...checks) => {
      const text = info.privacy.points.join(' ');
      const [log, days, telegram, session, leftOut, noIp, feedback, noText, oldClaim] = checks;
      [log, days, telegram, session, leftOut, noIp, feedback, noText].forEach((re) => expect(text).toMatch(re));
      expect(text).not.toMatch(oldClaim); // the old statements: exact pins, and IP address sent to Telegram
    },
  );
});

describe('Legal metadata sanitation (no raw developer repository links)', () => {
  it('detects raw GitHub and git repository URLs correctly', () => {
    expect(containsRepoUrls('https://github.com/JieGH/vib_metroValencia')).toBe(true);
    expect(containsRepoUrls('http://github.com/foo/bar')).toBe(true);
    expect(containsRepoUrls('git@github.com:JieGH/vib_metroValencia.git')).toBe(true);
    expect(containsRepoUrls('Visit our github.com page')).toBe(true);
    expect(containsRepoUrls('© 2026 Jie Lei. All rights reserved')).toBe(false);
    expect(containsRepoUrls('© OpenStreetMap contributors')).toBe(false);
  });

  it('ensures no raw developer repository links exist in any client-facing legal metadata', () => {
    expect(hasRawRepoLinks(APP_LEGAL_INFO)).toBe(false);
    const validation = validateLegalMetadata();
    expect(validation.isValid).toBe(true);
    expect(validation.violations).toEqual([]);
  });

  // ADR-0027, decisions 19 and 20: Aena is named, our server asks it and not the phone, no personal data goes, the times are not official; no aircraft source is named.
  it.each([['en', APP_LEGAL_INFO, /xarxa\.net.*Aena \(aena\.es\)/, /does not contact Aena to show the board.*Only if you open the link/, /no location, account or other identifier/, /not official/],
    ['es', APP_LEGAL_INFO_ES, /xarxa\.net.*Aena \(aena\.es\)/, /no contacta con Aena para mostrar el panel.*Solo si abres el enlace/, /no lleva tu ubicación, ninguna cuenta ni otro identificador/, /no son oficiales/],
    ['ca', APP_LEGAL_INFO_CA, /xarxa\.net.*Aena \(aena\.es\)/, /no contacta amb Aena per a mostrar el panell.*Només si obris l'enllaç/, /no du la teua ubicació, cap compte ni altre identificador/, /no són oficials/]])(
    'tells in %s who is asked for the flights',
    (_lang, info, server, phone, noData, official) => {
      const point = info.privacy.points.find((p) => p.includes('Aena'));
      [server, phone, noData, official].forEach((re) => expect(point).toMatch(re));
      expect(info.attributions.flights.text).toMatch(official);
      expect(JSON.stringify(info)).not.toMatch(/adsb/i);
    },
  );
});
