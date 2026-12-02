import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { Restaurant, User } from '../src/db/models/index.js';
import { RESERVED_CODES } from '../src/db/models/restaurant.model.js';
import { isDuplicateKeyError } from '../src/db/errors.js';
import { connectTestDatabase, clearAll } from './helpers/testDb.js';

let db;
beforeAll(async () => {
  db = await connectTestDatabase();
});
afterAll(async () => {
  await mongoose.disconnect();
});
beforeEach(clearAll);

const validRestaurant = (extra = {}) => ({ code: 'karachi-grill', name: 'Karachi Grill', ...extra });
const newId = () => new mongoose.Types.ObjectId();
const validUser = (restaurantId, extra = {}) => ({ restaurantId, username: 'ali', displayName: 'Ali', role: 'cashier', ...extra });
const failsValidation = async (promise, field) => {
  const error = await promise.then(() => null, (e) => e);
  expect(error, `expected a validation error for ${field}`).toBeInstanceOf(mongoose.Error.ValidationError);
  expect(Object.keys(error.errors)).toContain(field);
};

describe('Restaurant', () => {
  it('is created with safe defaults', async () => {
    const r = (await Restaurant.create(validRestaurant())).toObject();
    expect(r).toMatchObject({ code: 'karachi-grill', status: 'active', timezone: 'Asia/Karachi', businessDayStartHour: 4, schemaVersion: 1 });
    expect(r.createdAt).toBeInstanceOf(Date);
    expect(r.updatedAt).toBeInstanceOf(Date);
  });

  it('cleans the code: trims and lower-cases it', async () => {
    const r = await Restaurant.create(validRestaurant({ code: '  Karachi-GRILL ' }));
    expect(r.code).toBe('karachi-grill');
  });

  it.each(['ab', 'a', '', '-abc', 'abc-', 'has space', 'under_score', 'dot.dot', 'x'.repeat(31), 'نام-ریسٹورنٹ', 'a/b', '$ne'])(
    'rejects the code %j',
    async (code) => {
      await failsValidation(Restaurant.create(validRestaurant({ code })), 'code');
    }
  );

  it.each(['abc', 'a1b', 'karachi-grill', 'x'.repeat(30), '123', 'a-b-c'])('accepts the code %j', async (code) => {
    await expect(Restaurant.create(validRestaurant({ code }))).resolves.toBeTruthy();
  });

  it.each(RESERVED_CODES)('rejects the reserved code %s', async (code) => {
    await failsValidation(Restaurant.create(validRestaurant({ code })), 'code');
  });

  it('does not allow two restaurants with the same code, even in different letter case', async () => {
    await Restaurant.create(validRestaurant());
    const same = await Restaurant.create(validRestaurant({ name: 'Other' })).then(() => null, (e) => e);
    expect(isDuplicateKeyError(same)).toBe(true);
    const differentCase = await Restaurant.create(validRestaurant({ code: 'KARACHI-GRILL', name: 'Other' })).then(() => null, (e) => e);
    expect(isDuplicateKeyError(differentCase)).toBe(true);
    expect(await Restaurant.countDocuments()).toBe(1);
  });

  it('checks the name, status, time zone and business-day hour', async () => {
    await failsValidation(Restaurant.create(validRestaurant({ name: '' })), 'name');
    await failsValidation(Restaurant.create(validRestaurant({ name: 'x'.repeat(81) })), 'name');
    await failsValidation(Restaurant.create(validRestaurant({ status: 'deleted' })), 'status');
    await failsValidation(Restaurant.create(validRestaurant({ timezone: 'Mars/Olympus' })), 'timezone');
    for (const hour of [-1, 24, 3.5, 'four']) {
      await failsValidation(Restaurant.create(validRestaurant({ businessDayStartHour: hour })), 'businessDayStartHour');
    }
  });

  it('accepts other real time zones and business-day hours', async () => {
    const r = await Restaurant.create(validRestaurant({ timezone: 'UTC', businessDayStartHour: 0 }));
    expect(r.timezone).toBe('UTC');
    expect(r.businessDayStartHour).toBe(0);
  });
});

