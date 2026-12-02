import { describe, it, expect } from 'vitest';
import { STATUS_LADDER, getStatusRank, getNextStatusId, furthestStatus } from '../src/statusRules.js';

describe('status ladder', () => {
  it('has the four steps in order', () => {
    expect([...STATUS_LADDER]).toEqual(['new', 'preparing', 'ready', 'completed']);
  });
  it('next step', () => {
    expect(getNextStatusId('new')).toBe('preparing');
    expect(getNextStatusId('ready')).toBe('completed');
    expect(getNextStatusId('completed')).toBeNull();
    expect(getNextStatusId('???')).toBeNull();
    expect(getStatusRank('???')).toBe(-1);
  });
  it('the furthest step wins, whichever order they arrive in', () => {
    for (const a of STATUS_LADDER) {
      for (const b of STATUS_LADDER) {
        const winner = getStatusRank(a) >= getStatusRank(b) ? a : b;
        expect(furthestStatus(a, b)).toBe(winner);
        expect(furthestStatus(b, a)).toBe(winner); // same answer both ways
      }
    }
  });
  it('an unknown status never beats a known one', () => {
    expect(furthestStatus('???', 'preparing')).toBe('preparing');
    expect(furthestStatus('ready', '???')).toBe('ready');
    expect(furthestStatus('???', '!!!')).toBe('???');
  });
  it('is frozen so nothing can change the ladder', () => {
    expect(Object.isFrozen(STATUS_LADDER)).toBe(true);
  });
});
