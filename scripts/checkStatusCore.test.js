import { describe, it, expect } from 'vitest';
import { summarize } from './checkStatusCore.mjs';

describe('summarize', () => {
  it('exits 0 when every source has the expected structure, also with no notices', () => {
    const { lines, code } = summarize([{ source: 'Renfe', count: 0 }, { source: 'EMT', lang: 'es', count: 1 }]);
    expect(code).toBe(0);
    expect(lines[0]).toMatch(/^ok +Renfe +0 notices$/);
    expect(lines[1]).toMatch(/1 notice$/);
  });
  it('names the broken source and its language, and exits 1', () => {
    const { lines, code } = summarize([{ source: 'EMT', lang: 'es', count: 3 }, { source: 'EMT', lang: 'ca', error: 'not the EMT status page' }, { source: 'Met Go', error: 'x' }]);
    expect(code).toBe(1);
    expect(lines.find((l) => l.startsWith('BROKEN') && l.includes('EMT (ca)'))).toContain('not the EMT status page');
    expect(lines.at(-1)).toContain('2 sources without the expected structure: EMT, Met Go');
  });
});
