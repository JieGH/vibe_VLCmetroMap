import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import BusLineInspector from './BusLineInspector';
import { I18nProvider } from '../i18n';
import { METROBUS_COLOR } from '../utils/metrobusColor';

const card = (line) => renderToStaticMarkup(<I18nProvider><BusLineInspector line={line} onClose={() => {}} /></I18nProvider>);
const badge = (html) => html.match(/class="bus-badge[^>]*>/)[0].toLowerCase();

describe('BusLineInspector badge (#507)', () => {
  const line = { id: '19', name: 'Line', stops: [], routes: [] };

  it('draws an EMT line, which names no network, in EMT red', () => {
    expect(badge(card(line))).toContain('background:#d62828');
  });

  it('draws a MetroBus line in MetroBus yellow', () => {
    expect(badge(card({ ...line, network: 'metrobus' }))).toContain(`background:${METROBUS_COLOR.toLowerCase()}`);
  });
});
