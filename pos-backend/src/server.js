// The program you run (npm run dev / npm start). It only wires things together;
// the real work lives in the other files so it can be tested.
/* eslint-disable no-console */
import { parseEnv, EnvError } from './config/env.js';
import { createLogger } from './lib/logger.js';
import { startServer } from './bootstrap.js';
import { redactSecrets } from './lib/redact.js';

let config;
try {
  config = parseEnv();
} catch (err) {
  if (err instanceof EnvError) {
    console.error(err.message);
    console.error('\nFix the settings in your .env file (see .env.example) and start again.');
    process.exit(1);
  }
  throw err;
}

const logger = createLogger({ level: config.logLevel });

let running;
try {
  running = await startServer({ config, logger });
} catch (err) {
  logger.fatal({ err }, 'could not start the server');
  console.error(`\nCould not start: ${redactSecrets(err.message)}`);
  if (err.hint) console.error(err.hint);
  if (err.code === 'EADDRINUSE') {
    console.error(
      `Port ${config.port} is already in use on ${config.host}. Another program (perhaps an old copy of this server that is still running) is using it. Close it, or change PORT in .env.`
    );
  }
  process.exit(1);
}

logger.info({ host: running.host, port: running.port, env: config.nodeEnv }, 'server listening');

// Stop politely on Ctrl+C or when a host asks us to stop. Press Ctrl+C twice to force.
let stopping = false;
const stop = async (signal) => {
  if (stopping) {
    logger.warn('forced exit');
    process.exit(1);
  }
  stopping = true;
  try {
    await running.shutdown(signal);
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'error during shutdown');
    process.exit(1);
  }
};
for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) {
  process.on(signal, () => stop(signal));
}

// A bug we did not expect: record it, stop cleanly, and exit so a process manager can restart us.
const crash = (kind) => (err) => {
  logger.fatal({ err }, kind);
  running
    .shutdown(kind)
    .catch(() => {})
    .finally(() => process.exit(1));
};
process.on('uncaughtException', crash('uncaught exception'));
process.on('unhandledRejection', crash('unhandled rejection'));
