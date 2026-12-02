// The steps of placing an order and moving it forward, with the saving included.
// Plain functions (no React), so the important behaviour can be tested without a screen.
import { loadOrders, saveOrders } from './orderStorage.js';
import { buildOrder } from './orderLogic.js';
import { advanceOrder } from './statusLogic.js';

// Returns { order, orders }.
//  - saved:      order is the new order, orders is the updated list
//  - not saved:  order is null (the caller keeps the cart), orders is the list as it was
// Storage is re-read first so two open tabs cannot hand out the same number.
// If draft.orderId is an order that is ALREADY saved (a double tap, a repeated attempt), that order is
// returned and nothing new is saved, so one attempt can never make two orders.
// options: { businessDayRule, terminalCode, createId } (see buildOrder)
export const placeOrderRecord = (draft, now = new Date(), options = {}) => {
  const current = loadOrders();
  const already = draft.orderId ? current.find((order) => order.id === draft.orderId) : undefined;
  if (already) return { order: already, orders: current };

  const order = buildOrder(draft, current, now, options);
  const updated = [...current, order];

  if (!saveOrders(updated)) return { order: null, orders: current };
  return { order, orders: updated };
};

// Moves an order to its next status. Returns { result, orders }.
// result: 'ok' | 'changed' | 'failed' | 'not-found' | 'finished'
// orders: the list the screen should now show, or null if it should stay as it is.
// expectedStatus is the status the cashier SAW when pressing the button. If another tab changed
// the order meanwhile, we refuse (and show the latest), so a step is never skipped.
export const advanceOrderRecord = (orderId, expectedStatus, now = new Date()) => {
  const current = loadOrders();
  const index = current.findIndex((order) => order.id === orderId);
  if (index === -1) return { result: 'not-found', orders: current };
  if (current[index].status !== expectedStatus) return { result: 'changed', orders: current };

  const advanced = advanceOrder(current[index], now);
  if (!advanced) return { result: 'finished', orders: null };

  const updated = current.map((order, i) => (i === index ? advanced : order));
  if (!saveOrders(updated)) return { result: 'failed', orders: null }; // nothing changed
  return { result: 'ok', orders: updated };
};
