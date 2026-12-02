// The restaurant wall. Restaurant A tries, in many ways, to see or change Restaurant B's data.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { createTenantRepository, TenantScopeError } from '../src/db/tenantRepository.js';
import { createRepositories } from '../src/db/repositories.js';
import { isDuplicateKeyError } from '../src/db/errors.js';
import { connectTestDatabase, clearAll, seedTwoRestaurants, User } from './helpers/testDb.js';

let world; // { a, b, reposA, reposB, usersA, usersB }
let A; // repository of restaurant A's staff
let B;

beforeAll(connectTestDatabase);
afterAll(async () => {
  await mongoose.disconnect();
});
beforeEach(async () => {
  await clearAll();
  world = await seedTwoRestaurants();
  A = world.reposA.users;
  B = world.reposB.users;
});

const idsOf = (docs) => docs.map((d) => String(d._id)).sort();
const belongsTo = (docs, restaurant) => docs.every((d) => d.restaurantId.equals(restaurant._id));
const rawUser = (id) => User.findById(id).lean();

describe('creating a repository', () => {
  it.each([undefined, null, '', 'abc', 123, {}, { $ne: null }, [], 'z'.repeat(24), '123456789012'])('refuses the restaurant id %j', (id) => {
    expect(() => createTenantRepository(User, id)).toThrow(TypeError);
    expect(() => createRepositories(id)).toThrow(TypeError);
  });

  it('accepts a real id as text or as an ObjectId', () => {
    expect(createRepositories(String(world.a._id)).users.tenantId.equals(world.a._id)).toBe(true);
    expect(createRepositories(world.a._id).users.tenantId.equals(world.a._id)).toBe(true);
  });

  it('is sealed: nothing can be added, changed or swapped afterwards', () => {
    expect(Object.isFrozen(A)).toBe(true);
    expect(Object.isFrozen(world.reposA)).toBe(true);
    expect(() => {
      A.tenantId = world.b._id;
    }).toThrow();
    expect(() => {
      A.sneaky = () => {};
    }).toThrow();
    expect(A.tenantId.equals(world.a._id)).toBe(true);
  });

  it('offers no way to delete, save, or reach the underlying model', () => {
    for (const name of ['deleteOne', 'deleteMany', 'remove', 'drop', 'save', 'model', 'Model', 'collection', 'db', 'raw', 'unscoped']) {
      expect(A[name], name).toBeUndefined();
    }
    expect(Object.keys(A).sort()).toEqual(
      ['aggregate', 'count', 'create', 'exists', 'find', 'findById', 'findOne', 'findOneAndUpdate', 'tenantId', 'updateOne']
    );
  });
});

describe('reading', () => {
  it('each restaurant sees only its own staff', async () => {
    const seenByA = await A.find();
    const seenByB = await B.find();
    expect(idsOf(seenByA)).toEqual(idsOf(world.usersA));
    expect(idsOf(seenByB)).toEqual(idsOf(world.usersB));
    expect(belongsTo(seenByA, world.a)).toBe(true);
    expect(belongsTo(seenByB, world.b)).toBe(true);
  });

  it('the same username in two restaurants stays separate', async () => {
    const aliA = await A.findOne({ username: 'ali' });
    const aliB = await B.findOne({ username: 'ali' });
    expect(String(aliA._id)).not.toBe(String(aliB._id));
    expect(aliA.restaurantId.equals(world.a._id)).toBe(true);
    expect(aliB.restaurantId.equals(world.b._id)).toBe(true);
  });

  it("looking up another restaurant's person by id finds nothing (not an error, not a leak)", async () => {
    for (const other of world.usersB) expect(await A.findById(other._id)).toBeNull();
    for (const other of world.usersA) expect(await B.findById(String(other._id))).toBeNull();
    expect(await A.findOne({ username: 'bilal' })).toBeNull(); // exists only in B
    expect(await B.findOne({ username: 'alice' })).toBeNull(); // exists only in A
  });

  it('counts only its own records', async () => {
    expect(await A.count()).toBe(4);
    expect(await B.count()).toBe(3);
    expect(await A.count({ role: 'cashier' })).toBe(1);
    expect(await A.exists({ username: 'bilal' })).toBe(false);
    expect(await B.exists({ username: 'bilal' })).toBe(true);
  });

  it('supports sorting, limit and skip', async () => {
    const sorted = await A.find({}, { sort: { username: 1 } });
    expect(sorted.map((u) => u.username)).toEqual(['ali', 'alice', 'amir', 'ayesha']);
    expect((await A.find({}, { sort: { username: 1 }, limit: 2 })).map((u) => u.username)).toEqual(['ali', 'alice']);
    expect((await A.find({}, { sort: { username: 1 }, limit: 2, skip: 2 })).map((u) => u.username)).toEqual(['amir', 'ayesha']);
  });

  it('returns plain objects with the password hash hidden', async () => {
    const [anyone] = await A.find();
    expect(anyone.save).toBeUndefined();
    expect(anyone).not.toHaveProperty('passwordHash');
  });

  it('can ask for the password hash on purpose (needed for login later)', async () => {
    await User.updateOne({ _id: world.usersA[0]._id }, { $set: { passwordHash: 'a-hash' } });
    expect((await A.findById(world.usersA[0]._id)).passwordHash).toBeUndefined();
    expect((await A.findById(world.usersA[0]._id, { select: '+passwordHash' })).passwordHash).toBe('a-hash');
  });

  it('never returns more than the default 100 records unless asked, and never more than 1000', async () => {
    await User.insertMany(Array.from({ length: 110 }, (_, i) => ({ restaurantId: world.a._id, username: `bulk${i}`, displayName: 'B', role: 'kitchen' })));
    expect((await A.find()).length).toBe(100);
    expect((await A.find({}, { limit: 1000 })).length).toBe(114);
    await expect(A.find({}, { limit: 1001 })).rejects.toThrow(TenantScopeError);
  });
});

