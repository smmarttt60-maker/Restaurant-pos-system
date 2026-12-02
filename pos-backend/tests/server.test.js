import net from 'node:net';
import { describe, it, expect, afterEach, inject, vi } from 'vitest';
import mongoose from 'mongoose';
import { startServer, StartupError } from '../src/bootstrap.js';
import { createDatabase, DatabaseError } from '../src/db/connection.js';
import { createLogCapture } from './helpers/logCapture.js';
import { User } from '../src/db/models/index.js';
import { makeConfig, uniqueDbName } from './helpers/testConfig.js';

const replSetUri = inject('replSetUri');
const standaloneUri = inject('standaloneUri');

let running = null;
afterEach(async () => {
  if (running) await running.shutdown('test cleanup');
  running = null;
  await mongoose.disconnect();
});

const start = async (overrides = {}, options = {}) => {
  const { logger } = createLogCapture();
  running = await startServer({
    config: makeConfig({ mongodbUri: replSetUri, dbName: uniqueDbName(), ...overrides }),
    logger,
    ...options,
  });
  return running;
};

describe('starting the real server', () => {
  it('listens, and answers health and readiness over real HTTP', async () => {
    const { port } = await start();
    expect(port).toBeGreaterThan(0);

    const health = await fetch(`http://127.0.0.1:${port}/api/v1/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ status: 'ok' });

    const ready = await fetch(`http://127.0.0.1:${port}/api/v1/health/ready`);
    expect(ready.status).toBe(200);
    expect(await ready.json()).toEqual({ status: 'ready' });
    expect(ready.headers.get('x-powered-by')).toBeNull();
  });

  it('answers unknown paths with the standard error format over real HTTP', async () => {
    const { port } = await start();
    const res = await fetch(`http://127.0.0.1:${port}/nope`);
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error.code).toBe('NOT_FOUND');
    expect(body.error.requestId).toBe(res.headers.get('x-request-id'));
  });
});

describe('the database rules (indexes)', () => {
  it('creates them when the server starts on a new database', async () => {
    await start();
    const names = (await User.listIndexes()).map((index) => index.name);
    expect(names).toContain('users_restaurant_username_unique');
  });

  it('REFUSES to start if existing data already breaks a unique rule, and explains why', async () => {
    const dbName = uniqueDbName();
    // put two staff with the same username in one restaurant, before any index exists
    const seed = await mongoose.createConnection(replSetUri, { dbName }).asPromise();
    const restaurantId = new mongoose.Types.ObjectId();
    await seed.collection('users').insertMany([
      { restaurantId, username: 'twin', displayName: 'A', role: 'cashier' },
      { restaurantId, username: 'twin', displayName: 'B', role: 'cashier' },
    ]);
    await seed.close();

    const error = await start({ dbName }).then(() => null, (e) => e);
    expect(error).toBeInstanceOf(StartupError);
    expect(error.message).toMatch(/indexes could not be created/);
    expect(error.hint).toMatch(/unique rule/);
    expect(mongoose.connection.readyState).toBe(0); // the database connection was closed again
  });
});

describe('which address it listens on', () => {
  it('listens only on the address it was told to use', async () => {
    const { host, server } = await start({ host: '127.0.0.1' });
    expect(host).toBe('127.0.0.1');
    expect(server.address().address).toBe('127.0.0.1');
  });
});

