import { describe, it, expect } from 'vitest';
import { getPrintProblem, buildReceipt, buildKitchenTicket } from '../../src/utilis/printLogic.js';
import { formatPrice } from '../../src/utilis/formatPrice.js';
import { formatDateTime } from '../../src/utilis/formatDate.js';
import { migrateOrderToV2 } from '@pos-shared/orderSchema.js';

const good = () => ({
  schemaVersion: 2, id: '2026-10-29-007', day: '2026-10-29', orderNumber: 7, createdAt: '2026-10-29T08:05:00.000Z',
  status: 'new', orderType: 'dine-in', details: { tableNumber: 5 },
  items: [{ id: 6, name: 'Chicken Karahi (half)', unitPriceMinor: 160000, quantity: 1 }, { id: 12, name: 'Plain Naan', unitPriceMinor: 5000, quantity: 4 }],
  subtotalMinor: 180000, discount: { type: 'percent', percent: 10 }, discountAmountMinor: 18000, taxTotalMinor: 0, totalMinor: 162000,
});
const legacy = () => ({
  id: '2026-10-29-007', day: '2026-10-29', orderNumber: 7, createdAt: '2026-10-29T08:05:00.000Z',
  status: 'new', orderType: 'dine-in', details: { tableNumber: 5 },
  items: [{ id: 6, name: 'Chicken Karahi (half)', price: 1600, quantity: 1 }, { id: 12, name: 'Plain Naan', price: 50, quantity: 4 }],
  subtotal: 1800, discount: { type: 'percent', value: 10 }, discountAmount: 180, total: 1620,
});
const restaurant = { name: 'Restro', address: 'Main Road', phone: '', footerMessage: 'Thanks', paperWidthMm: 80 };

describe('getPrintProblem', () => {
  it('a good order is fine for both papers', () => {
    expect(getPrintProblem(good(), 'receipt')).toBe('');
    expect(getPrintProblem(good(), 'kitchen')).toBe('');
  });
  it('no order or no items is refused', () => {
    expect(getPrintProblem(null)).toMatch(/no order/);
    expect(getPrintProblem({ ...good(), items: [] })).toMatch(/no items/);
  });
  it('damaged items are refused on the receipt', () => {
    const o = good(); o.items[0].quantity = 0;
    expect(getPrintProblem(o)).toMatch(/damaged/);
    const p = good(); p.items[0].unitPriceMinor = -5;
    expect(getPrintProblem(p)).toMatch(/damaged/);
    const q = good(); q.items[0].unitPriceMinor = 'abc';
    expect(getPrintProblem(q)).toMatch(/damaged/);
    const r = good(); r.items[0].unitPriceMinor = 1600.5;
    expect(getPrintProblem(r)).toMatch(/damaged/);
  });
  it('a damaged PRICE never stops food reaching the kitchen (unreadable items still do)', () => {
    const p = good(); p.items[0].unitPriceMinor = 'abc';
    expect(getPrintProblem(p, 'kitchen')).toBe('');
    const q = good(); q.items[0].quantity = 0;
    expect(getPrintProblem(q, 'kitchen')).toMatch(/damaged/);
  });
  it('a receipt with totals that do not add up is refused, but the kitchen ticket still prints', () => {
    const o = good(); o.totalMinor = 1;
    expect(getPrintProblem(o, 'receipt')).toMatch(/do not add up/);
    expect(getPrintProblem(o, 'kitchen')).toBe('');
    const s = good(); s.subtotalMinor = 1;
    expect(getPrintProblem(s, 'receipt')).toMatch(/do not add up/);
    const d = good(); d.discountAmountMinor = 999999; d.totalMinor = 180000 - 999999;
    expect(getPrintProblem(d, 'receipt')).toMatch(/do not add up/);
  });
  it('tax is part of the total', () => {
    const t = good(); t.taxTotalMinor = 1500; t.totalMinor = 163500;
    expect(getPrintProblem(t, 'receipt')).toBe('');
    t.totalMinor = 162000;
    expect(getPrintProblem(t, 'receipt')).toMatch(/do not add up/);
  });
});