describe('hostile filters: from restaurant A, aiming at restaurant B', () => {
  const bId = () => world.b._id;
  const bUserIds = () => world.usersB.map((u) => u._id);

  // [name, how to build the filter, what must happen]
  const nested = (depth) => {
    let value = { username: 'x' };
    for (let i = 0; i < depth; i += 1) value = { $and: [value] };
    return value;
  };
  const attacks = [
    ['asks for restaurantId directly', () => ({ restaurantId: bId() }), 'refused'],
    ['asks for restaurantId as text', () => ({ restaurantId: String(bId()) }), 'refused'],
    ['hides restaurantId inside $or', () => ({ $or: [{ restaurantId: bId() }, { username: 'zzz' }] }), 'refused'],
    ['hides restaurantId deep inside $and/$or', () => ({ $and: [{ $or: [{ $and: [{ restaurantId: bId() }] }] }] }), 'refused'],
    ['uses a dotted restaurantId path', () => ({ 'x.restaurantId': 1 }), 'refused'],
    ['uses restaurantId with $exists', () => ({ restaurantId: { $exists: true } }), 'refused'],
    ['uses restaurantId with $in', () => ({ restaurantId: { $in: [bId()] } }), 'refused'],
    ['uses restaurantId with $ne', () => ({ restaurantId: { $ne: world.a._id } }), 'refused'],
    ['runs code with $where (text)', () => ({ $where: 'true' }), 'refused'],
    ['runs code with $where (function)', () => ({ $where: () => true }), 'refused'],
    ['runs code with $function inside $expr', () => ({ $expr: { $function: { body: 'function(){return true}', args: [], lang: 'js' } } }), 'refused'],
    ['nests the filter 40 levels deep', () => nested(40), 'refused'],
    ['sends an array instead of a filter', () => [], 'refused'],
    ['sends a text instead of a filter', () => 'username', 'refused'],
    ['sends null instead of a filter', () => null, 'refused'],
    ['asks for B\'s ids with $in', () => ({ _id: { $in: bUserIds() } }), 'own-only'],
    ['asks for B\'s ids as text with $in', () => ({ _id: { $in: bUserIds().map(String) } }), 'own-only'],
    ['asks for B\'s person by name inside $or with an always-true clause', () => ({ $or: [{ username: 'bilal' }, {}] }), 'own-only'],
    ['uses $nor to match "everything"', () => ({ $nor: [{ username: 'no-such-user' }] }), 'own-only'],
    ['uses $expr to match everything', () => ({ $expr: { $eq: [1, 1] } }), 'own-only'],
    ['uses $ne to match everything', () => ({ username: { $ne: null } }), 'own-only'],
    ['uses a regular expression that matches everything', () => ({ username: { $regex: '.*' } }), 'own-only'],
    ['uses $exists to match everything', () => ({ _id: { $exists: true } }), 'own-only'],
    ['uses $or with always-true branches', () => ({ $or: [{ role: 'owner' }, { role: { $ne: 'owner' } }] }), 'own-only'],
    ['uses $and with an empty filter', () => ({ $and: [{}] }), 'own-only'],
    ['uses $not', () => ({ username: { $not: { $eq: 'nobody' } } }), 'own-only'],
    ['uses $in with empty list inside $nor', () => ({ $nor: [{ role: { $in: [] } }] }), 'own-only'],
    ['uses an empty object', () => ({}), 'own-only'],
  ];

  it.each(attacks)('find(): %s', async (_name, build, outcome) => {
    if (outcome === 'refused') {
      await expect(A.find(build())).rejects.toThrow(TenantScopeError);
      return;
    }
    const found = await A.find(build(), { limit: 1000 });
    expect(belongsTo(found, world.a), 'every result must belong to restaurant A').toBe(true);
    expect(idsOf(found).filter((id) => idsOf(world.usersB).includes(id))).toEqual([]);
  });

  it.each(attacks)('findOne(), count() and exists(): %s', async (_name, build, outcome) => {
    if (outcome === 'refused') {
      await expect(A.findOne(build())).rejects.toThrow(TenantScopeError);
      await expect(A.count(build())).rejects.toThrow(TenantScopeError);
      await expect(A.exists(build())).rejects.toThrow(TenantScopeError);
      return;
    }
    const one = await A.findOne(build());
    if (one) expect(one.restaurantId.equals(world.a._id)).toBe(true);
    expect(await A.count(build())).toBeLessThanOrEqual(4); // A only has 4 people; B's 3 can never be added in
  });

  it.each([undefined, null, '', 'abc', 123, true, {}, { $ne: null }, { $gt: '' }, ['x'], '123456789012', 'z'.repeat(24), 'x\u0000y'])(
    'findById(%j) finds nothing and never reaches the database as a query',
    async (id) => {
      expect(await A.findById(id)).toBeNull();
    }
  );
});

