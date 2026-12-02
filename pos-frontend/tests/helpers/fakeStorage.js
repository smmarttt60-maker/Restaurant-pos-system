// A tiny in-memory stand-in for the browser's localStorage, with ways to make it misbehave.
export class FakeStorage {
  constructor({ quotaChars = Infinity } = {}) {
    this.data = new Map();
    this.quotaChars = quotaChars;
    this.failKeys = new Set(); // keys that refuse to be written
    this.blocked = false; // simulates storage being switched off
  }
  get length() { return this.data.size; }
  key(i) { return [...this.data.keys()][i] ?? null; }
  getItem(k) {
    if (this.blocked) throw new Error('storage blocked');
    return this.data.has(k) ? this.data.get(k) : null;
  }
  setItem(k, v) {
    if (this.blocked) throw new Error('storage blocked');
    if (this.failKeys.has(k)) throw new Error('QuotaExceededError');
    const used = [...this.data.entries()].reduce((s, [kk, vv]) => s + (kk === k ? 0 : kk.length + vv.length), 0);
    if (used + k.length + String(v).length > this.quotaChars) throw new Error('QuotaExceededError');
    this.data.set(k, String(v));
  }
  removeItem(k) { this.data.delete(k); }
  keys() { return [...this.data.keys()]; }
}
