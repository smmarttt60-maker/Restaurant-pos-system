import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { createPlatformRepository } from '../src/db/platformRepository.js';
import { Restaurant } from '../src/db/models/index.js';
import { isDuplicateKeyError } from '../src/db/errors.js';
import { connectTestDatabase, clearAll } from './helpers/testDb.js';

const platform = createPlatformRepository();

beforeAll(connectTestDatabase);
afterAll(async () => {
  await mongoose.disconnect();
});
beforeEach(clearAll);

describe('platform repository (finding the restaurant someone signs in to)', () => {
  it('creates a restaurant and returns a plain object', async () => {
    const r = await platform.create({ code: 'karachi-grill', name: 'Karachi Grill' });
    expect(r._id).toBeTruthy();
    expect(r.save).toBeUndefined();
    expect(r.status).toBe('active');
  });

  it('finds an active restaurant by code, ignoring letter case and spaces', async () => {
    await platform.create({ code: 'karachi-grill', name: 'Karachi Grill' });
    for (const typed of ['karachi-grill', 'KARACHI-GRILL', '  Karachi-Grill  ']) {
      expect((await platform.findActiveByCode(typed))?.code).toBe('karachi-grill');
    }
  });

  it('does not find a suspended restaurant (nobody can sign in to it)', async () => {
    await platform.create({ code: 'closed-place', name: 'Closed', status: 'suspended' });
    expect(await platform.findActiveByCode('closed-place')).toBeNull();
  });

  it('finds nothing for unknown codes', async () => {
    expect(await platform.findActiveByCode('nobody-here')).toBeNull();
  });

  it.each([undefined, null, '', '   ', 123, {}, [], { $ne: null }, { $gt: '' }, ['karachi-grill'], "a'b", '$ne', 'x'.repeat(100), 'has space', true])(
    'treats the malformed code %j as "not found" without querying or crashing',
    async (code) => {
      await platform.create({ code: 'karachi-grill', name: 'Karachi Grill' });
      await expect(platform.findActiveByCode(code)).resolves.toBeNull();
    }
  );

  it('findById works for real IDs and returns null for anything else', async () => {
    const r = await platform.create({ code: 'karachi-grill', name: 'Karachi Grill' });
    expect((await platform.findById(r._id))._id.equals(r._id)).toBe(true);
    expect((await platform.findById(String(r._id)))._id.equals(r._id)).toBe(true);
    for (const bad of [undefined, null, 'abc', 123, { $ne: null }, '', 'z'.repeat(24)]) {
      expect(await platform.findById(bad)).toBeNull();
    }
  });

  it('refuses a duplicate code', async () => {
    await platform.create({ code: 'karachi-grill', name: 'A' });
    const error = await platform.create({ code: 'KARACHI-GRILL', name: 'B' }).then(() => null, (e) => e);
    expect(isDuplicateKeyError(error)).toBe(true);
    expect(await Restaurant.countDocuments()).toBe(1);
  });

  it('offers only restaurant lookups: nothing for staff or orders', () => {
    expect(Object.keys(platform).sort()).toEqual(['create', 'findActiveByCode', 'findById']);
  });
});
