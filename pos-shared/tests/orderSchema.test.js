import { describe, it, expect } from 'vitest';
import { migrateOrderToV2, isLegacyOrder, ORDER_SCHEMA_VERSION } from '../src/orderSchema.js';
import { checkOrderTotals } from '../src/orderRules.js';

const legacy = () => ({
  id: '2026-10-29-007', day: '2026-10-29', orderNumber: 7, createdAt: '2026-10-29T08:05:00.000Z',
  status: 'preparing', statusHistory: [{ status: 'new', at: '2026-10-29T08:05:00.000Z' }],
  orderType: 'dine-in', details: { tableNumber: 5 },
  items: [{ id: 6, name: 'Chicken Karahi (half)', price: 1600, quantity: 1 }, { id: 12, name: 'Plain Naan', price: 50, quantity: 4 }],
  subtotal: 1800, discount: { type: 'percent', value: 10 }, discountAmount: 180, total: 1620,
});

describe('moving an old rupee order to paisa', () => {
  it('converts every amount and keeps everything else', () => {
    const o = migrateOrderToV2(legacy());
    expect(o).toMatchObject({
      schemaVersion: ORDER_SCHEMA_VERSION, migratedFromVersion: 1, source: 'pos', currency: 'PKR',
      id: '2026-10-29-007', day: '2026-10-29', orderNumber: 7, status: 'preparing', orderType: 'dine-in',
      details: { tableNumber: 5 }, subtotalMinor: 180000, discountAmountMinor: 18000, totalMinor: 162000,
      discount: { type: 'percent', percent: 10 }, taxTotalMinor: 0, taxLines: [], invoice: null,
      legacyId: '2026-10-29-007', terminalCode: null, businessDayRule: null,
    });
    expect(o.id).toBe('2026-10-29-007'); // the old id is kept as the id
    expect(o.items).toEqual([
      { id: 6, name: 'Chicken Karahi (half)', unitPriceMinor: 160000, quantity: 1, taxCategoryId: null },
      { id: 12, name: 'Plain Naan', unitPriceMinor: 5000, quantity: 4, taxCategoryId: null },
    ]);
    expect(o.statusHistory).toEqual(legacy().statusHistory);
    for (const gone of ['subtotal', 'discountAmount', 'total']) expect(o).not.toHaveProperty(gone);
  });
  it('the converted order\'s totals still add up', () => {
    expect(checkOrderTotals(migrateOrderToV2(legacy()))).toBe(true);
  });
  it('converts a fixed-amount discount', () => {
    const l = { ...legacy(), discount: { type: 'amount', value: 250 }, discountAmount: 250, total: 1550 };
    expect(migrateOrderToV2(l)).toMatchObject({ discount: { type: 'amount', valueMinor: 25000 }, discountAmountMinor: 25000, totalMinor: 155000 });
  });
  it('handles an order with no discount record (very old data)', () => {
    const l = legacy(); delete l.discount; delete l.discountAmount; l.total = 1800;
    expect(migrateOrderToV2(l)).toMatchObject({ discount: { type: 'amount', valueMinor: 0 }, discountAmountMinor: 0, totalMinor: 180000 });
  });
  it('never changes the order it was given', () => {
    const frozen = Object.freeze({ ...legacy(), items: Object.freeze(legacy().items.map((i) => Object.freeze(i))) });
    expect(() => migrateOrderToV2(frozen)).not.toThrow();
  });
  it('is safe to run twice: a version-2 order comes back as the very same object', () => {
    const once = migrateOrderToV2(legacy());
    expect(migrateOrderToV2(once)).toBe(once);
  });
  it('leaves a newer-version order alone', () => {
    const future = { ...legacy(), schemaVersion: 3 };
    expect(migrateOrderToV2(future)).toBe(future);
  });
  it('does not invent values for damaged data', () => {
    const damaged = { ...legacy(), items: [{ id: 1, name: 'x', price: 'abc', quantity: 1 }], total: 'oops' };
    const o = migrateOrderToV2(damaged);
    expect(o.items[0].unitPriceMinor).toBe('abc');
    expect(o.totalMinor).toBe('oops');
    expect(checkOrderTotals(o)).toBe(false);
  });
  it('passes non-orders through', () => {
    expect(migrateOrderToV2(null)).toBeNull();
    expect(migrateOrderToV2('x')).toBe('x');
  });
  it('knows which orders are legacy', () => {
    expect(isLegacyOrder(legacy())).toBe(true);
    expect(isLegacyOrder(migrateOrderToV2(legacy()))).toBe(false);
    expect(isLegacyOrder(null)).toBe(false);
  });
});
