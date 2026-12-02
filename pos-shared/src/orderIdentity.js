// Order IDENTITY is separate from the order NUMBER:
//   id            the internal identity. Globally unique, never reused, never changes, carries no meaning.
//                 It is made on the device the moment the cashier presses "Place order"
//                 (a random version-4 UUID), so two terminals can never create the same one.
//   orderNumber   the short number people say out loud, e.g. 7. It restarts each business day.
//   terminalCode  which terminal's number series it belongs to (null for now; "A", "B", ... later),
//                 so the readable label becomes A-007 or B-007 and the two terminals never clash.
// An order is found by its id. (day, terminalCode, orderNumber) is only unique for people, not for the system.

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const TERMINAL_CODE = /^[A-Z][A-Z0-9]{0,2}$/;

// True for an id made by createOrderId. Orders saved before this change have ids like "2026-10-28-001",
// which are only unique inside one browser; this tells the two kinds apart.
export const isGlobalOrderId = (value) => typeof value === 'string' && UUID_V4.test(value);

export const isTerminalCode = (value) => typeof value === 'string' && TERMINAL_CODE.test(value);

// The browser's secure random generator. There is deliberately NO fallback to Math.random:
// a guessable or repeatable id is worse than no id.
const secureRandomValues = (bytes) => {
  const source = globalThis.crypto;
  if (!source || typeof source.getRandomValues !== 'function') {
    throw new Error('A secure random source is not available, so an order id cannot be created.');
  }
  return source.getRandomValues(bytes);
};

// Makes a new random id, e.g. "3f2b8c1e-5d4a-4e7b-9a10-2c6d8e0f1a3b".
// getRandomValues can be replaced in tests.
export const createOrderId = (getRandomValues = secureRandomValues) => {
  const bytes = new Uint8Array(16);
  getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // standard variant
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

// What people see and say: 7 -> "#007"; with a terminal code, 7 and "A" -> "A-007".
export const formatOrderNumber = (number, terminalCode = null) =>
  `${terminalCode ? `${terminalCode}-` : '#'}${String(number).padStart(3, '0')}`;

// Does this order belong to the number series of that business day and terminal?
// A missing terminalCode (every older order) means "no terminal", the same series as null.
export const isInNumberSeries = (order, day, terminalCode = null) =>
  order.day === day && (order.terminalCode ?? null) === terminalCode;
