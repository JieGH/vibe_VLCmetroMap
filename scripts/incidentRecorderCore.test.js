import { describe, it, expect } from 'vitest';
import { decide, EMPTY } from './incidentRecorderCore.mjs';

const INC = '{"incidencias":[{"id":1}],"incidencias_translations":[]}';

describe('incident recorder decision', () => {
  it('does not save the empty answer at the start', () => expect(decide(null, EMPTY).save).toBe(false));
  it('saves the first incident', () => expect(decide(null, INC).save).toBe(true));
  it('does not save the same answer again, however it is spaced', () => expect(decide(INC, ' {"incidencias": [{"id":1}], "incidencias_translations":[]}').save).toBe(false));
  it('saves a changed incident', () => expect(decide(INC, '{"incidencias":[{"id":2}],"incidencias_translations":[]}').save).toBe(true));
  it('saves the empty answer after an incident: that is how it ends', () => expect(decide(INC, EMPTY).save).toBe(true));
  it('does not save the empty answer again after it ended', () => expect(decide(EMPTY, EMPTY).save).toBe(false));
  it('never calls an unreadable answer an end', () => {
    expect(decide(INC, '<html>decoy</html>')).toEqual({ save: false, odd: 'not JSON' });
    expect(decide(INC, '{"error":"x"}')).toEqual({ save: false, odd: 'no incidencias list' });
    expect(decide(INC, 'null').save).toBe(false);
  });
});
