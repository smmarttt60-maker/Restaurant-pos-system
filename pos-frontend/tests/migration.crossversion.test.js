import { describe, it, expect, beforeEach } from 'vitest';
import { FakeStorage } from './helpers/fakeStorage.js';
// OLD code (frozen copy, whole rupees)
import { buildOrder as oldBuildOrder } from './fixtures/legacy-v1/orderLogic.js';
import { saveOrders as oldSaveOrders } from './fixtures/legacy-v1/orderStorage.js';
import { buildReceipt as oldBuildReceipt, buildKitchenTicket as oldBuildKitchenTicket, getPrintProblem as oldGetPrintProblem } from './fixtures/legacy-v1/printLogic.js';
// NEW code (paisa)
import { loadOrders, saveOrders } from '../src/utilis/orderStorage.js';
import { buildOrder } from '../src/utilis/orderLogic.js';
import { buildReceipt, buildKitchenTicket, getPrintProblem } from '../src/utilis/printLogic.js';
import { RESTAURANT_INFO } from '../src/constants/restaurantInfo.js';
import { isGlobalOrderId } from '@pos-shared/orderIdentity.js';

// The strongest check of the migration: the OLD code builds and saves real orders, the NEW code reads them,
// and everything the customer or kitchen sees must be identical. Randomised but repeatable (fixed seed).
const seeded = (seed) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const rand = seeded(2026);
const pick = (list) => list[Math.floor(rand() * list.length)];

const DISHES = [
  ['Chicken Biryani', 450], ['Beef Pulao', 420], ['Malai Boti', 650], ['Chicken Karahi (half)', 1600],
  ['Rogan Josh', 1800], ['Plain Naan', 50], ['Garlic Naan', 120], ['Zinger Burger', 550], ['Daal Mash', 450],
];
const PERCENTS = ['', '0', '5', '7.5', '10', '12.5', '15', '20', '33.33', '50', '100'];
const AMOUNTS = ['', '0', '10', '50', '100', '250', '999'];
const randomDraft = () => {
  const items = Array.from({ length: 1 + Math.floor(rand() * 5) }, (_, i) => {
    const [name, rupees] = pick(DISHES);
    return { id: i + 1, name, price: rupees, quantity: 1 + Math.floor(rand() * 6) };
  });
  const orderType = pick(['dine-in', 'takeaway', 'delivery']);
  const discountType = pick(['percent', 'amount']);
  return {
    items, orderType, discountType,
    discountValue: discountType === 'percent' ? pick(PERCENTS) : pick(AMOUNTS),
    details: {
      tableNumber: String(1 + Math.floor(rand() * 40)),
      customerName: pick(['', 'Ali', 'Sana Khan']),
      phone: '0300 1234567',
      address: 'House 12, Street 4, Lahore',
    },
  };
};
const toNewDraft = (draft) => ({
  ...draft,
  items: draft.items.map((i) => ({ id: i.id, name: i.name, unitPriceMinor: i.price * 100, quantity: i.quantity })),
});

// Midday in Karachi, so the old (midnight) and new (4 AM) business-day rules give the same date.
const MIDDAY = new Date('2026-10-29T07:00:00Z');
const COUNT = 600;

let storage;
beforeEach(() => {
  storage = new FakeStorage();
  globalThis.localStorage = storage;
});