describe('stopping the server cleanly', () => {
  it('stops accepting connections and closes the database', async () => {
    const { port, shutdown } = await start();
    expect(mongoose.connection.readyState).toBe(1);

    await shutdown('test');
    running = null;

    await expect(fetch(`http://127.0.0.1:${port}/api/v1/health`)).rejects.toThrow();
    expect(mongoose.connection.readyState).toBe(0);
  });

  it('can be called twice without error', async () => {
    const { shutdown } = await start();
    const first = shutdown('one');
    const second = shutdown('two');
    expect(second).toBe(first); // the same shutdown, run only once
    await first;
    await shutdown('three');
    running = null;
  });

  it('does not hang on an open keep-alive connection', async () => {
    const { port, shutdown } = await start();
    const socket = net.connect(port, '127.0.0.1');
    await new Promise((resolve) => socket.once('connect', resolve));
    socket.write('GET /api/v1/health HTTP/1.1\r\nHost: x\r\nConnection: keep-alive\r\n\r\n');
    await new Promise((resolve) => socket.once('data', resolve));

    const started = Date.now();
    await shutdown('test');
    running = null;
    expect(Date.now() - started).toBeLessThan(5000);
    socket.destroy();
  });
});

describe('refusing to start when it must not', () => {
  it('rejects a database without transactions, and closes the database connection', async () => {
    const error = await start({ mongodbUri: standaloneUri }).then(() => null, (e) => e);
    expect(error).toBeInstanceOf(StartupError);
    expect(error.message).toMatch(/replica set/);
    expect(error.hint).toMatch(/replica set/);
    expect(mongoose.connection.readyState).toBe(0);
  });

  it('rejects an unreachable database with a DatabaseError', async () => {
    const error = await start(
      { mongodbUri: 'mongodb://user:TopSecretPw@127.0.0.1:1' },
      { db: createDatabase({ serverSelectionTimeoutMS: 1500 }) }
    ).then(() => null, (e) => e);
    expect(error).toBeInstanceOf(DatabaseError);
    expect(`${error.message} ${error.stack}`).not.toContain('TopSecretPw');
  });

  // Another program is already using the SAME address and port as the server wants.
  // (The blocker uses exactly the address the server is configured to use, so this behaves the
  // same on Windows, Linux and macOS.)
  const occupyPort = async (host) => {
    const blocker = net.createServer();
    await new Promise((resolve) => blocker.listen(0, host, resolve));
    return {
      port: blocker.address().port,
      release: () => new Promise((resolve) => blocker.close(resolve)),
    };
  };

  it('rejects a port that is already in use, with the original error code, and closes the database connection', async () => {
    const { host } = makeConfig();
    const busy = await occupyPort(host);
    try {
      const error = await start({ host, port: busy.port }).then(() => null, (e) => e);
      expect(error, 'the server must refuse to start on a busy port').toBeInstanceOf(Error);
      expect(error.code).toBe('EADDRINUSE');
      expect(mongoose.connection.readyState).toBe(0);
    } finally {
      await busy.release();
    }
  });

  it('still reports the real port problem when closing the database ALSO fails', async () => {
    const { host } = makeConfig();
    const busy = await occupyPort(host);
    const log = createLogCapture('warn');
    const db = {
      connect: async () => {},
      verifyTransactions: async () => ({ ok: true }),
      ensureIndexes: async () => {},
      disconnect: vi.fn(async () => {
        throw new Error('disconnect exploded');
      }),
    };
    try {
      const error = await startServer({ config: makeConfig({ host, port: busy.port }), logger: log.logger, db }).then(
        () => null,
        (e) => e
      );
      expect(error?.code).toBe('EADDRINUSE'); // not "disconnect exploded"
      expect(db.disconnect).toHaveBeenCalledTimes(1);
      expect(log.text()).toContain('could not close the database connection');
    } finally {
      await busy.release();
    }
  });

  it('still reports "no transactions" when closing the database ALSO fails', async () => {
    const log = createLogCapture('warn');
    const db = {
      connect: async () => {},
      verifyTransactions: async () => ({ ok: false, reason: 'not a replica set' }),
      disconnect: vi.fn(async () => {
        throw new Error('disconnect exploded');
      }),
    };
    const error = await startServer({ config: makeConfig(), logger: log.logger, db }).then(() => null, (e) => e);
    expect(error).toBeInstanceOf(StartupError);
    expect(error.message).toMatch(/not a replica set/);
    expect(db.disconnect).toHaveBeenCalledTimes(1);
  });
});
