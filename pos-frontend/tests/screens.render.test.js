import { describe, it, expect, beforeEach } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FakeStorage } from './helpers/fakeStorage.js';
import CartProvider from '../src/context/CartProvider.jsx';
import { PrintContext } from '../src/context/PrintContext.js';
import MenuCard from '../src/components/menu/MenuCard.jsx';
import CartItem from '../src/components/menu/CartItem.jsx';
import OrderCard from '../src/components/orders/OrderCard.jsx';
import OrderDetailModal from '../src/components/orders/OrderDetailModal.jsx';
import Receipt from '../src/components/print/Receipt.jsx';
import { menuItems } from '../src/constants/menuItems.js';
import { RESTAURANT_INFO } from '../src/constants/restaurantInfo.js';

// These draw the real screens to text (no browser needed) to prove the amounts shown are right.
// They do NOT test clicking or layout: that still needs a person with a phone, tablet and PC.
const order = () => ({
  schemaVersion: 2, id: '2026-10-29-007', day: '2026-10-29', orderNumber: 7, createdAt: '2026-10-29T08:05:00.000Z',
  status: 'new', statusHistory: [{ status: 'new', at: '2026-10-29T08:05:00.000Z' }], orderType: 'dine-in', details: { tableNumber: 5 },
  items: [{ id: 6, name: 'Chicken Karahi (half)', unitPriceMinor: 160000, quantity: 1 }, { id: 12, name: 'Plain Naan', unitPriceMinor: 5000, quantity: 4 }],
  subtotalMinor: 180000, discount: { type: 'percent', percent: 10 }, discountAmountMinor: 18000, taxTotalMinor: 0, totalMinor: 162000,
});
const printContext = { printDocument: () => '' };

beforeEach(() => {
  globalThis.localStorage = new FakeStorage();
});

describe('what the screens show', () => {
  it('a menu card shows the dish price in rupees', () => {
    const biryani = menuItems.find((i) => i.name === 'Chicken Biryani');
    const html = renderToStaticMarkup(h(CartProvider, null, h(MenuCard, { item: biryani })));
    expect(html).toContain('Rs 450');
    expect(html).not.toContain('45,000');
  });
  it('a cart line shows quantity times price', () => {
    const html = renderToStaticMarkup(h(CartProvider, null, h(CartItem, { item: { id: 1, name: 'Chicken Biryani', unitPriceMinor: 45000, quantity: 2 } })));
    expect(html).toContain('Rs 900');
  });
  it('an order card shows the order total', () => {
    const html = renderToStaticMarkup(h(OrderCard, { order: order(), onSelect: () => {}, onAdvance: () => {}, showDate: false }));
    expect(html).toContain('Rs 1,620');
    expect(html).toContain('#007');
  });
  it('the order detail pop-up shows every amount and the discount percentage', () => {
    const html = renderToStaticMarkup(
      h(PrintContext.Provider, { value: printContext }, h(OrderDetailModal, { order: order(), onClose: () => {}, onAdvance: () => {} }))
    );
    for (const text of ['Rs 1,600', 'Rs 200', 'Rs 1,800', 'Discount (10%)', '- Rs 180', 'Rs 1,620', 'Table 5']) expect(html).toContain(text);
  });
  it('a dine-in order saved without a table number shows no "Table" line', () => {
    const o = order(); o.details = { tableNumber: null };
    const html = renderToStaticMarkup(
      h(PrintContext.Provider, { value: printContext }, h(OrderDetailModal, { order: o, onClose: () => {}, onAdvance: () => {} }))
    );
    expect(html).not.toContain('Table');
  });
  it('the receipt shows the same amounts', () => {
    const html = renderToStaticMarkup(h(Receipt, { order: order(), restaurant: RESTAURANT_INFO }));
    for (const text of ['Rs 1,800', 'Discount (10%)', '- Rs 180', 'Rs 1,620', 'Rs 1,600', 'Rs 50']) expect(html).toContain(text);
  });
  it('the receipt shows a tax line when there is tax', () => {
    const o = order(); o.taxTotalMinor = 1500; o.totalMinor = 163500;
    const html = renderToStaticMarkup(h(Receipt, { order: o, restaurant: RESTAURANT_INFO }));
    expect(html).toContain('Tax');
    expect(html).toContain('Rs 1,635');
  });
});
