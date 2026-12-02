import { describe, it, expect, beforeEach } from 'vitest';
import { FakeStorage } from './helpers/fakeStorage.js';
import { loadOrders, saveOrders, getUnreadableRecordCount, listCorruptBackups } from '../src/utilis/orderStorage.js';

const KEY = 'pos.orders.v1';
const order = (n, extra = {}) => ({ id: `2026-10-29-00${n}`, day: '2026-10-29', orderNumber: n, status: 'new', items: [], ...extra });

let storage;
beforeEach(() => {
  storage = new FakeStorage();
  globalThis.localStorage = storage;
});

describe('orderStorage: nothing is ever silently destroyed', () => {
  it('starts empty', () => {
    expect(loadOrders()).toEqual([]);
    expect(storage.getItem(KEY)).toBeNull();
  });

  it('saves and loads orders', () => {
    expect(saveOrders([order(1), order(2)])).toBe(true);
    expect(loadOrders().map((o) => o.orderNumber)).toEqual([1, 2]);
  });

  it('KEEPS records it does not recognise when the list is saved again (the old data-loss bug)', () => {
    const junk = [null, 'text', 42, { day: 5, orderNumber: 'x' }, { note: 'half-written order', orderNumber: 3 }];
    storage.setItem(KEY, JSON.stringify([order(1), ...junk, order(2)]));

    const loaded = loadOrders();
    expect(loaded.map((o) => o.orderNumber)).toEqual([1, 2]); // the app only sees good orders
    expect(getUnreadableRecordCount()).toBe(junk.length);

    expect(saveOrders([...loaded, order(3)])).toBe(true); // a new order is placed

    const raw = JSON.parse(storage.getItem(KEY));
    for (const j of junk) expect(raw).toContainEqual(j); // every unrecognised record is still stored
    expect(loadOrders().map((o) => o.orderNumber)).toEqual([1, 2, 3]);
  });

  it('keeps the unreadable records through many saves', () => {
    storage.setItem(KEY, JSON.stringify([order(1), { weird: true }]));
    for (let i = 0; i < 5; i += 1) saveOrders([...loadOrders(), order(10 + i)]);
    expect(getUnreadableRecordCount()).toBe(1);
  });

  it('keeps a copy of corrupt data and never overwrites an earlier copy', () => {
    storage.setItem(KEY, '{"this is not json');
    expect(loadOrders()).toEqual([]);
    expect(listCorruptBackups()).toHaveLength(1);

    // the app now saves a new order: the corrupt text must still exist somewhere
    expect(saveOrders([order(1)])).toBe(true);
    expect(listCorruptBackups().map((b) => b.raw)).toContain('{"this is not json');

    // later a DIFFERENT corruption happens: both copies are kept
    storage.setItem(KEY, '[[[');
    loadOrders();
    saveOrders([order(2)]);
    const raws = listCorruptBackups().map((b) => b.raw);
    expect(raws).toContain('{"this is not json');
    expect(raws).toContain('[[[');
  });

  it('the same corrupt text is not copied twice', () => {
    storage.setItem(KEY, '{bad');
    loadOrders();
    loadOrders();
    saveOrders([order(1)]);
    expect(listCorruptBackups()).toHaveLength(1);
  });

  it('treats a stored value that is not a list as corrupt and keeps it', () => {
    storage.setItem(KEY, JSON.stringify({ orders: [order(1)] }));
    expect(loadOrders()).toEqual([]);
    expect(listCorruptBackups().map((b) => JSON.parse(b.raw))).toEqual([{ orders: [order(1)] }]);
  });

  it('REFUSES to overwrite corrupt data if it cannot keep a copy first', () => {
    storage.setItem(KEY, '{bad');
    storage.failKeys = { has: (k) => k.startsWith('pos.orders.v1.corrupt.') }; // copies cannot be written
    expect(saveOrders([order(1)])).toBe(false);
    expect(storage.getItem(KEY)).toBe('{bad'); // untouched
  });

  it('reports false (and changes nothing) when the browser refuses the save', () => {
    saveOrders([order(1)]);
    const before = storage.getItem(KEY);
    storage.failKeys = new Set([KEY]);
    expect(saveOrders([order(1), order(2)])).toBe(false);
    expect(storage.getItem(KEY)).toBe(before);
  });

  it('does not throw if storage is switched off', () => {
    storage.blocked = true;
    expect(loadOrders()).toEqual([]);
    expect(saveOrders([order(1)])).toBe(false);
    expect(getUnreadableRecordCount()).toBe(0);
  });
});
