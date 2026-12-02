// Starts the real server: connect to the database, prove transactions work, then listen.
// It returns a `shutdown()` function so the server can be stopped cleanly (also used by tests).
import http from 'node:http';
import { createApp } from './app.js';
import { createDatabase } from './db/connection.js';
import { redactSecrets } from './lib/redact.js';

export class StartupError extends Error {
  constructor(message, { hint = null } = {}) {
    super(message);
    this.name = 'StartupError';
    this.hint = hint;
  }
}

// Closing the database during a failed start is only tidying up. If the tidying itself fails,
// that must never hide the real problem, so the failure is logged and swallowed.
const closeDatabaseQuietly = async (db, logger) => {
  try {
    await db.disconnect();
  } catch (cleanupError) {
    logger.warn({ err: cleanupError }, 'could not close the database connection after a failed start');
  }
};

export const startServer = async ({ config, logger, db = createDatabase({ logger }), forceCloseAfterMs = 10_000 }) => {
  await db.connect({ uri: config.mongodbUri, dbName: config.dbName });

  // Fail fast: a server that cannot do transactions must not accept orders.
  const transactions = await db.verifyTransactions({ force: true });
  if (!transactions.ok) {
    await closeDatabaseQuietly(db, logger);
    throw new StartupError(`The database cannot be used: ${transactions.reason}`, {
      hint: 'The app needs a MongoDB replica set (MongoDB Atlas clusters are replica sets).',
    });
  }

  // The database rules (like "a username is unique inside a restaurant") live in indexes. Make sure they exist.
  try {
    await db.ensureIndexes();
  } catch (err) {
    await closeDatabaseQuietly(db, logger);
    throw new StartupError(`The database indexes could not be created: ${redactSecrets(err.message)}`, {
      hint: 'Existing data may already break a unique rule (for example two staff with the same username in one restaurant).',
    });
  }

  let shuttingDown = false;
  const app = createApp({ config, logger, db, lifecycle: { isShuttingDown: () => shuttingDown } });

  const server = http.createServer(app);
  server.requestTimeout = 30_000; // a request must arrive within 30 s (slow-connection attacks)
  server.keepAliveTimeout = 65_000; // longer than typical proxy timeouts, avoids random resets

  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      // Always name the address. Without one, Node listens on "every address", and operating systems
      // differ in whether that clashes with a program already using the same port on one specific
      // address (such as 127.0.0.1): Linux reports a clash, Windows may not. Naming the address makes a
      // clash on THAT address detectable everywhere.
      server.listen({ port: config.port, host: config.host }, resolve);
    });
  } catch (err) {
    // for example "port already in use": do not leave the database connection open,
    // and make sure the ORIGINAL error (with its code, such as EADDRINUSE) is what the caller sees
    await closeDatabaseQuietly(db, logger);
    throw err;
  }
  const { address: host, port } = server.address();

  let shutdownPromise = null;
  const shutdown = (reason = 'shutdown') => {
    shutdownPromise ??= (async () => {
      shuttingDown = true; // readiness now answers 503 so traffic is sent elsewhere
      logger.info({ reason }, 'shutting down');
      const closed = new Promise((resolve) => server.close(() => resolve()));
      server.closeIdleConnections();
      const force = setTimeout(() => server.closeAllConnections(), forceCloseAfterMs);
      await closed;
      clearTimeout(force);
      await db.disconnect();
      logger.info('shutdown complete');
    })();
    return shutdownPromise;
  };

  return { server, host, port, shutdown };
};
