import { describe, it, expect } from 'vitest';
import { decode, plain, short, titled, uniqueIds, BROWSER_UA } from '../status-sources/text.js';

describe('text shared by the status readers', () => {
  it('has a browser User-Agent', () => expect(BROWSER_UA).toMatch(/^Mozilla\/5\.0/));

  it('decodes named (also accented), decimal and hex entities, and leaves what it cannot', () => {
    expect(decode('Bail&eacute;n &Aacute;&ntilde;o &amp; &#8211; &#x41; &nbsp;&ccedil;&unknown;')).toBe('Bailén Áño & – A  ç&unknown;');
    expect(decode('&#1114112; &#x110000; &#99999999999;')).toBe('&#1114112; &#x110000; &#99999999999;'); // above U+10FFFF
  });

  it('turns tags into blanks, decodes after that, and collapses blanks', () => {
    expect(plain('<p>Uno</p><p>dos&nbsp;&lt;b&gt;</p>\n <<b>x</b>')).toBe('Uno dos <b> < x');
  });

  it('cuts a title at a word near 90 characters', () => {
    expect(short('corto')).toBe('corto');
    const long = 'palabra '.repeat(20).trim();
    expect(short(long).length).toBeLessThanOrEqual(91);
    expect(short(long)).toMatch(/palabra…$/);
    expect(short('x'.repeat(200))).toBe(`${'x'.repeat(90)}…`);
  });

  it('keeps the whole text of a cut title in the body', () => {
    const long = 'palabra '.repeat(20).trim();
    expect(titled('corto', 'b')).toEqual({ title: 'corto', body: 'b' });
    expect(titled(long, 'b').body).toBe(`${long} b`);
  });

  it('suffixes repeated ids', () => {
    expect(uniqueIds([{ id: 'a' }, { id: 'a' }, { id: 'a-2' }, { id: 'a' }]).map((n) => n.id)).toEqual(['a', 'a-2', 'a-2-2', 'a-3']);
  });
});
