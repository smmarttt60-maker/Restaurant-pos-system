// Everything about talking to MongoDB for the app's health: connecting, and proving that
// the database supports TRANSACTIONS (needed later so an order, its number and its audit
// record are saved together or not at all). Transactions only work on a "replica set",
// which MongoDB Atlas clusters are, but a plain local MongoDB install is not.
import mongoose from 'mongoose';
import { redactSecrets } from '../lib/redact.js';
import * as models from './models/index.js';

const PROBE_COLLECTION = '_system_probe';

// Explains a connection failure in plain words. `hint` is safe to show on screen.
export const explainConnectionError = (err) => {
  const text = `${err?.name ?? ''} ${err?.codeName ?? ''} ${err?.message ?? ''}`;
  if (/AuthenticationFailed|bad auth|Authentication failed/i.test(text)) {
    return 'The database rejected the username or password. Check them in your .env file (special characters in the password must be URL-encoded) and in Atlas > Database Access.';
  }
  if (/MongoParseError|Invalid scheme|Invalid connection string|URI/i.test(text)) {
    return 'The connection string is not valid. Check MONGODB_URI in your .env file.';
  }
  if (/ServerSelection|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|timed out|EAI_AGAIN/i.test(text)) {
    return 'The database could not be reached. Check your internet connection and that your current IP address is listed and Active in Atlas > Network Access.';
  }
  return null;
};

// Deliberately does NOT keep the original driver error attached: that raw error could carry
// details (like a connection string) that must never reach the logs. The message is redacted.
export class DatabaseError extends Error {
  constructor(message, { hint = null } = {}) {
    super(message);
    this.name = 'DatabaseError';
    this.hint = hint;
  }
}

export const createDatabase = ({
  logger,
  connection = mongoose.connection,
  serverSelectionTimeoutMS = 8000,
  readinessCacheMs = 2000, // protects the database from being hammered by repeated health checks
  transactionOkCacheMs = 5 * 60_000, // how long a successful transaction test is trusted
  transactionFailCacheMs = 10_000, // a failure is re-tested soon
  now = () => Date.now(),
} = {}) => {
  let listenersAttached = false;
  let txCache = null; // { at, result }
  let txInflight = null;
  let readyCache = null; // { at, result }
  let readyInflight = null;

  const attachListeners = () => {
    if (listenersAttached || !logger) return;
    listenersAttached = true;
    connection.on('disconnected', () => logger.warn('database connection lost; the driver will keep retrying'));
    connection.on('reconnected', () => logger.info('database connection restored'));
    connection.on('error', (err) => logger.error({ err }, 'database connection error'));
  };

  const connect = async ({ uri, dbName }) => {
    attachListeners();
    try {
      await mongoose.connect(uri, {
        dbName, // always choose the database explicitly (Atlas strings usually name none)
        serverSelectionTimeoutMS,
        bufferCommands: false, // fail immediately when not connected, instead of silently waiting
        autoIndex: false, // indexes are created on purpose (ensureIndexes), never as a side effect
        maxPoolSize: 10,
        appName: 'restaurant-pos-backend',
      });
    } catch (err) {
      throw new DatabaseError(`Could not connect to the database. ${redactSecrets(err.message)}`, {
        hint: explainConnectionError(err),
      });
    }
  };

  const disconnect = async () => {
    await mongoose.disconnect();
  };

  // The real proof: open a transaction, write inside it, then roll it back. Nothing is kept.
  const runTransactionProbe = async () => {
    try {
      const hello = await connection.db.admin().command({ hello: 1 });
      const isReplicaSet = Boolean(hello.setName);
      const isShardedRouter = hello.msg === 'isdbgrid';
      if (!isReplicaSet && !isShardedRouter) {
        return { ok: false, reason: 'The database is a standalone server; transactions need a replica set.' };
      }
    } catch (err) {
      return { ok: false, reason: `Could not read database topology: ${redactSecrets(err.message)}` };
    }

    const session = connection.getClient().startSession();
    try {
      // Same safety settings the order code will use later.
      session.startTransaction({ readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
      await connection.db
        .collection(PROBE_COLLECTION)
        .insertOne({ probe: true, createdAt: new Date() }, { session });
      await session.abortTransaction(); // roll back: the test write is never stored
      return { ok: true };
    } catch (err) {
      try {
        if (session.inTransaction()) await session.abortTransaction();
      } catch {
        // already failed; nothing more to clean up
      }
      return { ok: false, reason: `Transaction test failed: ${redactSecrets(err.message)}` };
    } finally {
      await session.endSession();
    }
  };

  // force = true ignores the saved result (used once at start-up and by check:db).
  const verifyTransactions = async ({ force = false } = {}) => {
    const fresh =
      txCache && now() - txCache.at < (txCache.result.ok ? transactionOkCacheMs : transactionFailCacheMs);
    if (!force && fresh) return txCache.result;
    if (!force && txInflight) return txInflight;

    const run = (async () => {
      const result = await runTransactionProbe();
      txCache = { at: now(), result };
      return result;
    })();
    txInflight = run;
    try {
      return await run;
    } finally {
      if (txInflight === run) txInflight = null;
    }
  };

  const computeReady = async () => {
    if (connection.readyState !== 1) return { ready: false, reason: 'Not connected to the database.' };
    try {
      await connection.db.admin().ping();
    } catch (err) {
      return { ready: false, reason: `Database ping failed: ${redactSecrets(err.message)}` };
    }
    const tx = await verifyTransactions();
    return tx.ok ? { ready: true } : { ready: false, reason: tx.reason };
  };

  // Used by the /health/ready endpoint. `reason` is for our logs only, never for the customer.
  const checkReady = async () => {
    if (readyCache && now() - readyCache.at < readinessCacheMs) return readyCache.result;
    if (readyInflight) return readyInflight;

    const run = (async () => {
      let result;
      try {
        result = await computeReady();
      } catch (err) {
        result = { ready: false, reason: `Unexpected readiness error: ${redactSecrets(err.message)}` };
      }
      readyCache = { at: now(), result };
      return result;
    })();
    readyInflight = run;
    try {
      return await run;
    } finally {
      if (readyInflight === run) readyInflight = null;
    }
  };

  // Creates any missing index (such as "a username is unique inside a restaurant"). Safe to repeat.
  // Throws if it cannot, for example when existing data already breaks a unique rule.
  const ensureIndexes = async () => {
    for (const model of Object.values(models)) {
      if (typeof model?.createIndexes === 'function') await model.createIndexes();
    }
  };

  return { connect, disconnect, verifyTransactions, checkReady, ensureIndexes };
};
