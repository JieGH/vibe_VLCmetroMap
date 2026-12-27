import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';
import AboutModal from './AboutModal';
import { updatesFromGitHub } from '../utils/platform';

vi.mock('../utils/platform', () => ({ updatesFromGitHub: vi.fn(() => false) }));
import { containsRepoUrls } from '../utils/legalInfo';

describe('AboutModal component', () => {
  it('renders nothing when isOpen is false', () => {
    const html = renderToStaticMarkup(<AboutModal isOpen={false} onClose={() => {}} />);
    expect(html).toBe('');
  });

  it('shows the reports switch, off until the person answers, with its note', () => {
    const html = renderToStaticMarkup(<AboutModal isOpen={true} onClose={() => {}} />);
    expect(html).toMatch(/role="switch"[^>]*aria-checked="false"/);
    expect(html).toContain('Send usage and error reports');
    expect(html).toContain('Feedback you write is still sent.');
  });

  it('renders legal, copyright, and attributions when isOpen is true', () => {
    const html = renderToStaticMarkup(<AboutModal isOpen={true} onClose={() => {}} />);
    expect(html).toBeTruthy();

    // App identity and branding
    expect(html).toContain('Xarxa');
    expect(html).toContain('Real-Time Transit Tracker');

    // Copyright and all-rights-reserved license terms
    expect(html).toContain('© 2026 Jie');
    expect(html).toContain('All rights reserved');

    // Third-party legal attributions
    expect(html).toContain('Ferrocarrils de la Generalitat Valenciana (FGV)');
    expect(html).toContain('OpenStreetMap contributors');
    expect(html).toContain('ODbL');
    expect(html).toContain('Protomaps');
    expect(html).toContain('MapLibre GL');

    // Privacy disclosures
    expect(html).toContain('Privacy &amp; Device Data');
    expect(html).toContain('Telegram');
    expect(html).toContain('No accounts, ads or cookies.');
  });

  it('strictly excludes raw developer repository links from client markup', () => {
    const html = renderToStaticMarkup(<AboutModal isOpen={true} onClose={() => {}} />);
    expect(containsRepoUrls(html)).toBe(false);
  });

  it('has no unofficial line and no live train counts, and shows the author', () => {
    const html = renderToStaticMarkup(<AboutModal isOpen={true} onClose={() => {}} />);
    expect(html).not.toContain('not affiliated with or endorsed by FGV/Metrovalencia');
    expect(html).not.toContain('Live Network');
    expect(html).toContain('Made in Valencia by');
  });

  it('opens What\'s New from the version, when it can', () => {
    expect(renderToStaticMarkup(<AboutModal isOpen={true} onClose={() => {}} />)).not.toContain('Tap the version');
    expect(renderToStaticMarkup(<AboutModal isOpen={true} onClose={() => {}} onOpenWhatsNew={() => {}} />)).toContain('Tap the version to see what is new');
  });

  it('mentions the GitHub update check only in the GitHub APK', () => {
    const web = renderToStaticMarkup(<AboutModal isOpen={true} onClose={() => {}} />);
    expect(web).not.toContain('asks GitHub');
    updatesFromGitHub.mockReturnValue(true);
    const android = renderToStaticMarkup(<AboutModal isOpen={true} onClose={() => {}} />);
    updatesFromGitHub.mockReturnValue(false);
    expect(android).toContain('asks GitHub for the newest version at most once a day');
    expect(android).toContain('GitHub can see your IP address');
  });
});
