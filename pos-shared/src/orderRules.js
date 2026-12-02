import { MINOR_PER_MAJOR, isMinorAmount } from './money.js';

// Order maths, all in integer paisa. No React, no browser, no storage.

export const lineTotalMinor = (item) => item.unitPriceMinor * item.quantity;
export const sumLinesMinor = (items) => items.reduce((sum, item) => sum + lineTotalMinor(item), 0);

// How many paisa are taken off. Always between 0 and the subtotal, so the total can never go negative.
//
// BUSINESS RULE (kept exactly as before the switch to paisa): the discount is a WHOLE-RUPEE amount.
//  - a percentage is worked out and then rounded to the nearest whole rupee (10% of Rs 455 = Rs 46)
//  - a fixed amount is typed in whole rupees
// The arithmetic below deliberately repeats the old rupee formula step by step, so that every result
// is identical to the old one (tests/fixtures/discount-rounding.json holds 900 recorded cases).
export const calculateDiscountAmountMinor = (subtotalMinor, discountType, discountValue) => {
  const value = Number(discountValue);
  if (!Number.isFinite(value) || value <= 0) return 0;

  if (discountType === 'percent') {
    const subtotalRupees = subtotalMinor / MINOR_PER_MAJOR;
    const wholeRupees = Math.round((subtotalRupees * value) / 100);
    return Math.min(wholeRupees * MINOR_PER_MAJOR, subtotalMinor);
  }
  return Math.min(Math.round(value) * MINOR_PER_MAJOR, subtotalMinor);
};

export const calculateTotalMinor = (subtotalMinor, discountAmountMinor, taxTotalMinor = 0) =>
  subtotalMinor - discountAmountMinor + taxTotalMinor;

// What is saved on the order about the discount: how it was entered, not how much it came to.
export const describeDiscount = (discountType, discountValue) => {
  const value = Number(discountValue);
  const entered = Number.isFinite(value) && value > 0 ? value : 0;
  return discountType === 'percent'
    ? { type: 'percent', percent: entered }
    : { type: 'amount', valueMinor: Math.round(entered) * MINOR_PER_MAJOR };
};

// Returns '' if the typed discount is fine, otherwise a message for the cashier.
// `discountValue` is what was typed: percent for 'percent', whole rupees for 'amount'.
export const validateDiscountInput = (subtotalMinor, discountType, discountValue) => {
  const text = String(discountValue).trim();
  if (text === '') return '';

  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) return 'Enter a valid discount.';
  if (discountType === 'percent' && value > 100) return 'Percentage cannot be more than 100.';
  if (discountType === 'amount') {
    if (!Number.isInteger(value)) return 'Enter whole rupees.';
    if (value * MINOR_PER_MAJOR > subtotalMinor) return 'Discount cannot be more than the subtotal.';
  }
  return '';
};

// True when the order's saved numbers agree with each other:
// lines add up to the subtotal, the discount is within the subtotal, and
// total = subtotal - discount + tax. Used before printing and when checking imported data.
export const checkOrderTotals = (order) => {
  if (!order || !Array.isArray(order.items)) return false;
  const itemsTotal = order.items.reduce((sum, item) => sum + item.unitPriceMinor * item.quantity, 0);
  const discount = order.discountAmountMinor ?? 0;
  const tax = order.taxTotalMinor ?? 0;
  return (
    isMinorAmount(order.subtotalMinor) &&
    order.subtotalMinor === itemsTotal &&
    isMinorAmount(discount) &&
    isMinorAmount(tax) &&
    discount <= order.subtotalMinor &&
    order.totalMinor === order.subtotalMinor - discount + tax
  );
};
