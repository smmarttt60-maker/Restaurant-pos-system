import { getSubtotal } from './cartLogic.js';
import { resolveBusinessDayRule } from './restaurantSettings.js';
import { CURRENCY } from '@pos-shared/money.js';
import {
  calculateDiscountAmountMinor,
  calculateTotalMinor,
  describeDiscount,
  validateDiscountInput,
} from '@pos-shared/orderRules.js';
import { getBusinessDay } from '@pos-shared/businessDay.js';
import { ORDER_SCHEMA_VERSION } from '@pos-shared/orderSchema.js';
import { createOrderId, isGlobalOrderId, isInNumberSeries, isTerminalCode, formatOrderNumber } from '@pos-shared/orderIdentity.js';

export { formatOrderNumber };

// Order rules as plain functions (no React), so they are easy to test.
// ALL money is in PAISA (whole numbers; 100 paisa = Rs 1). The shared maths lives in pos-shared.

// ---------- Validation ----------

// Pakistani mobile numbers: 0300-1234567, 03001234567, +923001234567, 3001234567
const normalizePhone = (phone) => phone.replace(/[\s-]/g, '');
const isValidMobile = (phone) => /^(\+92|0092|92|0)?3\d{9}$/.test(normalizePhone(phone));

// Checks the whole order. Returns an object of problems, e.g. { phone: '...' }.
// An EMPTY object means the order is valid.
export const validateOrder = ({ items, orderType, details, subtotalMinor, discountType, discountValue }) => {
  const errors = {};

  if (items.length === 0) errors.cart = 'Add at least one dish.';

  // The table number is OPTIONAL, but if one is typed it must make sense.
  if (orderType === 'dine-in') {
    const table = details.tableNumber.trim();
    if (table !== '' && (!/^\d+$/.test(table) || Number(table) < 1 || Number(table) > 999)) {
      errors.tableNumber = 'Enter a table number from 1 to 999, or leave it empty.';
    }
  }

  if (orderType === 'delivery') {
    if (!isValidMobile(details.phone)) {
      errors.phone = 'Enter a valid mobile number, e.g. 0300 1234567.';
    }
    if (details.address.trim().length < 5) {
      errors.address = 'Enter the delivery address.';
    }
  }

  const discountError = validateDiscountInput(subtotalMinor, discountType, discountValue);
  if (discountError) errors.discount = discountError;

  return errors;
};

// ---------- Placing an order ----------

// The restaurant's business day for a moment in time, as "2026-10-29".
// It follows the RESTAURANT's clock and its own start hour (see restaurantSettings.js), not the computer's midnight.
// Used to restart numbering each business day and for the "today" list.
export const getDayKey = (date, rule = resolveBusinessDayRule()) => getBusinessDay(date, rule);

// The next number a terminal gives out for a business day: one more than the highest already used in that
// terminal's series that day, or 1. (terminalCode null = the single series used until terminals have codes.)
// This number is for PEOPLE. The order's identity is its id, which never depends on it.
export const getNextOrderNumber = (orders, dayKey, terminalCode = null) => {
  const numbers = orders
    .filter((order) => isInNumberSeries(order, dayKey, terminalCode))
    .map((order) => order.orderNumber);
  return numbers.length === 0 ? 1 : Math.max(...numbers) + 1;
};

// Keep only the details that belong to this order type. An empty table number is saved as null.
const pickDetails = (orderType, details) => {
  if (orderType === 'dine-in') {
    const table = details.tableNumber.trim();
    return { tableNumber: table === '' ? null : Number(table) };
  }
  if (orderType === 'takeaway') return { customerName: details.customerName.trim() };
  return { phone: details.phone.trim(), address: details.address.trim() };
};

const BUILD_OPTIONS = ['businessDayRule', 'terminalCode', 'createId'];

// Turns what is on screen into a finished order record (schema version 2, money in paisa).
// It is a SNAPSHOT: dish names and prices are copied in, so changing the menu
// later never changes an old order. Totals are recalculated here from the
// items, so the saved numbers always add up.
//
// IDENTITY: the order gets a globally unique id (draft.orderId if the caller made one for this attempt,
// otherwise a new one). The readable number (#007, later A-007) is separate and restarts every business day.
// options: { businessDayRule, terminalCode, createId } (all optional)
// The business-day rule USED is saved on the order, so the day it was put in can always be explained later,
// even after the restaurant changes its setting. A saved order's day is never recalculated.
// taxLines / taxTotalMinor / invoice are RESERVED for tax-authority invoicing. They are empty for now.
export const buildOrder = (draft, existingOrders, now, options = {}) => {
  const { items, orderType, details, discountType, discountValue } = draft;
  const unknown = Object.keys(options).filter((key) => !BUILD_OPTIONS.includes(key));
  if (unknown.length > 0) throw new RangeError(`Unknown option for buildOrder: ${unknown.join(', ')}`);
  const { businessDayRule = resolveBusinessDayRule(), terminalCode = null, createId = createOrderId } = options;
  if (terminalCode !== null && !isTerminalCode(terminalCode)) throw new RangeError('The terminal code is not valid.');

  const id = draft.orderId ?? createId();
  if (!isGlobalOrderId(id)) throw new RangeError('An order id must be a globally unique id.');

  const day = getDayKey(now, businessDayRule);
  const orderNumber = getNextOrderNumber(existingOrders, day, terminalCode);

  const copiedItems = items.map((item) => ({
    id: item.id,
    name: item.name,
    unitPriceMinor: item.unitPriceMinor,
    quantity: item.quantity,
    taxCategoryId: null,
  }));
  const subtotalMinor = getSubtotal(copiedItems);
  const discountAmountMinor = calculateDiscountAmountMinor(subtotalMinor, discountType, discountValue);

  return {
    schemaVersion: ORDER_SCHEMA_VERSION,
    id,
    day,
    businessDayRule: { timeZone: businessDayRule.timeZone, startHour: businessDayRule.startHour },
    orderNumber,
    terminalCode,
    createdAt: now.toISOString(),
    status: 'new',
    statusHistory: [{ status: 'new', at: now.toISOString() }],
    source: 'pos',
    currency: CURRENCY,
    orderType,
    details: pickDetails(orderType, details),
    items: copiedItems,
    subtotalMinor,
    discount: describeDiscount(discountType, discountValue),
    discountAmountMinor,
    taxLines: [],
    taxTotalMinor: 0,
    totalMinor: calculateTotalMinor(subtotalMinor, discountAmountMinor, 0),
    invoice: null,
  };
};

// ---------- Order history ----------

// Which orders to list, newest first. view is 'today' or 'all'.
// [...shown] makes a copy, because sort() would otherwise reorder the saved list itself.
export const getOrdersForView = (orders, view, now, rule = resolveBusinessDayRule()) => {
  const todayKey = getDayKey(now, rule);
  const shown = view === 'today' ? orders.filter((order) => order.day === todayKey) : orders;
  return [...shown].sort(
    (a, b) =>
      (b.createdAt ?? '').localeCompare(a.createdAt ?? '') || b.orderNumber - a.orderNumber
  );
};

// The extra detail shown beside the order type:
// "Table 5", the customer's name, or the delivery phone number.
export const getOrderWhoLine = (order) => {
  const details = order.details ?? {};
  if (order.orderType === 'dine-in') return details.tableNumber ? `Table ${details.tableNumber}` : '';
  if (order.orderType === 'takeaway') return details.customerName || '';
  return details.phone || '';
};
