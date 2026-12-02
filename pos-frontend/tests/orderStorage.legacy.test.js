import { describe, it, expect, beforeEach } from 'vitest';
import { FakeStorage } from './helpers/fakeStorage.js';
import { loadOrders, saveOrders, getUnreadableRecordCount } from '../src/utilis/orderStorage.js';
import { placeOrderRecord } from '../src/utilis/orderService.js';

const KEY = 'pos.orders.v1';
const BACKUP = 'pos.orders.v1.legacy-rupees-backup';

// An order exactly as the app saved it BEFORE the switch to paisa (whole rupees, no schemaVersion).
const legacy = (n) => ({
  id: `2026-10-28-00${n}`, day: '2026-10-28', orderNumber: n, createdAt: '2026-10-28T09:00:00.000Z',
  status: 'completed', orderType: 'takeaway', details: { customerName: 'Ali' },
  items: [{ id: 1, name: 'Chicken Biryani', price: 450, quantity: 2 }],
  subtotal: 900, discount: { type: 'percent', value: 10 }, discountAmount: 90, total: 810,
});
const draft = {
  items: [{ id: 12, name: 'Plain Naan', unitPriceMinor: 5000, quantity: 3 }],
  orderType: 'takeaway', details: { tableNumber: '', customerName: 'Sana', phone: '', address: '' },
  discountType: 'amount', discountValue: '',
};

let storage;
beforeEach(() => {
  storage = new FakeStorage();
  globalThis.localStorage = storage;
});

describe('orders saved before the switch to paisa', () => {
  it('are read as paisa, with the amounts the customer was told', () => {
    storage.setItem(KEY, JSON.stringify([legacy(1)]));
    const [o] = loadOrders();
    expect(o).toMatchObject({ schemaVersion: 2, migratedFromVersion: 1, subtotalMinor: 90000, discountAmountMinor: 9000, totalMinor: 81000 });
    expect(o.items[0]).toMatchObject({ unitPriceMinor: 45000, quantity: 2 });
    expect(o.discount).toEqual({ type: 'percent', percent: 10 });
    expect(o.id).toBe('2026-10-28-001'); // the old id is kept exactly
    expect(o.legacyId).toBe('2026-10-28-001');
  });

  it('reading alone changes nothing in storage', () => {
    const raw = JSON.stringify([legacy(1)]);
    storage.setItem(KEY, raw);
    loadOrders();
    loadOrders();
    expect(storage.getItem(KEY)).toBe(raw);
    expect(storage.getItem(BACKUP)).toBeNull();
  });

  it('the first save keeps the original rupee text before converting anything', () => {
    const raw = JSON.stringify([legacy(1), legacy(2)]);
    storage.setItem(KEY, raw);
    const { order } = placeOrderRecord(draft, new Date('2026-10-29T08:00:00Z'));
    expect(order).not.toBeNull();
    expect(storage.getItem(BACKUP)).toBe(raw);
    const saved = JSON.parse(storage.getItem(KEY));
    expect(saved).toHaveLength(3);
    expect(saved.every((o) => o.schemaVersion === 2)).toBe(true);
    expect(saved[0].totalMinor).toBe(81000);
  });

  it('the rupee backup is never overwritten by later saves', () => {
    const raw = JSON.stringify([legacy(1)]);
    storage.setItem(KEY, raw);
    placeOrderRecord(draft, new Date('2026-10-29T08:00:00Z'));
    placeOrderRecord(draft, new Date('2026-10-29T09:00:00Z'));
    placeOrderRecord(draft, new Date('2026-10-29T10:00:00Z'));
    expect(storage.getItem(BACKUP)).toBe(raw);
    expect(loadOrders()).toHaveLength(4);
  });

  it('REFUSES to convert (and changes nothing) if the rupee backup cannot be kept', () => {
    const raw = JSON.stringify([legacy(1)]);
    storage.setItem(KEY, raw);
    storage.failKeys = new Set([BACKUP]);
    const { order, orders } = placeOrderRecord(draft, new Date('2026-10-29T08:00:00Z'));
    expect(order).toBeNull();
    expect(orders).toHaveLength(1);
    expect(storage.getItem(KEY)).toBe(raw);
  });

  it('a list with no old orders needs no rupee backup', () => {
    placeOrderRecord(draft, new Date('2026-10-29T08:00:00Z'));
    placeOrderRecord(draft, new Date('2026-10-29T09:00:00Z'));
    expect(storage.getItem(BACKUP)).toBeNull();
  });

  it('old orders, unreadable records and new orders all survive together', () => {
    const junk = { half: 'written' };
    storage.setItem(KEY, JSON.stringify([legacy(1), junk, legacy(2)]));
    placeOrderRecord(draft, new Date('2026-10-29T08:00:00Z'));
    expect(loadOrders()).toHaveLength(3);
    expect(getUnreadableRecordCount()).toBe(1);
    expect(JSON.parse(storage.getItem(KEY))).toContainEqual(junk);
  });

  it('reading, saving and reading again gives the same orders', () => {
    storage.setItem(KEY, JSON.stringify([legacy(1), legacy(2)]));
    const first = loadOrders();
    expect(saveOrders(first)).toBe(true);
    expect(loadOrders()).toEqual(first);
  });
});