describe(`old code writes ${COUNT} real orders; new code must read them identically`, () => {
  it('every amount is the old rupee amount times 100, and nothing else changes', () => {
    const oldOrders = [];
    for (let n = 0; n < COUNT; n += 1) oldOrders.push(oldBuildOrder(randomDraft(), oldOrders, new Date(MIDDAY.getTime() + n * 60000)));
    expect(oldSaveOrders(oldOrders)).toBe(true);

    const loaded = loadOrders();
    expect(loaded).toHaveLength(COUNT);
    loaded.forEach((order, i) => {
      const old = oldOrders[i];
      expect(order.schemaVersion).toBe(2);
      expect(order.id).toBe(old.id); // old ids are kept exactly
      expect(order.legacyId).toBe(old.id);
      expect(isGlobalOrderId(order.id)).toBe(false); // ... and are recognisable as old-style
      expect(order.terminalCode).toBeNull();
      expect(order.businessDayRule).toBeNull();
      expect(order.day).toBe(old.day);
      expect(order.orderNumber).toBe(old.orderNumber);
      expect(order.createdAt).toBe(old.createdAt);
      expect(order.status).toBe(old.status);
      expect(order.statusHistory).toEqual(old.statusHistory);
      expect(order.orderType).toBe(old.orderType);
      expect(order.details).toEqual(old.details);
      expect(order.subtotalMinor).toBe(old.subtotal * 100);
      expect(order.discountAmountMinor).toBe(old.discountAmount * 100);
      expect(order.totalMinor).toBe(old.total * 100);
      expect(order.items.map((x) => [x.id, x.name, x.unitPriceMinor, x.quantity])).toEqual(
        old.items.map((x) => [x.id, x.name, x.price * 100, x.quantity])
      );
    });
  });

  it('receipts and kitchen tickets read exactly the same, and still pass the print safety check', () => {
    const oldOrders = [];
    for (let n = 0; n < COUNT; n += 1) oldOrders.push(oldBuildOrder(randomDraft(), oldOrders, new Date(MIDDAY.getTime() + n * 60000)));
    oldSaveOrders(oldOrders);

    loadOrders().forEach((order, i) => {
      const old = oldOrders[i];
      expect(oldGetPrintProblem(old, 'receipt')).toBe('');
      expect(getPrintProblem(order, 'receipt')).toBe('');
      expect(getPrintProblem(order, 'kitchen')).toBe('');

      const { tax, ...newReceipt } = buildReceipt(order, RESTAURANT_INFO);
      expect(tax).toBeNull();
      expect(newReceipt).toEqual(oldBuildReceipt(old, RESTAURANT_INFO));
      expect(buildKitchenTicket(order)).toEqual(oldBuildKitchenTicket(old));
    });
  });

  it('after the first new save, the same orders still read identically, and the rupee backup holds the original text', () => {
    const oldOrders = [];
    for (let n = 0; n < 50; n += 1) oldOrders.push(oldBuildOrder(randomDraft(), oldOrders, new Date(MIDDAY.getTime() + n * 60000)));
    oldSaveOrders(oldOrders);
    const originalText = storage.getItem('pos.orders.v1');

    const before = loadOrders();
    expect(saveOrders(before)).toBe(true); // converts in storage
    expect(storage.getItem('pos.orders.v1.legacy-rupees-backup')).toBe(originalText);
    expect(loadOrders()).toEqual(before);
    expect(JSON.parse(storage.getItem('pos.orders.v1')).every((o) => o.schemaVersion === 2)).toBe(true);
  });
});

describe('the new order builder gives the same money as the old one', () => {
  it(`for ${COUNT * 3} random orders: subtotal, whole-rupee discount and total match the old code (in paisa)`, () => {
    for (let n = 0; n < COUNT * 3; n += 1) {
      const draft = randomDraft();
      const old = oldBuildOrder(draft, [], MIDDAY);
      const fresh = buildOrder(toNewDraft(draft), [], MIDDAY);
      expect(fresh.subtotalMinor, JSON.stringify(draft)).toBe(old.subtotal * 100);
      expect(fresh.discountAmountMinor, JSON.stringify(draft)).toBe(old.discountAmount * 100);
      expect(fresh.totalMinor, JSON.stringify(draft)).toBe(old.total * 100);
      expect(isGlobalOrderId(fresh.id)).toBe(true); // new orders no longer use the old day-number id
      expect(fresh.orderNumber).toBe(old.orderNumber);
    }
  });
  it('a fixed-amount discount carries across too', () => {
    const draft = { ...randomDraft(), discountType: 'amount', discountValue: '250' };
    const old = oldBuildOrder(draft, [], MIDDAY);
    const fresh = buildOrder(toNewDraft(draft), [], MIDDAY);
    expect(fresh.discountAmountMinor).toBe(Math.min(250, old.subtotal) * 100);
    expect(fresh.discountAmountMinor).toBe(old.discountAmount * 100);
  });
});
