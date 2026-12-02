// "Can this computer use my database?" Run it with:  npm run check:db
// It checks your .env settings, connects, pings, and runs a transaction that is rolled back.
// It writes NOTHING to your database and never prints your password or connection string.
/* eslint-disable no-console */
import { parseEnv, EnvError } from '../src/config/env.js';
import { createDatabase, DatabaseError } from '../src/db/connection.js';

const pass = (text) => console.log(`  PASS  ${text}`);
const fail = (text) => console.log(`  FAIL  ${text}`);

console.log('\nChecking your database setup...\n');

let config;
try {
  config = parseEnv();
  pass('Settings are valid');
} catch (err) {
  fail('Settings are not valid');
  if (err instanceof EnvError) console.log(err.message);
  else console.log('Unexpected problem reading settings.');
  console.log('\nFix your .env file (compare it with .env.example) and run this check again.\n');
  process.exit(1);
}

const db = createDatabase({ readinessCacheMs: 0 });
let exitCode = 1;
try {
  await db.connect({ uri: config.mongodbUri, dbName: config.dbName });
  pass(`Connected to the database "${config.dbName}"`);

  const ready = await db.checkReady();
  if (ready.ready) pass('Database answers (ping)');

  const transactions = await db.verifyTransactions({ force: true });
  if (transactions.ok) {
    pass('Transactions work (a test transaction was run and rolled back; nothing was saved)');
    console.log('\nResult: READY. Your database can be used by the backend.\n');
    exitCode = 0;
  } else {
    fail(transactions.reason);
    console.log('\nResult: NOT READY. The backend needs a replica set (MongoDB Atlas clusters are one).\n');
  }
} catch (err) {
  fail(err instanceof DatabaseError ? err.message.split('. ')[0] : 'Unexpected problem');
  if (err instanceof DatabaseError && err.hint) console.log(`\n  What to check: ${err.hint}`);
  console.log('\nResult: NOT READY.\n');
} finally {
  await db.disconnect().catch(() => {});
}
process.exit(exitCode);
