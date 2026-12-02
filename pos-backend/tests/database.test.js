import { describe, it, expect, afterEach, inject, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createDatabase, DatabaseError, explainConnectionError } from '../src/db/connection.js';
import { uniqueDbName } from './helpers/testConfig.js';

const replSetUri = inject('replSetUri');
const standaloneUri = inject('standaloneUri');

// Counts how many times the database was asked "hello" (= one transaction test) or "ping".
const watchDatabaseCalls = () => {
  const calls = [];
  const realAdmin = mongoose.connection.db.admin.bind(mongoose.connection.db);
  vi.spyOn(mongoose.connection.db, 'admin').mockImplementation(() => {
    const admin = realAdmin();
    const command = admin.command.bind(admin);
    // admin.ping() runs the "ping" command through admin.command(), so one wrapper sees both
    admin.command = (cmd, ...rest) => {
      calls.push(Object.keys(cmd)[0]);
      return command(cmd, ...rest);
    };
    return admin;
  });
  return { count: (name) => calls.filter((c) => c === name).length };
};

afterEach(async () => {
  vi.restoreAllMocks();
  await mongoose.disconnect();
});

describe('connecting to a replica set (like Atlas)', () => {
  it('connects, and selects the database we asked for even though the string names none', async () => {
    const dbName = uniqueDbName();
    const db = createDatabase();
    await db.connect({ uri: replSetUri, dbName });
    expect(mongoose.connection.readyState).toBe(1);
    expect(mongoose.connection.name).toBe(dbName);
  });

  it('proves transactions work and reports ready', async () => {
    const db = createDatabase({ readinessCacheMs: 0 });
    await db.connect({ uri: replSetUri, dbName: uniqueDbName() });
    expect(await db.verifyTransactions({ force: true })).toEqual({ ok: true });
    expect(await db.checkReady()).toEqual({ ready: true });
  });

  it('the transaction test leaves nothing behind in the database', async () => {
    const db = createDatabase();
    await db.connect({ uri: replSetUri, dbName: uniqueDbName() });
    await db.verifyTransactions({ force: true });
    expect(await mongoose.connection.db.listCollections({ name: '_system_probe' }).toArray()).toHaveLength(0);
  });

  it('real transactions behave as the order code will need: commit keeps data, rollback discards it', async () => {
    const db = createDatabase();
    await db.connect({ uri: replSetUri, dbName: uniqueDbName() });
    const items = mongoose.connection.collection('items');

    await mongoose.connection.transaction(async (session) => {
      await items.insertOne({ name: 'committed' }, { session });
    });
    await expect(
      mongoose.connection.transaction(async (session) => {
        await items.insertOne({ name: 'rolled-back' }, { session });
        throw new Error('something failed halfway');
      })
    ).rejects.toThrow('halfway');

    const names = (await items.find().toArray()).map((d) => d.name);
    expect(names).toEqual(['committed']);
  });
});

describe('transaction test caching', () => {
  it('runs the transaction test once, then trusts the result for 5 minutes', async () => {
    let t = 1_000_000;
    const db = createDatabase({ readinessCacheMs: 0, now: () => t });
    await db.connect({ uri: replSetUri, dbName: uniqueDbName() });
    const watch = watchDatabaseCalls();

    await db.checkReady();
    await db.checkReady();
    t += 4 * 60_000;
    await db.checkReady();
    expect(watch.count('hello')).toBe(1);
    expect(watch.count('ping')).toBe(3); // but we still ping every time

    t += 2 * 60_000; // now more than 5 minutes after the first test
    await db.checkReady();
    expect(watch.count('hello')).toBe(2);
  });

  it('many simultaneous checks share ONE transaction test', async () => {
    const db = createDatabase({ readinessCacheMs: 0 });
    await db.connect({ uri: replSetUri, dbName: uniqueDbName() });
    const watch = watchDatabaseCalls();
    const results = await Promise.all(Array.from({ length: 25 }, () => db.checkReady()));
    expect(results.every((r) => r.ready)).toBe(true);
    expect(watch.count('hello')).toBe(1);
  });

  it('force = true always re-tests', async () => {
    const db = createDatabase({ readinessCacheMs: 0 });
    await db.connect({ uri: replSetUri, dbName: uniqueDbName() });
    await db.checkReady();
    const watch = watchDatabaseCalls();
    await db.verifyTransactions({ force: true });
    expect(watch.count('hello')).toBe(1);
  });

  it('the readiness answer itself is cached for a moment so repeated health checks cannot hammer the database', async () => {
    let t = 1_000_000;
    const db = createDatabase({ readinessCacheMs: 2000, now: () => t });
    await db.connect({ uri: replSetUri, dbName: uniqueDbName() });
    const watch = watchDatabaseCalls();
    await db.checkReady();
    await db.checkReady();
    await db.checkReady();
    expect(watch.count('ping')).toBe(1);
    t += 2500;
    await db.checkReady();
    expect(watch.count('ping')).toBe(2);
  });
});

