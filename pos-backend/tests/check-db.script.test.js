// Runs the real "npm run check:db" program (as a separate process) against test databases.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, inject } from 'vitest';
import { uniqueDbName } from './helpers/testConfig.js';

const replSetUri = inject('replSetUri');
const standaloneUri = inject('standaloneUri');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const runCheck = (settings) => {
  const env = { ...process.env, NODE_ENV: 'test' };
  for (const key of ['MONGODB_URI', 'MONGODB_DB_NAME', 'PORT', 'CORS_ORIGINS']) delete env[key];
  const result = spawnSync(process.execPath, ['scripts/check-db.js'], {
    cwd: root,
    env: { ...env, ...settings },
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { code: result.status, output: `${result.stdout}${result.stderr}` };
};

describe('npm run check:db', () => {
  it('reports READY (exit code 0) for a replica set, and never prints the connection string', () => {
    const { code, output } = runCheck({ MONGODB_URI: replSetUri, MONGODB_DB_NAME: uniqueDbName() });
    expect(code).toBe(0);
    expect(output).toContain('Settings are valid');
    expect(output).toContain('Connected to the database');
    expect(output).toContain('Transactions work');
    expect(output).toContain('READY');
    expect(output).not.toContain(replSetUri);
    expect(output).not.toContain('127.0.0.1');
  });

  it('reports NOT READY (exit code 1) for a database without transactions', () => {
    const { code, output } = runCheck({ MONGODB_URI: standaloneUri, MONGODB_DB_NAME: uniqueDbName() });
    expect(code).toBe(1);
    expect(output).toMatch(/replica set/);
    expect(output).toContain('NOT READY');
  });

  it('explains missing settings (exit code 1)', () => {
    const { code, output } = runCheck({});
    expect(code).toBe(1);
    expect(output).toMatch(/MONGODB_URI/);
    expect(output).toMatch(/\.env/);
  });

  it('explains an unreachable database with a hint, and hides the password', () => {
    const { code, output } = runCheck({ MONGODB_URI: 'mongodb://appuser:TopSecretPw@127.0.0.1:1' });
    expect(code).toBe(1);
    expect(output).toContain('NOT READY');
    expect(output).toMatch(/Network Access/);
    expect(output).not.toContain('TopSecretPw');
    expect(output).not.toContain('appuser');
  });

  it('refuses an unfilled Atlas placeholder without printing it', () => {
    const { code, output } = runCheck({ MONGODB_URI: 'mongodb+srv://appuser:<db_password>@cluster0.example.mongodb.net/' });
    expect(code).toBe(1);
    expect(output).toMatch(/placeholder/);
    expect(output).not.toContain('appuser');
  });
});
