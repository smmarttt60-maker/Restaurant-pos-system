import { describe, it, expect } from 'vitest';
import {
  createOrderId, isGlobalOrderId, isTerminalCode, formatOrderNumber, isInNumberSeries,
} from '../src/orderIdentity.js';

describe('createOrderId', () => {
  it('makes a standard version-4 UUID', () => {
    for (let i = 0; i < 200; i += 1) {
      const id = createOrderId();
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(isGlobalOrderId(id)).toBe(true);
    }
  });
  it('never repeats (50,000 ids)', () => {
    const seen = new Set();
    for (let i = 0; i < 50000; i += 1) seen.add(createOrderId());
    expect(seen.size).toBe(50000);
  });
  it('sets the version and variant bits whatever the random bytes are', () => {
    const allOnes = createOrderId((b) => b.fill(255));
    const allZeros = createOrderId((b) => b.fill(0));
    expect(allOnes).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
    expect(allZeros).toBe('00000000-0000-4000-8000-000000000000');
  });
  it('uses the bytes it is given, in order', () => {
    const id = createOrderId((b) => b.forEach((_, i) => { b[i] = i; }));
    expect(id).toBe('00010203-0405-4607-8809-0a0b0c0d0e0f');
  });
  it('refuses to make an id when there is no secure random source (no weak fallback)', () => {
    const real = globalThis.crypto;
    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
    try {
      expect(() => createOrderId()).toThrow(/secure random/);
    } finally {
      Object.defineProperty(globalThis, 'crypto', { value: real, configurable: true });
    }
  });
});

describe('isGlobalOrderId tells new ids from old ones', () => {
  it('accepts UUIDs only', () => {
    expect(isGlobalOrderId('3f2b8c1e-5d4a-4e7b-9a10-2c6d8e0f1a3b')).toBe(true);
    for (const bad of ['2026-10-28-001', '', null, undefined, 42, '3F2B8C1E-5D4A-4E7B-9A10-2C6D8E0F1A3B', '3f2b8c1e-5d4a-1e7b-9a10-2c6d8e0f1a3b', {}]) {
      expect(isGlobalOrderId(bad)).toBe(false);
    }
  });
});

describe('terminal codes and readable numbers', () => {
  it('accepts 1 to 3 capital letters or digits, starting with a letter', () => {
    for (const ok of ['A', 'B', 'Z', 'AB', 'T1', 'KDS']) expect(isTerminalCode(ok)).toBe(true);
    for (const bad of ['', 'a', '1', 'ABCD', 'A-', 'A 1', null, undefined, 7]) expect(isTerminalCode(bad)).toBe(false);
  });
  it('formats the number people see', () => {
    expect(formatOrderNumber(7)).toBe('#007');
    expect(formatOrderNumber(7, null)).toBe('#007');
    expect(formatOrderNumber(7, 'A')).toBe('A-007');
    expect(formatOrderNumber(123, 'B')).toBe('B-123');
    expect(formatOrderNumber(1234, 'A')).toBe('A-1234');
  });
  it('number series: same day AND same terminal; a missing code means no terminal', () => {
    expect(isInNumberSeries({ day: 'd1', terminalCode: 'A' }, 'd1', 'A')).toBe(true);
    expect(isInNumberSeries({ day: 'd1', terminalCode: 'B' }, 'd1', 'A')).toBe(false);
    expect(isInNumberSeries({ day: 'd2', terminalCode: 'A' }, 'd1', 'A')).toBe(false);
    expect(isInNumberSeries({ day: 'd1' }, 'd1', null)).toBe(true);
    expect(isInNumberSeries({ day: 'd1', terminalCode: null }, 'd1', null)).toBe(true);
    expect(isInNumberSeries({ day: 'd1' }, 'd1', 'A')).toBe(false);
  });
});
