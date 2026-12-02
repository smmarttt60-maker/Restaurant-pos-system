// Runs in a SEPARATE Node process (started by warnings.test.js). It uses every operation of the
// data layer and records any warning Node reports (for example a deprecation notice from Mongoose).
// It prints one line starting with "RESULT:" for the test to read.
import mongoose from 'mongoose';
import { createDatabase } from '../../src/db/connection.js';
import { createPlatformRepository } from '../../src/db/platformRepository.js';
import { createRepositories } from '../../src/db/repositories.js';

const warnings = [];
process.on('warning', (warning) => warnings.push({ name: warning.name, code: warning.code, message: warning.message }));

const calls = [];
const step = async (name, action) => {
  const result = await action();
  calls.push(name);
  return result;
};

const db = createDatabase({ readinessCacheMs: 0 });
await db.connect({ uri: process.env.PROBE_URI, dbName: process.env.PROBE_DB });

await step('ensureIndexes', () => db.ensureIndexes());
await step('checkReady', () => db.checkReady());
await step('verifyTransactions', () => db.verifyTransactions({ force: true }));

const platform = createPlatformRepository();
const restaurant = await step('platform.create', () => platform.create({ code: 'probe-restaurant', name: 'Probe' }));
await step('platform.findActiveByCode', () => platform.findActiveByCode('probe-restaurant'));
await step('platform.findById', () => platform.findById(restaurant._id));

const users = createRepositories(restaurant._id).users;
const person = await step('users.create', () => users.create({ username: 'probe', displayName: 'Probe', role: 'cashier' }));
await step('users.find', () => users.find());
await step('users.findOne', () => users.findOne({ username: 'probe' }));
await step('users.findById', () => users.findById(person._id));
await step('users.count', () => users.count());
await step('users.exists', () => users.exists({ username: 'probe' }));
await step('users.updateOne', () => users.updateOne({ _id: person._id }, { $set: { displayName: 'Probe 2' } }));
await step('users.findOneAndUpdate($set)', () => users.findOneAndUpdate({ _id: person._id }, { $set: { displayName: 'Probe 3' } }));
await step('users.findOneAndUpdate($inc)', () => users.findOneAndUpdate({ _id: person._id }, { $inc: { failedLoginCount: 1 } }));
await step('users.aggregate', () => users.aggregate([{ $group: { _id: '$role', total: { $sum: 1 } } }]));
await step('transaction', () =>
  mongoose.connection.transaction(async (session) => {
    await users.create({ username: 'probe-2', displayName: 'Probe Two', role: 'kitchen' }, { session });
    await users.updateOne({ username: 'probe-2' }, { $set: { status: 'disabled' } }, { session });
    await users.findOneAndUpdate({ username: 'probe-2' }, { $set: { status: 'active' } }, { session });
    await users.find({}, { session });
  })
);

if (process.env.PROBE_EMIT_TEST_WARNING) {
  // Used only by the test that proves this probe really can see warnings.
  process.emitWarning('this is a test warning', { code: 'PROBE_SELF_TEST' });
}

await new Promise((resolve) => setTimeout(resolve, 200)); // warnings are delivered a moment later
await db.disconnect();
process.stdout.write(`RESULT:${JSON.stringify({ warnings, calls })}\n`);
