import { describe, it, expect } from 'vitest';
import {
  validateOrder, getDayKey, formatOrderNumber, getNextOrderNumber, buildOrder, getOrdersForView, getOrderWhoLine,
} from '../../src/utilis/orderLogic.js';
import { ORDER_SCHEMA_VERSION } from '@pos-shared/orderSchema.js';
import { isGlobalOrderId } from '@pos-shared/orderIdentity.js';

const RULE = (rule) => ({ businessDayRule: rule });

const KHI = { timeZone: 'Asia/Karachi', startHour: 4 };
const emptyDetails = { tableNumber: '', customerName: '', phone: '', address: '' };
const items = [
  { id: 1, name: 'Chicken Biryani', unitPriceMinor: 45000, quantity: 2 },
  { id: 12, name: 'Plain Naan', unitPriceMinor: 5000, quantity: 3 },
];
const base = { items, orderType: 'takeaway', details: emptyDetails, subtotalMinor: 105000, discountType: 'amount', discountValue: '' };

describe('validateOrder', () => {
  it('an empty cart is refused', () => {
    expect(validateOrder({ ...base, items: [] }).cart).toBeTruthy();
  });
  it('takeaway needs nothing else', () => {
    expect(validateOrder(base)).toEqual({});
  });
  it('dine-in: the table number is now OPTIONAL, but a typed one must be 1 to 999', () => {
    const dine = (t) => validateOrder({ ...base, orderType: 'dine-in', details: { ...emptyDetails, tableNumber: t } });
    expect(dine('')).toEqual({});
    expect(dine('   ')).toEqual({});
    expect(dine('0').tableNumber).toBeTruthy();
    expect(dine('1000').tableNumber).toBeTruthy();
    expect(dine('abc').tableNumber).toBeTruthy();
    expect(dine('5')).toEqual({});
    expect(dine('999')).toEqual({});
  });
  it('delivery still needs a valid Pakistani mobile number and an address', () => {
    const del = (phone, address) => validateOrder({ ...base, orderType: 'delivery', details: { ...emptyDetails, phone, address } });
    for (const ok of ['0300-1234567', '03001234567', '+923001234567', '3001234567', '0300 1234567']) {
      expect(del(ok, 'House 1, Street 2').phone).toBeUndefined();
    }
    for (const bad of ['', '12345', '0400-1234567', '030012345678']) {
      expect(del(bad, 'House 1, Street 2').phone).toBeTruthy();
    }
    expect(del('03001234567', 'abc').address).toBeTruthy();
    expect(del('03001234567', 'House 1, Street 2')).toEqual({});
  });
  it('reports a discount problem', () => {
    expect(validateOrder({ ...base, discountType: 'percent', discountValue: '120' }).discount).toBeTruthy();
    expect(validateOrder({ ...base, discountType: 'amount', discountValue: '1051' }).discount).toBeTruthy();
    expect(validateOrder({ ...base, discountType: 'amount', discountValue: '1050' }).discount).toBeUndefined();
  });
});