describe('User (staff account)', () => {
  it('is created with safe defaults, including empty reserved fields', async () => {
    const restaurantId = newId();
    const u = (await User.create(validUser(restaurantId))).toObject();
    expect(u).toMatchObject({
      username: 'ali',
      role: 'cashier',
      status: 'active',
      mustChangePassword: false,
      failedLoginCount: 0,
      lastLoginAt: null,
      lockedUntil: null,
      branchId: null,
      createdBy: null,
      schemaVersion: 1,
    });
    expect(u.restaurantId.equals(restaurantId)).toBe(true);
  });

  it('cleans the username: trims and lower-cases it', async () => {
    const u = await User.create(validUser(newId(), { username: '  ALI  ' }));
    expect(u.username).toBe('ali');
  });

  it.each(['ab', '', 'has space', '-start', '.start', 'x'.repeat(33), 'ali@home', 'ali/x', "o'brien", '$ne', 'علی'])(
    'rejects the username %j',
    async (username) => {
      await failsValidation(User.create(validUser(newId(), { username })), 'username');
    }
  );

  it.each(['ali', 'a.b-c_d', 'ali123', 'x'.repeat(32), '1abc'])('accepts the username %j', async (username) => {
    await expect(User.create(validUser(newId(), { username }))).resolves.toBeTruthy();
  });

  it('allows the same username in different restaurants, but not twice in one (any letter case)', async () => {
    const r1 = newId();
    const r2 = newId();
    await User.create(validUser(r1));
    await expect(User.create(validUser(r2))).resolves.toBeTruthy(); // same username, other restaurant: fine

    const duplicate = await User.create(validUser(r1, { displayName: 'Other Ali' })).then(() => null, (e) => e);
    expect(isDuplicateKeyError(duplicate)).toBe(true);
    const otherCase = await User.create(validUser(r1, { username: 'ALI' })).then(() => null, (e) => e);
    expect(isDuplicateKeyError(otherCase)).toBe(true);
    expect(await User.countDocuments({ restaurantId: r1 })).toBe(1);
  });

  it.each(['admin', 'OWNER', 'Manager', '', 'waiter', 'root'])('rejects the role %j', async (role) => {
    await failsValidation(User.create(validUser(newId(), { role })), 'role');
  });

  it.each(['owner', 'manager', 'cashier', 'kitchen'])('accepts the role %s', async (role) => {
    await expect(User.create(validUser(newId(), { role, username: `user-${role}` }))).resolves.toBeTruthy();
  });

  it('needs a restaurant, a display name, a role, and a valid status', async () => {
    await failsValidation(User.create({ username: 'ali', displayName: 'Ali', role: 'cashier' }), 'restaurantId');
    await failsValidation(User.create(validUser(newId(), { displayName: '' })), 'displayName');
    await failsValidation(User.create(validUser(newId(), { displayName: 'x'.repeat(61) })), 'displayName');
    await failsValidation(User.create(validUser(newId(), { status: 'banned' })), 'status');
  });

  it('keeps the password hash out of normal results; it must be asked for on purpose', async () => {
    const restaurantId = newId();
    await User.create(validUser(restaurantId, { passwordHash: 'not-a-real-hash' }));
    const normal = await User.findOne({ restaurantId }).lean();
    expect(normal).not.toHaveProperty('passwordHash');
    const asked = await User.findOne({ restaurantId }).select('+passwordHash').lean();
    expect(asked.passwordHash).toBe('not-a-real-hash');
  });

  it('can never be moved to another restaurant', async () => {
    const original = newId();
    const user = await User.create(validUser(original));
    await User.updateOne({ _id: user._id }, { $set: { restaurantId: newId() } });
    const after = await User.findById(user._id).lean();
    expect(after.restaurantId.equals(original)).toBe(true);
  });
});

describe('indexes', () => {
  const indexNames = async (model) => (await model.listIndexes()).map((i) => i.name);

  it('the unique rules exist in the database after ensureIndexes', async () => {
    expect(await indexNames(Restaurant)).toContain('restaurants_code_unique');
    expect(await indexNames(User)).toEqual(expect.arrayContaining(['users_restaurant_username_unique', 'users_restaurant_role_status']));
    const userIndexes = await User.listIndexes();
    expect(userIndexes.find((i) => i.name === 'users_restaurant_username_unique')).toMatchObject({ unique: true, key: { restaurantId: 1, username: 1 } });
    expect((await Restaurant.listIndexes()).find((i) => i.name === 'restaurants_code_unique').unique).toBe(true);
  });

  it('ensureIndexes can be run again and again safely', async () => {
    await expect(db.ensureIndexes()).resolves.toBeUndefined();
    await expect(db.ensureIndexes()).resolves.toBeUndefined();
  });

  it('ensureIndexes refuses (instead of hiding the problem) when existing data already breaks a unique rule', async () => {
    const restaurantId = newId();
    await User.collection.dropIndex('users_restaurant_username_unique');
    await User.collection.insertMany([
      { restaurantId, username: 'twin', displayName: 'A', role: 'cashier' },
      { restaurantId, username: 'twin', displayName: 'B', role: 'cashier' },
    ]);
    await expect(db.ensureIndexes()).rejects.toThrow();
    // put things back for the following tests
    await User.deleteMany({});
    await db.ensureIndexes();
  });
});
