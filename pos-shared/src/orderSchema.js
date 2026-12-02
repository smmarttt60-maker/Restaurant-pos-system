import { CURRENCY, MINOR_PER_MAJOR } from './money.js';

// Version 1 orders (saved before the switch to paisa) stored whole RUPEES in fields called
// price, subtotal, discountAmount and total. Version 2 stores PAISA in fields whose names end in Minor.
export const ORDER_SCHEMA_VERSION = 2;

// A damaged value stays damaged (it is not invented or "fixed"), so printing can refuse it.
const toMinor = (value) => (typeof value === 'number' && Number.isFinite(value) ? Math.round(value * MINOR_PER_MAJOR) : value);

const migrateDiscount = (discount) => {
  const value = Number(discount?.value);
  const entered = Number.isFinite(value) && value > 0 ? value : 0;
  return discount?.type === 'percent'
    ? { type: 'percent', percent: entered }
    : { type: 'amount', valueMinor: Math.round(entered) * MINOR_PER_MAJOR };
};

// Turns an old (rupee) order into a version-2 (paisa) order. Returns a NEW object; never changes the input.
// The saved totals are converted, not recalculated, so an old receipt shows exactly what the customer was told.
// An order that is already version 2 (or newer) is returned unchanged.
export const migrateOrderToV2 = (order) => {
  if (!order || typeof order !== 'object' || order.schemaVersion !== undefined) return order;

  const { items, subtotal, discount, discountAmount, total, ...rest } = order;
  return {
    ...rest,
    schemaVersion: ORDER_SCHEMA_VERSION,
    migratedFromVersion: 1,
    source: 'pos',
    currency: CURRENCY,
    // The old id ("2026-10-28-001") is KEPT as the id, so nothing that refers to it breaks. It is only unique
    // inside the browser it was made in, so legacyId marks it for re-keying when the local database
    // and device identity arrive (the old value stays available there).
    legacyId: rest.id,
    terminalCode: null,
    // Old orders were put into days by the computer's midnight, and did not record a rule.
    businessDayRule: null,
    items: Array.isArray(items)
      ? items.map((item) =>
          item && typeof item === 'object'
            ? { id: item.id, name: item.name, unitPriceMinor: toMinor(item.price), quantity: item.quantity, taxCategoryId: null }
            : item
        )
      : items,
    subtotalMinor: toMinor(subtotal),
    discount: migrateDiscount(discount),
    discountAmountMinor: toMinor(discountAmount ?? 0),
    taxLines: [],
    taxTotalMinor: 0,
    totalMinor: toMinor(total),
    invoice: null,
  };
};

// True for an order saved before the switch to paisa.
export const isLegacyOrder = (order) => Boolean(order) && typeof order === 'object' && order.schemaVersion === undefined;