describe('business day and numbering', () => {
  it('the day follows the restaurant clock with a 4 AM start (not the computer\'s midnight)', () => {
    expect(getDayKey(new Date('2026-10-29T22:59:00Z'), KHI)).toBe('2026-10-29'); // 03:59 on the 30th, Karachi
    expect(getDayKey(new Date('2026-10-29T23:00:00Z'), KHI)).toBe('2026-10-30'); // 04:00 on the 30th
  });
  it('the default settings are the restaurant\'s own (Asia/Karachi, 4 AM)', () => {
    expect(getDayKey(new Date('2026-10-29T22:59:00Z'))).toBe('2026-10-29');
    expect(getDayKey(new Date('2026-10-29T23:00:00Z'))).toBe('2026-10-30');
  });
  it('formats order numbers', () => {
    expect(formatOrderNumber(7)).toBe('#007');
    expect(formatOrderNumber(1234)).toBe('#1234');
  });
  it('next number is one more than the highest that day, or 1', () => {
    const orders = [{ day: '2026-10-29', orderNumber: 3 }, { day: '2026-10-29', orderNumber: 7 }, { day: '2026-10-28', orderNumber: 40 }];
    expect(getNextOrderNumber(orders, '2026-10-29')).toBe(8);
    expect(getNextOrderNumber(orders, '2026-10-30')).toBe(1);
    expect(getNextOrderNumber([], '2026-10-29')).toBe(1);
  });
  it('numbering continues through the night and restarts at 4 AM', () => {
    const draft = { items, orderType: 'takeaway', details: emptyDetails, discountType: 'amount', discountValue: '' };
    const late = buildOrder(draft, [], new Date('2026-10-29T20:00:00Z'), RULE(KHI)); // 01:00 on the 30th: still the 29th
    const later = buildOrder(draft, [late], new Date('2026-10-29T22:00:00Z'), RULE(KHI)); // 03:00 on the 30th: still the 29th
    const morning = buildOrder(draft, [late, later], new Date('2026-10-29T23:30:00Z'), RULE(KHI)); // 04:30 on the 30th
    expect([late.day, later.day, morning.day]).toEqual(['2026-10-29', '2026-10-29', '2026-10-30']);
    expect([late.orderNumber, later.orderNumber, morning.orderNumber]).toEqual([1, 2, 1]);
  });
});

describe('buildOrder (schema version 2, money in paisa)', () => {
  const now = new Date('2026-10-29T08:05:09.000Z');
  it('makes a complete snapshot with recalculated totals', () => {
    const order = buildOrder(
      { items, orderType: 'dine-in', details: { ...emptyDetails, tableNumber: '5' }, discountType: 'percent', discountValue: '10' },
      [], now, RULE(KHI)
    );
    expect(isGlobalOrderId(order.id)).toBe(true);
    expect(order).toMatchObject({
      schemaVersion: ORDER_SCHEMA_VERSION, day: '2026-10-29', businessDayRule: KHI, orderNumber: 1, terminalCode: null, status: 'new',
      source: 'pos', currency: 'PKR', orderType: 'dine-in', details: { tableNumber: 5 },
      subtotalMinor: 105000, discount: { type: 'percent', percent: 10 },
      discountAmountMinor: 10500, taxLines: [], taxTotalMinor: 0, totalMinor: 94500, invoice: null,
    });
    expect(order.items).toEqual(items.map((i) => ({ ...i, taxCategoryId: null })));
    expect(order.createdAt).toBe(now.toISOString());
    expect(order.statusHistory).toEqual([{ status: 'new', at: now.toISOString() }]);
    for (const old of ['subtotal', 'discountAmount', 'total']) expect(order).not.toHaveProperty(old);
  });
  it('records a fixed-amount discount in paisa', () => {
    const order = buildOrder({ items, orderType: 'takeaway', details: emptyDetails, discountType: 'amount', discountValue: '250' }, [], now, RULE(KHI));
    expect(order.discount).toEqual({ type: 'amount', valueMinor: 25000 });
    expect(order.discountAmountMinor).toBe(25000);
    expect(order.totalMinor).toBe(80000);
  });
  it('a dine-in order without a table number is saved with table null', () => {
    const order = buildOrder({ items, orderType: 'dine-in', details: emptyDetails, discountType: 'amount', discountValue: '' }, [], now, RULE(KHI));
    expect(order.details).toEqual({ tableNumber: null });
  });
  it('keeps only the details of its own type', () => {
    const d = { ...emptyDetails, tableNumber: '9', customerName: ' Ali ', phone: ' 03001234567 ', address: ' House 1, St 2 ' };
    expect(buildOrder({ items, orderType: 'takeaway', details: d, discountType: 'amount', discountValue: '' }, [], now, RULE(KHI)).details).toEqual({ customerName: 'Ali' });
    expect(buildOrder({ items, orderType: 'delivery', details: d, discountType: 'amount', discountValue: '' }, [], now, RULE(KHI)).details).toEqual({ phone: '03001234567', address: 'House 1, St 2' });
  });
  it('continues the numbering for the same day', () => {
    const first = buildOrder({ items, orderType: 'takeaway', details: emptyDetails, discountType: 'amount', discountValue: '' }, [], now, RULE(KHI));
    const second = buildOrder({ items, orderType: 'takeaway', details: emptyDetails, discountType: 'amount', discountValue: '' }, [first], now, RULE(KHI));
    expect(second.orderNumber).toBe(2);
    expect(second.id).not.toBe(first.id); // the number is for people; the identity is separate and unique
  });
});

