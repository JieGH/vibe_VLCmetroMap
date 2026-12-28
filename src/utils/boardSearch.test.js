import { describe, it, expect } from 'vitest';
import { searchActive, textMatches, trainMatches } from './boardSearch';

const train = (over) => ({ line: null, product: 'EUROMED', company: 'Renfe', number: '01101', destination: 'Castelló de la Plana', ...over });

describe('trainMatches (#473)', () => {
  it('finds a train by any of its joined numbers', () => {
    expect(trainMatches(train({ numbers: ['05951', '34951'] }), '34951')).toBe(true);
    expect(trainMatches(train({ number: '24041', technicalNumber: '84041' }), '84041')).toBe(true);
    expect(trainMatches(train(), '99999')).toBe(false);
  });
  it('finds the place in its row in Spanish and Valencian, without accents, capitals or spaces', () => {
    for (const q of ['Castellón de la Plana', 'castello', 'CASTELLON']) expect(trainMatches(train(), q)).toBe(true);
    expect(trainMatches(train({ destination: 'Xàtiva' }), 'jativa')).toBe(true);
    expect(trainMatches(train({ destination: 'València Estació del Nord' }), 'valencia estacion del norte')).toBe(true);
    expect(trainMatches(train({ destination: 'Madrid Puerta de Atocha-Almudena Grandes', shortName: 'Madrid Pta. de Atocha' }), 'pta de atocha')).toBe(true);
  });
  it('finds by line, product and operator, also typed "c 6"', () => {
    expect(trainMatches(train({ line: 'C6', product: 'C6', company: undefined }), 'c 6')).toBe(true);
    expect(trainMatches(train({ line: 'C6', product: undefined, company: undefined }), 'renfe')).toBe(true);
    expect(trainMatches(train(), 'euromed')).toBe(true);
    expect(trainMatches(train({ product: 'ICITY' }), 'intercity')).toBe(true);
    expect(trainMatches(train({ product: 'IRYO', company: 'Iryo' }), 'Iryo')).toBe(true);
    expect(trainMatches(train({ product: 'IRYO', company: 'Iryo' }), 'renfe')).toBe(false);
  });
  it('takes a query of only spaces or punctuation as no search', () => {
    expect(searchActive(' .-· ')).toBe(false);
    expect(trainMatches(train(), ' - ')).toBe(true);
    expect(textMatches('', ['x'])).toBe(true);
  });
});
