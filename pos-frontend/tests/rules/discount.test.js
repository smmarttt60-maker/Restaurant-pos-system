import { describe, it, expect } from 'vitest';
import fixture from '../fixtures/discount-rounding.json' with { type: 'json' };
import { buildOrder } from '../../src/utilis/orderLogic.js';

const decode = (v) => (v === '__NaN__' ? NaN : v === '__undefined__' ? undefined : v);
const details = { tableNumber: '', customerName: '', phone: '', address: '' };
const settings = { timeZone: 'Asia/Karachi', startHour: 4 };
const now = new Date('2026-10-29T08:00:00Z');

// The whole-rupee discount rule, checked all the way through to the saved order.
describe('the whole-rupee discount rule, end to end (900 recorded cases from the old code)', () => {
  it('every saved order carries exactly the discount the old code gave, in paisa', () => {
    for (const [subtotalRupees, type, value, expectedRupees] of fixture.rows) {
      const order = buildOrder(
        {
          items: [{ id: 1, name: 'Dish', unitPriceMinor: subtotalRupees * 100, quantity: 1 }],
          orderType: 'takeaway', details, discountType: type, discountValue: decode(value),
        },
        [], now, { businessDayRule: settings }
      );
      expect(order.discountAmountMinor, `Rs ${subtotalRupees} ${type} ${value}`).toBe(expectedRupees * 100);
      expect(order.totalMinor).toBe(subtotalRupees * 100 - expectedRupees * 100);
    }
  });
  it('10% of Rs 455 is Rs 46 on a real order', () => {
    const order = buildOrder(
      { items: [{ id: 1, name: 'Dish', unitPriceMinor: 45500, quantity: 1 }], orderType: 'takeaway', details, discountType: 'percent', discountValue: '10' },
      [], now, { businessDayRule: settings }
    );
    expect(order.discountAmountMinor).toBe(4600);
    expect(order.totalMinor).toBe(40900);
  });
});