describe('creating', () => {
  const person = (extra = {}) => ({ username: 'newbie', displayName: 'New Person', role: 'cashier', ...extra });

  it('puts the person in this restaurant, whatever else is passed', async () => {
    const created = await A.create(person());
    expect(created.restaurantId.equals(world.a._id)).toBe(true);
    expect((await rawUser(created._id)).restaurantId.equals(world.a._id)).toBe(true);
    expect(await B.findById(created._id)).toBeNull();
  });

  it.each([
    ['a different restaurant (object)', () => ({ restaurantId: world.b._id })],
    ['a different restaurant (text)', () => ({ restaurantId: String(world.b._id) })],
    ['its own restaurant (still not allowed to be passed)', () => ({ restaurantId: world.a._id })],
    ['restaurantId hidden deeper', () => ({ createdBy: { restaurantId: world.b._id } })],
  ])('refuses data that names %s', async (_name, extra) => {
    await expect(A.create(person(extra()))).rejects.toThrow(TenantScopeError);
    expect(await User.countDocuments({ username: 'newbie' })).toBe(0);
  });

  it.each([null, undefined, 'text', 5, [], [{ username: 'x' }]])('refuses data that is not a plain object: %j', async (data) => {
    await expect(A.create(data)).rejects.toThrow(TenantScopeError);
  });

  it('does not return the password hash it was given', async () => {
    const created = await A.create(person({ passwordHash: 'secret-hash' }));
    expect(created).not.toHaveProperty('passwordHash');
    expect((await User.findById(created._id).select('+passwordHash').lean()).passwordHash).toBe('secret-hash');
  });

  it('still enforces the model rules', async () => {
    await expect(A.create(person({ role: 'admin' }))).rejects.toThrow(mongoose.Error.ValidationError);
    await expect(A.create(person({ username: 'x' }))).rejects.toThrow(mongoose.Error.ValidationError);
  });

  it('refuses a duplicate username inside one restaurant, but allows it in another', async () => {
    const duplicate = await A.create(person({ username: 'ali' })).then(() => null, (e) => e);
    expect(isDuplicateKeyError(duplicate)).toBe(true);
    await expect(B.create(person({ username: 'alice' }))).resolves.toBeTruthy(); // "alice" exists only in A
  });
});

