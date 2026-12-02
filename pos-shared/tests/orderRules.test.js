import { describe, it, expect } from 'vitest';
import fixture from './fixtures/discount-rounding.json' with { type: 'json' };
import {
  calculateDiscountAmountMinor, calculateTotalMinor, describeDiscount, validateDiscountInput,
  checkOrderTotals, sumLinesMinor, lineTotalMinor,
} from '../src/orderRules.js';
import { isMinorAmount } from '../src/money.js';

const decode = (v) => (v === '__NaN__' ? NaN : v === '__undefined__' ? undefined : v);

describe('whole-rupee discount rule survives the switch to paisa', () => {
  it('10% of Rs 455 is still Rs 46', () => {
    expect(calculateDiscountAmountMinor(45500, 'percent', 10)).toBe(4600);
  });
  it('gives, in paisa, exactly what the old whole-rupee code gave, for all 900 recorded cases', () => {
    expect(fixture.rows.length).toBe(900);
    for (const [subtotalRupees, type, value, expectedRupees] of fixture.rows) {
      const got = calculateDiscountAmountMinor(subtotalRupees * 100, type, decode(value));
      expect(got, `Rs ${subtotalRupees} ${type} ${value}`).toBe(expectedRupees * 100);
    }
  });
  it('is always a whole number of rupees (a multiple of 100 paisa) for whole-rupee subtotals', () => {
    for (const [s, type, value] of fixture.rows) {
      expect(calculateDiscountAmountMinor(s * 100, type, decode(value)) % 100).toBe(0);
    }
  });
  it('never exceeds the subtotal, even when the subtotal has paisa in it', () => {
    expect(calculateDiscountAmountMinor(45050, 'amount', 9999)).toBe(45050);
    expect(calculateDiscountAmountMinor(45050, 'percent', 100)).toBeLessThanOrEqual(45050);
    expect(calculateDiscountAmountMinor(45050, 'percent', 150)).toBe(45050);
  });
});

describe('validation messages are unchanged', () => {
  it('matches the old rules', () => {
    expect(validateDiscountInput(100000, 'percent', '')).toBe('');
    expect(validateDiscountInput(100000, 'percent', '10')).toBe('');
    expect(validateDiscountInput(100000, 'percent', '101')).toMatch(/more than 100/);
    expect(validateDiscountInput(100000, 'percent', '-1')).toMatch(/valid discount/);
    expect(validateDiscountInput(100000, 'percent', 'abc')).toMatch(/valid discount/);
    expect(validateDiscountInput(100000, 'amount', '50.5')).toMatch(/whole rupees/);
    expect(validateDiscountInput(100000, 'amount', '1001')).toMatch(/more than the subtotal/);
    expect(validateDiscountInput(100000, 'amount', '1000')).toBe('');
  });
});

describe('describeDiscount and totals', () => {
  it('records how the discount was entered', () => {
    expect(describeDiscount('percent', '10')).toEqual({ type: 'percent', percent: 10 });
    expect(describeDiscount('amount', '250')).toEqual({ type: 'amount', valueMinor: 25000 });
    expect(describeDiscount('amount', '')).toEqual({ type: 'amount', valueMinor: 0 });
    expect(describeDiscount('percent', 'abc')).toEqual({ type: 'percent', percent: 0 });
  });
  it('total = subtotal - discount + tax', () => {
    expect(calculateTotalMinor(100000, 25000)).toBe(75000);
    expect(calculateTotalMinor(100000, 25000, 1500)).toBe(76500);
  });
});

// A tiny seeded random generator so the "random" tests are the same every run.
const seeded = (seed) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

describe('invariants hold for thousands of random orders', () => {
  it('discount <= subtotal, total >= 0, everything is whole paisa, totals check passes', () => {
    const rand = seeded(42);
    for (let n = 0; n < 5000; n += 1) {
      const items = Array.from({ length: 1 + Math.floor(rand() * 6) }, (_, i) => ({
        id: i, name: `Dish ${i}`, unitPriceMinor: 100 * (1 + Math.floor(rand() * 3000)), quantity: 1 + Math.floor(rand() * 9),
      }));
      const subtotalMinor = sumLinesMinor(items);
      const type = rand() < 0.5 ? 'percent' : 'amount';
      const value = type === 'percent' ? Math.round(rand() * 10000) / 100 : Math.floor(rand() * 20000);
      const discountAmountMinor = calculateDiscountAmountMinor(subtotalMinor, type, value);
      const totalMinor = calculateTotalMinor(subtotalMinor, discountAmountMinor);

      expect(discountAmountMinor).toBeLessThanOrEqual(subtotalMinor);
      expect(totalMinor).toBeGreaterThanOrEqual(0);
      for (const v of [subtotalMinor, discountAmountMinor, totalMinor]) expect(isMinorAmount(v)).toBe(true);
      expect(checkOrderTotals({ items, subtotalMinor, discountAmountMinor, taxTotalMinor: 0, totalMinor })).toBe(true);
    }
  });
});

describe('checkOrderTotals catches numbers that disagree', () => {
  const items = [{ unitPriceMinor: 45000, quantity: 2 }, { unitPriceMinor: 5000, quantity: 3 }];
  const good = { items, subtotalMinor: 105000, discountAmountMinor: 10500, taxTotalMinor: 0, totalMinor: 94500 };
  it('accepts a consistent order', () => expect(checkOrderTotals(good)).toBe(true));
  it('rejects every kind of mismatch', () => {
    expect(checkOrderTotals({ ...good, totalMinor: 1 })).toBe(false);
    expect(checkOrderTotals({ ...good, subtotalMinor: 1 })).toBe(false);
    expect(checkOrderTotals({ ...good, discountAmountMinor: 999999, totalMinor: 105000 - 999999 })).toBe(false);
    expect(checkOrderTotals({ ...good, discountAmountMinor: 10.5 })).toBe(false);
    expect(checkOrderTotals({ ...good, taxTotalMinor: -1 })).toBe(false);
    expect(checkOrderTotals({ ...good, items: 'x' })).toBe(false);
    expect(checkOrderTotals(null)).toBe(false);
  });
  it('includes tax in the total', () => {
    expect(checkOrderTotals({ ...good, taxTotalMinor: 1500, totalMinor: 96000 })).toBe(true);
    expect(checkOrderTotals({ ...good, taxTotalMinor: 1500, totalMinor: 94500 })).toBe(false);
  });
  it('line total helper', () => expect(lineTotalMinor({ unitPriceMinor: 45000, quantity: 2 })).toBe(90000));
});
