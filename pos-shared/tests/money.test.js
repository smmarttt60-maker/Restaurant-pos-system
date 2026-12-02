import { describe, it, expect } from 'vitest';
import { rupeesToMinor, minorToRupees, roundToWholeRupee, formatMoney, isMinorAmount } from '../src/money.js';

describe('money', () => {
  it('converts rupees to paisa and back', () => {
    expect(rupeesToMinor(450)).toBe(45000);
    expect(rupeesToMinor(0)).toBe(0);
    expect(rupeesToMinor('12.5')).toBe(1250);
    expect(rupeesToMinor(0.29)).toBe(29); // no 28.999999 surprise
    expect(minorToRupees(45000)).toBe(450);
  });
  it('refuses numbers that are not numbers', () => {
    expect(() => rupeesToMinor(NaN)).toThrow(RangeError);
    expect(() => rupeesToMinor('abc')).toThrow(RangeError);
    expect(() => rupeesToMinor(Infinity)).toThrow(RangeError);
  });
  it('rounds to a whole rupee, halves up', () => {
    expect(roundToWholeRupee(4550)).toBe(4600);
    expect(roundToWholeRupee(4549)).toBe(4500);
    expect(roundToWholeRupee(0)).toBe(0);
    expect(roundToWholeRupee(50)).toBe(100);
  });
  it('accepts only safe, non-negative whole paisa', () => {
    expect(isMinorAmount(0)).toBe(true);
    expect(isMinorAmount(45000)).toBe(true);
    for (const bad of [-1, 1.5, NaN, Infinity, '100', null, undefined, 2 ** 60]) expect(isMinorAmount(bad)).toBe(false);
  });
  it('shows whole rupees without decimals, and paisa only when there are some', () => {
    expect(formatMoney(160000)).toBe('Rs 1,600');
    expect(formatMoney(0)).toBe('Rs 0');
    expect(formatMoney(5000)).toBe('Rs 50');
    expect(formatMoney(160050)).toBe('Rs 1,600.50');
    expect(formatMoney(5)).toBe('Rs 0.05');
    expect(formatMoney(123456700)).toBe('Rs 1,234,567');
  });
  it('shows a dash instead of a wrong amount', () => {
    for (const bad of [undefined, null, NaN, 12.5, '100']) expect(formatMoney(bad)).toBe('Rs \u2014');
  });
});
