// A notice our readers do not recognise must never vanish without a word: the answer says `partial`, or the read fails (No data).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { emt } from '../status-sources/emt.js';
import { metrobus } from '../status-sources/metrobus.js';
import { metrovalenciaFeed } from '../status-sources/metrovalencia.js';
import { createServiceStatus } from '../functions/service-status.js';

const fx = (n) => fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
const [ES, CA, MG] = [fx('emt-es.html'), fx('emt-ca.html'), fx('metrobus-avisos.html')];
const readEmt = async (es, ca) => emt.read(async (url) => {
  const body = url.includes('/ca/') ? ca : es;
  return new Response(body ?? '', { status: body == null ? 500 : 200 });
});
const readMetgo = (html) => metrobus.read(async () => new Response(html));
const first = (html, from, to) => html.replace(from, to);
const pager = (html) => first(html, /(class="paginacion-servicios"[^>]*>)/, '$1<a class="page-numbers" href="https://www.emtvalencia.es/wp/estado-del-servicio/?paged=2">2</a>');

describe('EMT notices that are not read', () => {
  it('is complete today', async () => {
    const out = await readEmt(ES, CA);
    expect(out.notices).toHaveLength(21);
    expect(out.partial).toBeUndefined();
  });
  it('is partial when a second page follows (as in October 2025)', async () => {
    expect(await readEmt(pager(ES), pager(CA))).toMatchObject({ partial: true });
  });
  it('is partial when one notice has other markup, unless the other language has them all', async () => {
    const renamed = (html) => first(html, /class="estado-servicio"/, 'class="aviso"');
    expect(renamed(ES)).not.toBe(ES);
    const out = await readEmt(renamed(ES), null);
    expect(out).toMatchObject({ partial: true });
    expect(out.notices).toHaveLength(20);
    const covered = await readEmt(renamed(ES), CA);
    expect(covered.notices).toHaveLength(21);
    expect(covered.partial).toBeUndefined();
  });
  it('is partial with text between the notices', async () => {
    const loose = first(ES, '<section', '<p>Huelga el lunes</p><section');
    expect(await readEmt(loose, null)).toMatchObject({ partial: true });
  });
  it('fails when every notice has other markup, never an empty list', async () => {
    await expect(readEmt(ES.replaceAll('estado-servicio', 'svc'), null)).rejects.toThrow();
    await expect(readEmt(ES.replaceAll('<section', '<div').replaceAll('</section>', '</div>'), null)).rejects.toThrow();
  });
});

describe('Met Go notices that are not read', () => {
  it('is complete today', async () => expect((await readMetgo(MG)).partial).toBeUndefined());
  it('is partial with a notice that is no link', async () => {
    const out = await readMetgo(first(MG, /<a\b[^>]*vc_btn3[^>]*>([\s\S]*?)<\/a>/, '<button>$1</button>'));
    expect(out).toMatchObject({ partial: true });
    expect(out.notices).toHaveLength(5);
  });
  it('fails when no notice is a link any more', async () => {
    await expect(readMetgo(MG.replace(/<a\b/g, '<button').replace(/<\/a>/g, '</button>'))).rejects.toThrow();
  });
  it('reads a relative address', async () => {
    const out = await readMetgo(MG.replaceAll('href="https://metgovalencia.com/', 'href="/'));
    expect(out.notices.every((n) => n.link.startsWith('https://metgovalencia.com/'))).toBe(true);
  });
});

it('keeps the whole text of a long incident of FGV', async () => {
  const text = 'Servicio interrumpido entre Empalme y Bétera por una avería en la catenaria; los trenes de la línea 1 terminan en Empalme y hay autobuses.';
  const [n] = await metrovalenciaFeed.read(async () => new Response(JSON.stringify({ incidencias: [{ id: 1, titulo: text }] })));
  expect(n.texts.es.title.length).toBeLessThan(95);
  expect(n.texts.es.body).toBe(text);
});

it('the route passes `partial` on', async () => {
  const sources = [{ key: 'emt', read: async () => ({ notices: [], partial: true }) }];
  const res = await createServiceStatus({ sources, cache: null })(new Request('http://x/api/service-status'));
  expect((await res.json()).networks.emt).toMatchObject({ notices: [], partial: true });
});
