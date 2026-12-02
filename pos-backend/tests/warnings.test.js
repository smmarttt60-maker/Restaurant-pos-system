// The data layer must run without Node reporting ANY warning (such as a Mongoose deprecation notice).
// It is checked in a clean separate process so the answer cannot be hidden by other tests.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, inject } from 'vitest';
import { uniqueDbName } from './helpers/testConfig.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const replSetUri = inject('replSetUri');

const runProbe = (extraEnv = {}) => {
  const run = spawnSync(process.execPath, [path.join('tests', 'helpers', 'warningProbe.js')], {
    cwd: root,
    env: { ...process.env, NODE_ENV: 'test', PROBE_URI: replSetUri, PROBE_DB: uniqueDbName(), ...extraEnv },
    encoding: 'utf8',
    timeout: 60_000,
  });
  const line = run.stdout.split('\n').find((text) => text.startsWith('RESULT:'));
  return { status: run.status, stderr: run.stderr, result: line ? JSON.parse(line.slice('RESULT:'.length)) : null };
};

describe('no warnings from the data layer', () => {
  it('using every repository operation produces no Node warning at all', () => {
    const { status, stderr, result } = runProbe();
    expect(status, stderr).toBe(0);
    expect(result, 'the probe must report back').not.toBeNull();
    expect(result.warnings).toEqual([]);
    expect(stderr).not.toMatch(/Warning|deprecated/i);
  });

  it('really did use every operation (so a clean result is not an empty result)', () => {
    const { result } = runProbe();
    expect(result.calls).toEqual(
      expect.arrayContaining([
        'ensureIndexes', 'checkReady', 'verifyTransactions',
        'platform.create', 'platform.findActiveByCode', 'platform.findById',
        'users.create', 'users.find', 'users.findOne', 'users.findById', 'users.count', 'users.exists',
        'users.updateOne', 'users.findOneAndUpdate($set)', 'users.findOneAndUpdate($inc)', 'users.aggregate', 'transaction',
      ])
    );
  });

  it('the probe really can see warnings (so "no warnings" means something)', () => {
    const { result } = runProbe({ PROBE_EMIT_TEST_WARNING: '1' });
    expect(result.warnings).toEqual([expect.objectContaining({ code: 'PROBE_SELF_TEST', message: 'this is a test warning' })]);
  });
});