describe('updating', () => {
  it('updates a person in this restaurant', async () => {
    const target = world.usersA[2]; // ali (cashier)
    expect(await A.updateOne({ _id: target._id }, { $set: { displayName: 'Ali Changed' } })).toEqual({ matched: 1, modified: 1 });
    expect((await rawUser(target._id)).displayName).toBe('Ali Changed');
  });

  it("cannot touch another restaurant's person: nothing matches and nothing changes", async () => {
    const target = world.usersB[0]; // bilal
    expect(await A.updateOne({ _id: target._id }, { $set: { displayName: 'HACKED' } })).toEqual({ matched: 0, modified: 0 });
    expect(await A.findOneAndUpdate({ _id: target._id }, { $set: { displayName: 'HACKED' } })).toBeNull();
    expect((await rawUser(target._id)).displayName).toBe('BILAL');
  });

  it('a broad filter only ever affects this restaurant', async () => {
    // both restaurants have a cashier called ali
    await A.updateOne({ role: 'cashier' }, { $set: { status: 'disabled' } });
    expect((await A.findOne({ username: 'ali' })).status).toBe('disabled');
    expect((await B.findOne({ username: 'ali' })).status).toBe('active');
  });

  it.each([
    ['$set restaurantId', { $set: { restaurantId: 'x' } }],
    ['$set restaurantId (a real other id)', () => ({ $set: { restaurantId: world.b._id } })],
    ['$unset restaurantId', { $unset: { restaurantId: '' } }],
    ['$rename to restaurantId', { $rename: { branchId: 'restaurantId' } }],
    ['$rename of any field', { $rename: { displayName: 'username' } }],
    ['$setOnInsert', { $setOnInsert: { displayName: 'x' } }],
    ['$bit', { $bit: { failedLoginCount: { or: 1 } } }],
    ['an operator that does not exist', { $teleport: { restaurantId: 1 } }],
    ['operators mixed with plain fields', { $set: { displayName: 'x' }, role: 'owner' }],
    ['$set with a dotted restaurantId', { $set: { 'x.restaurantId': 1 } }],
    ['replacement document', { displayName: 'Replaced', role: 'owner' }],
    ['empty update', {}],
    ['update that is not an object', 'oops'],
    ['pipeline-style update', [{ $set: { displayName: 'x' } }]],
    ['null update', null],
  ])('refuses the update: %s', async (_name, update) => {
    const resolved = typeof update === 'function' ? update() : update;
    await expect(A.updateOne({ _id: world.usersA[0]._id }, resolved)).rejects.toThrow(TenantScopeError);
    await expect(A.findOneAndUpdate({ _id: world.usersA[0]._id }, resolved)).rejects.toThrow(TenantScopeError);
    const unchanged = await rawUser(world.usersA[0]._id);
    expect(unchanged.restaurantId.equals(world.a._id)).toBe(true);
    expect(unchanged.displayName).toBe('ALICE');
  });

  it('refuses hostile filters in updates too', async () => {
    await expect(A.updateOne({ restaurantId: world.b._id }, { $set: { displayName: 'X' } })).rejects.toThrow(TenantScopeError);
    await expect(A.updateOne({ $where: 'true' }, { $set: { displayName: 'X' } })).rejects.toThrow(TenantScopeError);
  });

  it('never creates a record by accident (no upsert), even if asked', async () => {
    const before = await User.countDocuments();
    const result = await A.updateOne({ username: 'nobody' }, { $set: { displayName: 'x' } }, { upsert: true });
    expect(result).toEqual({ matched: 0, modified: 0 });
    expect(await User.countDocuments()).toBe(before);
    expect(await A.findOneAndUpdate({ username: 'nobody' }, { $set: { displayName: 'x' } }, { upsert: true })).toBeNull();
    expect(await User.countDocuments()).toBe(before);
  });

  it('still enforces the model rules, and rejects unknown fields', async () => {
    await expect(A.updateOne({ _id: world.usersA[0]._id }, { $set: { role: 'admin' } })).rejects.toThrow(mongoose.Error.ValidationError);
    await expect(A.updateOne({ _id: world.usersA[0]._id }, { $set: { invented: 1 } })).rejects.toThrow();
    expect(await rawUser(world.usersA[0]._id)).not.toHaveProperty('invented');
  });

  it('findOneAndUpdate returns the record as it is AFTER the update, not before', async () => {
    const id = world.usersA[2]._id;
    const first = await A.findOneAndUpdate({ _id: id }, { $inc: { failedLoginCount: 1 }, $set: { displayName: 'After One' } });
    expect(first.failedLoginCount).toBe(1); // 0 would mean the old version was returned
    expect(first.displayName).toBe('After One');
    const second = await A.findOneAndUpdate({ _id: id }, { $inc: { failedLoginCount: 1 } });
    expect(second.failedLoginCount).toBe(2); // each call applied exactly once
    expect((await rawUser(id)).failedLoginCount).toBe(2);
    expect(String(second._id)).toBe(String(id));
  });

  it('findOneAndUpdate returns null (and changes nothing) when nothing matches', async () => {
    expect(await A.findOneAndUpdate({ username: 'nobody-here' }, { $set: { displayName: 'x' } })).toBeNull();
    expect(await A.findOneAndUpdate({ _id: new mongoose.Types.ObjectId() }, { $inc: { failedLoginCount: 1 } })).toBeNull();
  });

  it('findOneAndUpdate returns the new plain record without the password hash', async () => {
    await User.updateOne({ _id: world.usersA[0]._id }, { $set: { passwordHash: 'h' } });
    const updated = await A.findOneAndUpdate({ _id: world.usersA[0]._id }, { $set: { displayName: 'Alice 2' } });
    expect(updated.displayName).toBe('Alice 2');
    expect(updated).not.toHaveProperty('passwordHash');
    expect(updated.save).toBeUndefined();
  });
});

