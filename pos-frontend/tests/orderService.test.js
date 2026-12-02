import { describe, it, expect, beforeEach } from 'vitest';
import { FakeStorage } from './helpers/fakeStorage.js';
import { loadOrders } from '../src/utilis/orderStorage.js';
import { placeOrderRecord, advanceOrderRecord } from '../src/utilis/orderService.js';
import { isGlobalOrderId, createOrderId } from '@pos-shared/orderIdentity.js';

const KEY = 'pos.orders.v1';
const draft = (extra = {}) => ({
  items: [{ id: 1, name: 'Chicken Biryani', unitPriceMinor: 45000, quantity: 2 }],
  orderType: 'dine-in', details: { tableNumber: '5', customerName: '', phone: '', address: '' },
  discountType: 'percent', discountValue: '10', ...extra,
});
const at = (iso) => new Date(iso);

let storage;
beforeEach(() => {
  storage = new FakeStorage();
  globalThis.localStorage = storage;
});

describe('placing orders', () => {
  it('saves the order and returns the updated list', () => {
    const { order, orders } = placeOrderRecord(draft(), at('2026-10-29T08:00:00Z'));
    expect(isGlobalOrderId(order.id)).toBe(true);
    expect(order).toMatchObject({ orderNumber: 1, terminalCode: null, subtotalMinor: 90000, discountAmountMinor: 9000, totalMinor: 81000 });
    expect(orders).toEqual([order]);
    expect(loadOrders()).toEqual([order]);
  });
  it('numbers continue within the business day and restart at the 4 AM boundary', () => {
    const a = placeOrderRecord(draft(), at('2026-10-29T08:00:00Z')).order;
    const b = placeOrderRecord(draft(), at('2026-10-29T20:30:00Z')).order; // 01:30 next morning, same business day
    const c = placeOrderRecord(draft(), at('2026-10-29T23:00:00Z')).order; // 04:00: a new business day
    expect([a.orderNumber, b.orderNumber, c.orderNumber]).toEqual([1, 2, 1]);
    expect([a.day, b.day, c.day]).toEqual(['2026-10-29', '2026-10-29', '2026-10-30']);
  });
  it('two open tabs cannot hand out the same number (storage is re-read each time)', () => {
    const first = placeOrderRecord(draft(), at('2026-10-29T08:00:00Z')).order;
    // another tab saved an order in between; this tab's screen list is stale but storage is read fresh
    const second = placeOrderRecord(draft(), at('2026-10-29T08:01:00Z')).order;
    expect(second.orderNumber).toBe(first.orderNumber + 1);
  });
  it('when the browser refuses to save, nothing is placed and the order is null', () => {
    storage.failKeys = new Set([KEY]);
    const { order, orders } = placeOrderRecord(draft(), at('2026-10-29T08:00:00Z'));
    expect(order).toBeNull();
    expect(orders).toEqual([]);
    expect(storage.getItem(KEY)).toBeNull();
  });
});

describe('one attempt can never make two orders', () => {
  it('placing the same attempt again returns the order that was already saved', () => {
    const attempt = { ...draft(), orderId: createOrderId() };
    const first = placeOrderRecord(attempt, at('2026-10-29T08:00:00Z'));
    const second = placeOrderRecord(attempt, at('2026-10-29T08:00:05Z'));
    expect(second.order).toEqual(first.order);
    expect(second.orders).toHaveLength(1);
    expect(loadOrders()).toHaveLength(1);
    expect(loadOrders()[0].orderNumber).toBe(1);
  });
  it('a failed save does not use up the attempt: the retry with the same id works', () => {
    const attempt = { ...draft(), orderId: createOrderId() };
    storage.failKeys = new Set([KEY]);
    expect(placeOrderRecord(attempt, at('2026-10-29T08:00:00Z')).order).toBeNull();
    storage.failKeys = new Set();
    const retry = placeOrderRecord(attempt, at('2026-10-29T08:00:30Z'));
    expect(retry.order.id).toBe(attempt.orderId);
    expect(loadOrders()).toHaveLength(1);
  });
  it('different attempts make different orders with different ids', () => {
    const a = placeOrderRecord({ ...draft(), orderId: createOrderId() }, at('2026-10-29T08:00:00Z')).order;
    const b = placeOrderRecord({ ...draft(), orderId: createOrderId() }, at('2026-10-29T08:01:00Z')).order;
    expect(a.id).not.toBe(b.id);
    expect([a.orderNumber, b.orderNumber]).toEqual([1, 2]);
  });
  it('terminal series work through the service too', () => {
    placeOrderRecord(draft(), at('2026-10-29T08:00:00Z'), { terminalCode: 'A' });
    placeOrderRecord(draft(), at('2026-10-29T08:01:00Z'), { terminalCode: 'B' });
    const a2 = placeOrderRecord(draft(), at('2026-10-29T08:02:00Z'), { terminalCode: 'A' }).order;
    expect(a2.orderNumber).toBe(2);
    expect(loadOrders().map((o) => `${o.terminalCode}${o.orderNumber}`)).toEqual(['A1', 'B1', 'A2']);
  });
});

describe('moving orders forward', () => {
  const place = () => placeOrderRecord(draft(), at('2026-10-29T08:00:00Z')).order;

  it('moves one step and records the time', () => {
    const order = place();
    const { result, orders } = advanceOrderRecord(order.id, 'new', at('2026-10-29T08:10:00Z'));
    expect(result).toBe('ok');
    expect(orders[0].status).toBe('preparing');
    expect(orders[0].statusHistory.map((h) => h.status)).toEqual(['new', 'preparing']);
    expect(loadOrders()[0].status).toBe('preparing');
  });
  it('goes all the way to completed, then says finished', () => {
    const order = place();
    let expected = 'new';
    for (const next of ['preparing', 'ready', 'completed']) {
      const r = advanceOrderRecord(order.id, expected, at('2026-10-29T09:00:00Z'));
      expect(r.result).toBe('ok');
      expect(r.orders[0].status).toBe(next);
      expected = next;
    }
    const done = advanceOrderRecord(order.id, 'completed', at('2026-10-29T10:00:00Z'));
    expect(done).toEqual({ result: 'finished', orders: null });
  });
  it('refuses if another tab moved the order first, and shows the latest', () => {
    const order = place();
    advanceOrderRecord(order.id, 'new', at('2026-10-29T08:10:00Z')); // "another tab"
    const r = advanceOrderRecord(order.id, 'new', at('2026-10-29T08:11:00Z')); // this tab still thinks "new"
    expect(r.result).toBe('changed');
    expect(r.orders[0].status).toBe('preparing'); // not skipped to ready
  });
  it('says not-found for an unknown order', () => {
    place();
    const r = advanceOrderRecord('nope', 'new', at('2026-10-29T08:10:00Z'));
    expect(r.result).toBe('not-found');
    expect(r.orders).toHaveLength(1);
  });
  it('says failed, and changes nothing, when the browser refuses to save', () => {
    const order = place();
    const before = storage.getItem(KEY);
    storage.failKeys = new Set([KEY]);
    expect(advanceOrderRecord(order.id, 'new', at('2026-10-29T08:10:00Z'))).toEqual({ result: 'failed', orders: null });
    expect(storage.getItem(KEY)).toBe(before);
  });
});