describe('a database that cannot do transactions (plain local MongoDB)', () => {
  it('is refused, with a clear reason', async () => {
    const db = createDatabase({ readinessCacheMs: 0 });
    await db.connect({ uri: standaloneUri, dbName: uniqueDbName() });
    const result = await db.verifyTransactions({ force: true });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/replica set/);
    const ready = await db.checkReady();
    expect(ready.ready).toBe(false);
    expect(ready.reason).toMatch(/replica set/);
  });

  it('is re-tested after 10 seconds (so a fixed database is noticed soon)', async () => {
    let t = 1_000_000;
    const db = createDatabase({ readinessCacheMs: 0, now: () => t });
    await db.connect({ uri: standaloneUri, dbName: uniqueDbName() });
    const watch = watchDatabaseCalls();
    await db.checkReady();
    await db.checkReady();
    expect(watch.count('hello')).toBe(1);
    t += 11_000;
    await db.checkReady();
    expect(watch.count('hello')).toBe(2);
  });
});

describe('when the database is not available', () => {
  it('not connected -> not ready', async () => {
    const db = createDatabase({ readinessCacheMs: 0 });
    expect(await db.checkReady()).toMatchObject({ ready: false, reason: expect.stringMatching(/Not connected/) });
  });

  it('disconnecting makes it not ready', async () => {
    const db = createDatabase({ readinessCacheMs: 0 });
    await db.connect({ uri: replSetUri, dbName: uniqueDbName() });
    expect((await db.checkReady()).ready).toBe(true);
    await db.disconnect();
    expect((await db.checkReady()).ready).toBe(false);
  });

  it('an unreachable database fails fast with a helpful hint and never shows the password', async () => {
    const db = createDatabase({ serverSelectionTimeoutMS: 1500 });
    const error = await db
      .connect({ uri: 'mongodb://appuser:TopSecretPw@127.0.0.1:1', dbName: uniqueDbName() })
      .then(() => null, (e) => e);
    expect(error).toBeInstanceOf(DatabaseError);
    expect(error.hint).toMatch(/Network Access/);
    const everything = `${error.message} ${error.hint} ${error.stack} ${JSON.stringify(error)}`;
    expect(everything).not.toContain('TopSecretPw');
    expect(error.cause).toBeUndefined();
  });

  it('an invalid connection string is explained', async () => {
    const db = createDatabase({ serverSelectionTimeoutMS: 1500 });
    const error = await db.connect({ uri: 'http://not-mongo', dbName: uniqueDbName() }).then(() => null, (e) => e);
    expect(error).toBeInstanceOf(DatabaseError);
    expect(error.hint).toMatch(/connection string/);
  });

  it('notices when a database that WAS ready goes away', async () => {
    const own = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    try {
      const db = createDatabase({ readinessCacheMs: 0, serverSelectionTimeoutMS: 1500 });
      await db.connect({ uri: own.getUri(), dbName: uniqueDbName() });
      expect((await db.checkReady()).ready).toBe(true);

      await own.stop(); // the database disappears
      const result = await db.checkReady();
      expect(result.ready).toBe(false);
      expect(typeof result.reason).toBe('string');
    } finally {
      await mongoose.disconnect();
      await own.stop().catch(() => {});
    }
  });
});

describe('explainConnectionError', () => {
  it.each([
    [{ name: 'MongoServerError', codeName: 'AuthenticationFailed', message: 'bad auth' }, /username or password/],
    [{ name: 'MongoParseError', message: 'Invalid scheme' }, /connection string/],
    [{ name: 'MongoServerSelectionError', message: 'connect ECONNREFUSED' }, /Network Access/],
    [{ name: 'Error', message: 'getaddrinfo ENOTFOUND cluster0.example.net' }, /Network Access/],
  ])('translates %j', (err, expected) => {
    expect(explainConnectionError(err)).toMatch(expected);
  });

  it('returns null for anything it does not recognise', () => {
    expect(explainConnectionError(new Error('weird'))).toBeNull();
    expect(explainConnectionError(undefined)).toBeNull();
  });
});
