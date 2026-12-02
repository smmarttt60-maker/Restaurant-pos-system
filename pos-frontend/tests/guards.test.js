import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, extname } from 'node:path';
import { menuItems } from '../src/constants/menuItems.js';
import { isMinorAmount } from '@pos-shared/money.js';

// Source files only (not pictures).
const root = fileURLToPath(new URL('../src', import.meta.url));
const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === 'assets' ? [] : walk(full);
    return ['.js', '.jsx'].includes(extname(full)) ? [full] : [];
  });
const files = walk(root).map((file) => ({ file: file.replace(root, 'src'), text: readFileSync(file, 'utf8') }));

describe('money guards: old rupee fields must not creep back in', () => {
  it('finds the source files', () => {
    expect(files.length).toBeGreaterThan(30);
  });
  it('nothing reads the old rupee field names on dishes or orders', () => {
    const banned = [
      [/\.price\b/, 'a dish or line price (use priceMinor / unitPriceMinor)'],
      [/\b(order|placedOrder)\.(subtotal|discountAmount|total)\b/, 'an old order money field (use subtotalMinor / discountAmountMinor / totalMinor)'],
    ];
    const hits = [];
    for (const { file, text } of files) {
      for (const [pattern, why] of banned) if (pattern.test(text)) hits.push(`${file}: ${why}`);
    }
    expect(hits).toEqual([]);
  });
  it('order ids are never built from the day and number again, and every readable number passes its terminal code', () => {
    const hits = [];
    for (const { file, text } of files) {
      if (/\$\{day\}-/.test(text)) hits.push(`${file}: builds an id from the day (use createOrderId)`);
      if (/formatOrderNumber\(\s*[\w.]+\.orderNumber\s*\)/.test(text)) hits.push(`${file}: formatOrderNumber without the terminal code`);
    }
    expect(hits).toEqual([]);
  });
  it('the business-day rule is read only through restaurantSettings.js', () => {
    const hits = files
      .filter(({ file, text }) => !file.endsWith('restaurantSettings.js') && !file.endsWith('restaurantInfo.js') && /businessDayStartHour/.test(text))
      .map(({ file }) => file);
    expect(hits).toEqual([]);
  });
  it('shared rules are imported through the @pos-shared alias, never by relative path', () => {
    const hits = files.filter(({ text }) => /from\s+['"][./]+\/pos-shared/.test(text)).map(({ file }) => file);
    expect(hits).toEqual([]);
  });
  it('every dish has a positive whole-paisa price in whole rupees', () => {
    expect(menuItems.length).toBeGreaterThan(10);
    for (const item of menuItems) {
      expect(isMinorAmount(item.priceMinor), item.name).toBe(true);
      expect(item.priceMinor, item.name).toBeGreaterThan(0);
      expect(item.priceMinor % 100, item.name).toBe(0);
      expect(item).not.toHaveProperty('price');
    }
    expect(new Set(menuItems.map((i) => i.id)).size).toBe(menuItems.length);
  });
  it('known menu prices were converted correctly (spot checks)', () => {
    const byName = Object.fromEntries(menuItems.map((i) => [i.name, i.priceMinor]));
    expect(byName['Chicken Biryani']).toBe(45000);
    expect(byName['Plain Naan']).toBe(5000);
    expect(byName['Chicken Karahi (half)']).toBe(160000);
    expect(byName['Rogan Josh']).toBe(180000);
  });
});