describe('order lists', () => {
  const a = { day: '2026-10-29', orderNumber: 1, createdAt: '2026-10-29T08:00:00.000Z' };
  const b = { day: '2026-10-29', orderNumber: 2, createdAt: '2026-10-29T09:00:00.000Z' };
  const old = { day: '2026-10-28', orderNumber: 9, createdAt: '2026-10-28T09:00:00.000Z' };
  const noon = new Date('2026-10-29T07:00:00Z'); // 12:00 in Karachi
  it('lists newest first and does not reorder the original', () => {
    const orders = [a, old, b];
    const shown = getOrdersForView(orders, 'all', noon, KHI);
    expect(shown.map((o) => o.orderNumber)).toEqual([2, 1, 9]);
    expect(orders[0]).toBe(a);
  });
  it('the today view shows only today\'s business day', () => {
    expect(getOrdersForView([a, old, b], 'today', noon, KHI)).toHaveLength(2);
  });
  it('who line', () => {
    expect(getOrderWhoLine({ orderType: 'dine-in', details: { tableNumber: 5 } })).toBe('Table 5');
    expect(getOrderWhoLine({ orderType: 'dine-in', details: { tableNumber: null } })).toBe('');
    expect(getOrderWhoLine({ orderType: 'dine-in', details: {} })).toBe('');
    expect(getOrderWhoLine({ orderType: 'takeaway', details: { customerName: 'Ali' } })).toBe('Ali');
    expect(getOrderWhoLine({ orderType: 'delivery', details: { phone: '0300' } })).toBe('0300');
  });
});

