import { describe, it, expect } from 'vitest';
import { timeRole } from './boardRoles';

describe('timeRole (ADR-0028)', () => {
  it.each([[120, 0, 'hurry'], [121, 0, undefined], [120, 30, 'hurry'], [600, 5, 'change'], [600, 4, undefined], [600, null, undefined], [7200, 5, 'change'], [7200, 0, undefined]])(
    'a train due in %i s and %s min late is %s', (due, delay, role) => expect(timeRole(due, delay)).toBe(role));
});