describe('aggregation (reports will use this)', () => {
  it('counts only this restaurant', async () => {
    const byRole = await A.aggregate([{ $group: { _id: '$role', total: { $sum: 1 } } }]);
    const asMap = Object.fromEntries(byRole.map((r) => [r._id, r.total]));
    expect(asMap).toEqual({ owner: 1, manager: 1, cashier: 1, kitchen: 1 });
    expect((await B.aggregate([{ $count: 'n' }]))[0].n).toBe(3);
  });

  it('a hostile $match cannot escape the restaurant', async () => {
    const result = await A.aggregate([{ $match: { $or: [{ username: 'bilal' }, {}] } }]);
    expect(belongsTo(result, world.a)).toBe(true);
    expect(result.length).toBe(4);
  });

  it.each([
    ['$lookup', { $lookup: { from: 'users', localField: 'x', foreignField: 'y', as: 'z' } }],
    ['$graphLookup', { $graphLookup: { from: 'users', startWith: '$x', connectFromField: 'a', connectToField: 'b', as: 'c' } }],
    ['$unionWith', { $unionWith: 'users' }],
    ['$out', { $out: 'stolen' }],
    ['$merge', { $merge: { into: 'stolen' } }],
    ['$facet containing $lookup', { $facet: { sneaky: [{ $lookup: { from: 'users', pipeline: [], as: 'x' } }] } }],
    ['$match naming restaurantId', { $match: { restaurantId: 'x' } }],
    ['$project naming restaurantId', { $project: { restaurantId: 0 } }],
    ['$match with $where', { $match: { $where: 'true' } }],
    ['$documents', { $documents: [{ a: 1 }] }],
    ['$collStats', { $collStats: { count: {} } }],
  ])('refuses the stage %s', async (_name, stage) => {
    await expect(A.aggregate([stage])).rejects.toThrow(TenantScopeError);
  });

  it('refuses a malformed pipeline', async () => {
    await expect(A.aggregate('nope')).rejects.toThrow(TenantScopeError);
    await expect(A.aggregate([{ $match: {}, $limit: 1 }])).rejects.toThrow(TenantScopeError);
    await expect(A.aggregate(['$match'])).rejects.toThrow(TenantScopeError);
    await expect(A.aggregate([null])).rejects.toThrow(TenantScopeError);
  });

  it('nothing was written by the refused $out / $merge', async () => {
    await A.aggregate([{ $out: 'stolen' }]).catch(() => {});
    await A.aggregate([{ $merge: { into: 'stolen' } }]).catch(() => {});
    const names = (await mongoose.connection.db.listCollections().toArray()).map((c) => c.name);
    expect(names).not.toContain('stolen');
  });
});

describe('options are checked too', () => {
  it.each([0, -1, 1.5, '10', 1001, NaN, null])('refuses limit %j', async (limit) => {
    await expect(A.find({}, { limit })).rejects.toThrow(TenantScopeError);
  });

  it.each([-1, 1.5, '1', NaN])('refuses skip %j', async (skip) => {
    await expect(A.find({}, { skip })).rejects.toThrow(TenantScopeError);
  });

  it('refuses sorting or selecting on restaurantId, and odd select text', async () => {
    await expect(A.find({}, { sort: { restaurantId: 1 } })).rejects.toThrow(TenantScopeError);
    await expect(A.find({}, { select: { restaurantId: 0 } })).rejects.toThrow(TenantScopeError);
    await expect(A.find({}, { select: '{ $where }' })).rejects.toThrow(TenantScopeError);
    await expect(A.find({}, { select: '-restaurantId' })).rejects.toThrow(TenantScopeError);
    await expect(A.find({}, { select: '+restaurantId' })).rejects.toThrow(TenantScopeError);
    await expect(A.find({}, { sort: 'username' })).rejects.toThrow(TenantScopeError);
  });
});