describe('receipt and kitchen ticket text', () => {
  it('formats prices with Rs and thousands separators', () => {
    expect(formatPrice(160000)).toBe('Rs 1,600');
    expect(formatPrice(0)).toBe('Rs 0');
    expect(formatPrice(160050)).toBe('Rs 1,600.50');
  });
  it('builds the receipt from the saved order', () => {
    const r = buildReceipt(good(), restaurant);
    expect(r).toMatchObject({
      restaurantName: 'Restro', orderNumber: '#007', typeLabel: 'Dine-in', detailLines: ['Table 5'],
      subtotal: 'Rs 1,800', total: 'Rs 1,620', tax: null,
      discount: { label: 'Discount (10%)', amount: '- Rs 180' },
    });
    expect(r.dateTime).toBe(formatDateTime('2026-10-29T08:05:00.000Z'));
    expect(r.items[0]).toMatchObject({ name: 'Chicken Karahi (half)', quantity: 1, unitPrice: 'Rs 1,600', lineTotal: 'Rs 1,600' });
    expect(r.items[1]).toMatchObject({ unitPrice: 'Rs 50', lineTotal: 'Rs 200' });
  });
  it('an OLD order, after conversion to paisa, prints exactly the same text the customer saw before', () => {
    const before = {
      subtotal: 'Rs 1,800', total: 'Rs 1,620', discount: { label: 'Discount (10%)', amount: '- Rs 180' },
      items: [
        { name: 'Chicken Karahi (half)', quantity: 1, unitPrice: 'Rs 1,600', lineTotal: 'Rs 1,600' },
        { name: 'Plain Naan', quantity: 4, unitPrice: 'Rs 50', lineTotal: 'Rs 200' },
      ],
    };
    const migrated = migrateOrderToV2(legacy());
    expect(getPrintProblem(migrated, 'receipt')).toBe('');
    const r = buildReceipt(migrated, restaurant);
    expect(r.subtotal).toBe(before.subtotal);
    expect(r.total).toBe(before.total);
    expect(r.discount).toEqual(before.discount);
    expect(r.items.map(({ name, quantity, unitPrice, lineTotal }) => ({ name, quantity, unitPrice, lineTotal }))).toEqual(before.items);
  });
  it('no discount line when there is no discount', () => {
    const o = good(); o.discount = { type: 'amount', valueMinor: 0 }; o.discountAmountMinor = 0; o.totalMinor = 180000;
    expect(buildReceipt(o, restaurant).discount).toBeNull();
  });
  it('shows a tax line when there is tax, so the receipt always adds up', () => {
    const o = good(); o.taxTotalMinor = 1500; o.totalMinor = 163500;
    expect(buildReceipt(o, restaurant).tax).toEqual({ label: 'Tax', amount: 'Rs 15' });
  });
  it('the readable number includes the terminal code once there is one', () => {
    const o = { ...good(), terminalCode: 'A' };
    expect(buildReceipt(o, restaurant).orderNumber).toBe('A-007');
    expect(buildKitchenTicket(o).orderNumber).toBe('A-007');
    expect(buildReceipt(good(), restaurant).orderNumber).toBe('#007');
  });
  it('a dine-in receipt with no table number just leaves the table line off', () => {
    const o = good(); o.details = { tableNumber: null };
    expect(buildReceipt(o, restaurant).detailLines).toEqual([]);
    expect(buildKitchenTicket(o).destination).toBe('');
  });
  it('the kitchen ticket has no prices and no phone or address', () => {
    const o = { ...good(), orderType: 'delivery', details: { phone: '03001234567', address: 'House 1' } };
    const t = buildKitchenTicket(o);
    expect(JSON.stringify(t)).not.toMatch(/Rs|0300|House/);
    expect(t.itemCount).toBe(5);
    expect(buildKitchenTicket(good()).destination).toBe('Table 5');
  });
});
