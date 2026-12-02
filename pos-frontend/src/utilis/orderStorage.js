// Saves orders in the browser (localStorage) for now.
// They survive a page refresh, but live only on this computer and browser.
// When the local database (Dexie) arrives, this file becomes the one-time importer.
//
// The rule of this file: NOTHING IS SILENTLY DESTROYED.
//  - A record we do not recognise is hidden from the app but stays in storage on every save.
//  - Unreadable (corrupt) storage is copied aside before anything new is written over it.
//  - If a safety copy cannot be made, we refuse to save rather than overwrite.
//
// Orders saved before the switch to paisa (no schemaVersion) hold whole RUPEES. They are converted
// to paisa as they are read. Before the first save that would write converted orders back, the
// original text is kept once under LEGACY_BACKUP_KEY, and it is never overwritten.
import { isLegacyOrder, migrateOrderToV2 } from '@pos-shared/orderSchema.js';

const KEY = 'pos.orders.v1';
const CORRUPT_PREFIX = `${KEY}.corrupt.`;
const LEGACY_BACKUP_KEY = `${KEY}.legacy-rupees-backup`;

// What the rest of the app is willing to work with.
const looksLikeOrder = (order) =>
  Boolean(order) && typeof order === 'object' && typeof order.day === 'string' && Number.isInteger(order.orderNumber);

// A short fingerprint of a piece of text, used to give each distinct corrupt copy its own key.
const fingerprint = (text) => {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${text.length.toString(36)}-${hash.toString(36)}`;
};

// What is in storage right now: { state, raw, list }
//   state 'empty' | 'ok' | 'corrupt' | 'unavailable'
const readStored = () => {
  let raw;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return { state: 'unavailable', raw: null, list: [] };
  }
  if (raw === null) return { state: 'empty', raw: null, list: [] };
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { state: 'corrupt', raw, list: [] };
    return { state: 'ok', raw, list: parsed };
  } catch {
    return { state: 'corrupt', raw, list: [] };
  }
};

// Keeps a copy of unreadable text under its own key. Returns true once a copy exists.
// The same text is never copied twice, and an existing copy is never overwritten.
const backUpCorrupt = (raw) => {
  try {
    const base = `${CORRUPT_PREFIX}${fingerprint(raw)}`;
    for (let n = 0; n < 50; n += 1) {
      const key = n === 0 ? base : `${base}-${n}`;
      const existing = localStorage.getItem(key);
      if (existing === raw) return true; // already kept
      if (existing === null) {
        localStorage.setItem(key, raw);
        return true;
      }
      // same fingerprint but different text (very rare): try the next key
    }
    return false;
  } catch {
    return false;
  }
};

// Keeps the original text of a list that still contains rupee-format orders. Returns true once a copy exists.
const backUpLegacy = (raw) => {
  try {
    const existing = localStorage.getItem(LEGACY_BACKUP_KEY);
    if (existing !== null) return true; // the first copy is the one that matters; never replace it
    localStorage.setItem(LEGACY_BACKUP_KEY, raw);
    return true;
  } catch {
    return false;
  }
};

export const loadOrders = () => {
  const { state, raw, list } = readStored();
  if (state === 'corrupt') backUpCorrupt(raw); // best effort here; saveOrders insists on it
  return list.filter(looksLikeOrder).map(migrateOrderToV2);
};

// Returns true if saved, false if it was NOT saved (storage full / blocked / no safe copy possible).
// `orders` is the list of recognised orders. Records we did not recognise are carried forward untouched.
export const saveOrders = (orders) => {
  const { state, raw, list } = readStored();

  let toWrite = orders;
  if (state === 'ok') {
    const hasLegacyOrders = list.some((record) => looksLikeOrder(record) && isLegacyOrder(record));
    if (hasLegacyOrders && !backUpLegacy(raw)) return false; // keep the rupee originals before converting them
    toWrite = [...orders, ...list.filter((record) => !looksLikeOrder(record))];
  } else if (state === 'corrupt' && !backUpCorrupt(raw)) {
    return false; // we could not keep a copy, so we must not overwrite it
  }

  try {
    localStorage.setItem(KEY, JSON.stringify(toWrite));
    return true;
  } catch {
    return false;
  }
};

// How many stored records the app cannot read (kept safe, but not shown). For a warning on screen later.
export const getUnreadableRecordCount = () => {
  const { state, list } = readStored();
  return state === 'ok' ? list.filter((record) => !looksLikeOrder(record)).length : 0;
};

// The safety copies of corrupt storage, for support and recovery: [{ key, raw }]
export const listCorruptBackups = () => {
  const found = [];
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(CORRUPT_PREFIX)) found.push({ key, raw: localStorage.getItem(key) });
    }
  } catch {
    /* storage unavailable: nothing to list */
  }
  return found;
};