describe('order identity is separate from the readable number', () => {
  const draft = { items, orderType: 'takeaway', details: emptyDetails, discountType: 'amount', discountValue: '' };
  const now = new Date('2026-10-29T08:05:09.000Z');
  const ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

  it('the id does not contain the day or the number, and is unique every time', () => {
    const ids = new Set();
    let orders = [];
    for (let i = 0; i < 200; i += 1) {
      const order = buildOrder(draft, orders, now, RULE(KHI));
      expect(isGlobalOrderId(order.id)).toBe(true);
      expect(order.id).not.toContain(order.day);
      ids.add(order.id);
      orders = [...orders, order];
    }
    expect(ids.size).toBe(200);
    expect(orders[199].orderNumber).toBe(200);
  });
  it('uses the id made for this attempt when there is one', () => {
    expect(buildOrder({ ...draft, orderId: ID }, [], now, RULE(KHI)).id).toBe(ID);
  });
  it('refuses an id that is not a globally unique id (such as the old day-number form)', () => {
    expect(() => buildOrder({ ...draft, orderId: '2026-10-29-001' }, [], now, RULE(KHI))).toThrow(RangeError);
    expect(() => buildOrder(draft, [], now, { businessDayRule: KHI, createId: () => 'not-an-id' })).toThrow(RangeError);
  });
  it('terminals have their own number series: A-001 and B-001 on the same day do not clash', () => {
    const a1 = buildOrder(draft, [], now, { businessDayRule: KHI, terminalCode: 'A' });
    const b1 = buildOrder(draft, [a1], now, { businessDayRule: KHI, terminalCode: 'B' });
    const a2 = buildOrder(draft, [a1, b1], now, { businessDayRule: KHI, terminalCode: 'A' });
    const plain = buildOrder(draft, [a1, b1, a2], now, RULE(KHI));
    expect([a1, b1, a2, plain].map((o) => o.orderNumber)).toEqual([1, 1, 2, 1]);
    expect([a1, b1, a2, plain].map((o) => formatOrderNumber(o.orderNumber, o.terminalCode))).toEqual(['A-001', 'B-001', 'A-002', '#001']);
    expect(new Set([a1.id, b1.id, a2.id, plain.id]).size).toBe(4);
  });
  it('numbering for each series restarts with the business day', () => {
    const a = buildOrder(draft, [], new Date('2026-10-29T08:00:00Z'), { businessDayRule: KHI, terminalCode: 'A' });
    const next = buildOrder(draft, [a], new Date('2026-10-30T08:00:00Z'), { businessDayRule: KHI, terminalCode: 'A' });
    expect(next.orderNumber).toBe(1);
    expect(getNextOrderNumber([a], '2026-10-29', 'A')).toBe(2);
    expect(getNextOrderNumber([a], '2026-10-29', 'B')).toBe(1);
    expect(getNextOrderNumber([a], '2026-10-29')).toBe(1);
  });
  it('refuses options it does not know, so a mistake such as passing the rule directly is caught', () => {
    expect(() => buildOrder(draft, [], now, KHI)).toThrow(/option/);
    expect(() => buildOrder(draft, [], now, { terminal: 'A' })).toThrow(/option/);
  });
  it('refuses a terminal code that is not valid', () => {
    for (const bad of ['a', 'ABCD', '1', '', 'A-1']) {
      expect(() => buildOrder(draft, [], now, { businessDayRule: KHI, terminalCode: bad })).toThrow(RangeError);
    }
  });
  it('orders that have no terminalCode field (all older ones) count as the single plain series', () => {
    const older = { day: '2026-10-29', orderNumber: 4 };
    expect(getNextOrderNumber([older], '2026-10-29', null)).toBe(5);
    expect(getNextOrderNumber([older], '2026-10-29', 'A')).toBe(1);
  });
});

describe('the business-day rule is saved with each order, and a saved day is never recalculated', () => {
  const draft = { items, orderType: 'takeaway', details: emptyDetails, discountType: 'amount', discountValue: '' };
  it('records the rule that put the order into its day', () => {
    const night = new Date('2026-10-29T21:30:00Z'); // 02:30 on the 30th in Karachi
    const withFour = buildOrder(draft, [], night, RULE({ timeZone: 'Asia/Karachi', startHour: 4 }));
    const withZero = buildOrder(draft, [], night, RULE({ timeZone: 'Asia/Karachi', startHour: 0 }));
    expect(withFour.day).toBe('2026-10-29');
    expect(withFour.businessDayRule).toEqual({ timeZone: 'Asia/Karachi', startHour: 4 });
    expect(withZero.day).toBe('2026-10-30');
    expect(withZero.businessDayRule).toEqual({ timeZone: 'Asia/Karachi', startHour: 0 });
  });
  it('changing the setting later does not move orders that are already saved', () => {
    const night = new Date('2026-10-29T21:30:00Z');
    const saved = buildOrder(draft, [], night, RULE({ timeZone: 'Asia/Karachi', startHour: 4 }));
    // the restaurant later starts its day at midnight: the list for "today" uses each order's stored day
    const nextMorning = new Date('2026-10-30T06:00:00Z'); // 11:00 on the 30th
    expect(getOrdersForView([saved], 'today', nextMorning, { timeZone: 'Asia/Karachi', startHour: 0 })).toHaveLength(0);
    expect(saved.day).toBe('2026-10-29');
  });
});
