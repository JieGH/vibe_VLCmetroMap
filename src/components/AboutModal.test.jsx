// @vitest-environment jsdom
import React from 'react';
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import AboutModal from './AboutModal';
import { ABOUT_BACK } from '../utils/androidBack';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n';
import en from '../i18n/translations/en';
import es from '../i18n/translations/es';
import ca from '../i18n/translations/ca';
import { CONTACT_EMAIL } from '../utils/contact';
import { reportsOn } from '../utils/reportsSwitch';

afterEach(() => { cleanup(); localStorage.clear(); });

const open = (props = {}) => render(<AboutModal isOpen onClose={props.onClose || (() => {})} {...props} />);
const androidBack = () => { let stepped; act(() => { stepped = !window.dispatchEvent(new Event(ABOUT_BACK, { cancelable: true })); }); return stepped; }; // true: About stepped back itself

describe('AboutModal', () => {
  it('renders nothing when closed', () => {
    expect(render(<AboutModal isOpen={false} onClose={() => {}} />).container.innerHTML).toBe('');
  });

  it('says what Xarxa is, names no company, has no "unofficial", and shows the author', () => {
    open();
    const text = document.body.textContent;
    expect(text).toContain("Xarxa brings all of València's transport into one app");
    expect(text).toContain('© 2026 Jie. All rights reserved.');
    expect(text).toContain('Made in Valencia by');
    expect(text).not.toMatch(/FGV|EMT|Renfe|Aena|unofficial|not official/i);
    expect(document.body.innerHTML).not.toMatch(/github\.com|\.git\b/i);
  });

  it("opens What's New from the version, when it can", () => {
    expect(document.body.textContent).not.toContain('Tap the version');
    const onOpenWhatsNew = vi.fn();
    open({ onOpenWhatsNew });
    expect(screen.getByText('Tap the version to see what is new')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^v\d/ }));
    expect(onOpenWhatsNew).toHaveBeenCalled();
  });

  it('lists every source with its link, and the credit the licence asks for', () => {
    open();
    fireEvent.click(screen.getByText('Sources and licences'));
    for (const name of ['OpenStreetMap', 'Protomaps', 'Metrovalencia (FGV)', 'EMT València', 'MetroBus', 'Renfe', 'Adif', 'Aena', 'CartoCiudad (IGN)']) expect(screen.getByText(name)).toBeTruthy();
    expect(screen.getByText('© OpenStreetMap contributors, ODbL')).toBeTruthy();
    expect(screen.getByText('Origen de los datos: Renfe Operadora')).toBeTruthy();
    expect(screen.getByText('The data belongs to each company and body. Xarxa does not belong to any of them.')).toBeTruthy();
    expect(screen.getByText('Renfe').closest('a').getAttribute('href')).toMatch(/^https:\/\//);
  });

  it('opens the packages and their licence texts only from the row, one back step at a time', async () => {
    const onClose = vi.fn();
    open({ onClose });
    expect(document.body.textContent).not.toContain('MapLibre');
    fireEvent.click(screen.getByText('Sources and licences'));
    fireEvent.click(screen.getByText('Open source packages and fonts'));
    await waitFor(() => expect(screen.getByText(/^maplibre-gl /)).toBeTruthy());
    expect(screen.getByText(/^react /)).toBeTruthy();
    expect(screen.getByText(/^Overpass \(font\)/)).toBeTruthy();
    expect(document.body.textContent).not.toContain('vitest'); // dev tools stay out
    expect(document.body.textContent).toContain('Permission is hereby granted'); // a licence text is there
    fireEvent.keyDown(window, { key: 'Escape' }); // packages -> sources
    expect(screen.getByText('The data belongs to each company and body. Xarxa does not belong to any of them.')).toBeTruthy();
    expect(androidBack()).toBe(true); // sources -> About
    expect(screen.getByText('Made in Valencia by')).toBeTruthy();
    expect(androidBack()).toBe(false); // About: App.jsx closes it
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  const openPrivacy = (lang) => { localStorage.setItem(LANGUAGE_STORAGE_KEY, lang); return render(<I18nProvider><AboutModal isOpen section="privacy" onClose={() => {}} /></I18nProvider>); };

  it('Privacy: the switch comes first, then the four short parts, then the policy and contact rows; one step back closes', () => {
    const onClose = vi.fn();
    open({ section: 'privacy', onClose });
    const sw = screen.getByRole('switch');
    expect(sw.getAttribute('aria-checked')).toBe('true'); // on at a fresh start (#406)
    expect(document.body.textContent).toContain('Feedback you write is still sent.');
    const order = ['What is sent', 'Where it goes', 'Your location', 'Who the app asks', 'Full privacy policy', CONTACT_EMAIL];
    const positions = order.map((x) => document.body.textContent.indexOf(x));
    expect(positions.every((p) => p > 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(sw.compareDocumentPosition(screen.getByText('What is sent')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(androidBack()).toBe(false);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Privacy: the switch still turns reports on and off', () => {
    open({ section: 'privacy' });
    fireEvent.click(screen.getByRole('switch'));
    expect(reportsOn()).toBe(false);
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
    fireEvent.click(screen.getByRole('switch'));
    expect(reportsOn()).toBe(true);
  });

  it.each([['en', 'https://xarxa.net/privacy/en'], ['es', 'https://xarxa.net/privacy'], ['ca', 'https://xarxa.net/privacy']])('Privacy: the policy link in %s', (lang, url) => {
    openPrivacy(lang);
    const link = screen.getAllByRole('link').find((a) => a.getAttribute('href') === url);
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('Privacy: the contact row writes to the contact address', () => {
    open({ section: 'privacy' });
    const link = screen.getByText(CONTACT_EMAIL).closest('a');
    expect(link.getAttribute('href')).toBe(`mailto:${CONTACT_EMAIL}`);
    expect(link.getAttribute('target')).toBe(null); // a new tab would stay empty
  });

  it.each([['en', en, /city/], ['es', es, /ciudad/], ['ca', ca, /ciutat/]])('Privacy texts in %s: every key is there, the log names the city, the services are named', (_l, dict, city) => {
    const keys = Object.keys(en.aboutModal.privacy);
    expect(Object.keys(dict.aboutModal.privacy)).toEqual(keys);
    keys.forEach((k) => expect(dict.aboutModal.privacy[k]).toBeTruthy());
    expect(dict.aboutModal.privacy.whereText).toMatch(city);
    for (const name of ['CartoCiudad', 'FGV', 'EMT', 'MetroBus', 'Renfe']) expect(dict.aboutModal.privacy.asksText).toContain(name);
  });
});
