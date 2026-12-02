// Connects the test to a fresh database on the in-memory replica set, with the real indexes in place.
import { inject } from 'vitest';
import { createDatabase } from '../../src/db/connection.js';
import { Restaurant, User } from '../../src/db/models/index.js';
import { createPlatformRepository } from '../../src/db/platformRepository.js';
import { createRepositories } from '../../src/db/repositories.js';
import { uniqueDbName } from './testConfig.js';

export const connectTestDatabase = async () => {
  const db = createDatabase();
  await db.connect({ uri: inject('replSetUri'), dbName: uniqueDbName() });
  await db.ensureIndexes();
  return db;
};

// Tests are allowed to use the raw models to wipe data and to look "behind" the repositories.
export const clearAll = async () => {
  await Promise.all([User.deleteMany({}), Restaurant.deleteMany({})]);
};

// Two restaurants with staff, including the SAME username ("ali") in both.
export const seedTwoRestaurants = async () => {
  const platform = createPlatformRepository();
  const a = await platform.create({ code: 'karachi-grill', name: 'Karachi Grill' });
  const b = await platform.create({ code: 'lahore-bbq', name: 'Lahore BBQ' });
  const reposA = createRepositories(a._id);
  const reposB = createRepositories(b._id);

  const staff = async (repos, rows) => Promise.all(rows.map(([username, role]) => repos.users.create({ username, displayName: username.toUpperCase(), role })));
  const usersA = await staff(reposA, [['alice', 'owner'], ['amir', 'manager'], ['ali', 'cashier'], ['ayesha', 'kitchen']]);
  const usersB = await staff(reposB, [['bilal', 'owner'], ['ali', 'cashier'], ['bushra', 'kitchen']]);
  return { a, b, reposA, reposB, usersA, usersB };
};

export { User, Restaurant };