describe('transactions (order creation will need them)', () => {
  it('a transaction that fails halfway leaves nothing behind', async () => {
    await expect(
      mongoose.connection.transaction(async (session) => {
        await A.create({ username: 'temp1', displayName: 'T', role: 'kitchen' }, { session });
        await A.updateOne({ username: 'alice' }, { $set: { displayName: 'Changed In Txn' } }, { session });
        throw new Error('something went wrong');
      })
    ).rejects.toThrow('something went wrong');
    expect(await A.exists({ username: 'temp1' })).toBe(false);
    expect((await A.findOne({ username: 'alice' })).displayName).toBe('ALICE');
  });

  it('a transaction that succeeds keeps everything, and sees its own writes', async () => {
    await mongoose.connection.transaction(async (session) => {
      await A.create({ username: 'temp2', displayName: 'T', role: 'kitchen' }, { session });
      expect(await A.exists({ username: 'temp2' }, { session })).toBe(true);
      expect(await A.findOne({ username: 'temp2' }, { session })).toBeTruthy();
    });
    expect(await A.exists({ username: 'temp2' })).toBe(true);
    expect(await B.exists({ username: 'temp2' })).toBe(false);
  });
});

describe('many things at once (several staff members using the system together)', () => {
  it('20 simultaneous attempts to create the same username in one restaurant: exactly one wins', async () => {
    const attempts = await Promise.allSettled(
      Array.from({ length: 20 }, () => A.create({ username: 'race', displayName: 'Racer', role: 'cashier' }))
    );
    const wins = attempts.filter((r) => r.status === 'fulfilled');
    const losses = attempts.filter((r) => r.status === 'rejected');
    expect(wins).toHaveLength(1);
    expect(losses).toHaveLength(19);
    expect(losses.every((r) => isDuplicateKeyError(r.reason))).toBe(true);
    expect(await A.count({ username: 'race' })).toBe(1);
  });

  it('the same race in two restaurants at the same time: exactly one winner in EACH', async () => {
    const attempts = await Promise.allSettled([
      ...Array.from({ length: 10 }, () => A.create({ username: 'race2', displayName: 'R', role: 'cashier' })),
      ...Array.from({ length: 10 }, () => B.create({ username: 'race2', displayName: 'R', role: 'cashier' })),
    ]);
    expect(attempts.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    expect(await A.count({ username: 'race2' })).toBe(1);
    expect(await B.count({ username: 'race2' })).toBe(1);
  });

  it('busy reading and writing in both restaurants at once never mixes data', async () => {
    const work = [];
    for (let i = 0; i < 30; i += 1) {
      work.push(A.create({ username: `a-load-${i}`, displayName: 'A', role: 'kitchen' }));
      work.push(B.create({ username: `b-load-${i}`, displayName: 'B', role: 'kitchen' }));
      work.push(A.find({}, { limit: 1000 }).then((docs) => expect(belongsTo(docs, world.a)).toBe(true)));
      work.push(B.find({}, { limit: 1000 }).then((docs) => expect(belongsTo(docs, world.b)).toBe(true)));
    }
    await Promise.all(work);
    expect(await A.count()).toBe(4 + 30);
    expect(await B.count()).toBe(3 + 30);
    expect(belongsTo(await A.find({}, { limit: 1000 }), world.a)).toBe(true);
  });
});

describe('the allowed update operators', () => {
  it('the safe ones work', async () => {
    const id = world.usersA[2]._id;
    expect((await A.updateOne({ _id: id }, { $set: { displayName: 'S' }, $inc: { failedLoginCount: 2 } })).modified).toBe(1);
    expect((await rawUser(id)).failedLoginCount).toBe(2);
    expect((await A.updateOne({ _id: id }, { $unset: { lockedUntil: '' } })).matched).toBe(1);
    expect((await A.updateOne({ _id: id }, { $currentDate: { lastLoginAt: true } })).modified).toBe(1);
    expect((await rawUser(id)).lastLoginAt).toBeInstanceOf(Date);
  });
});
