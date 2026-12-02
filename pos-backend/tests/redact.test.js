import { describe, it, expect } from 'vitest';
import { redactSecrets } from '../src/lib/redact.js';
import { createLogCapture } from './helpers/logCapture.js';

describe('redactSecrets', () => {
  it('removes credentials from mongodb+srv and mongodb connection strings but keeps the host', () => {
    expect(redactSecrets('failed mongodb+srv://user:pass123@cluster0.abc.mongodb.net/db')).toBe(
      'failed mongodb+srv://[REDACTED]@cluster0.abc.mongodb.net/db'
    );
    expect(redactSecrets('mongodb://u:p@127.0.0.1:27017')).toBe('mongodb://[REDACTED]@127.0.0.1:27017');
  });

  it('handles several strings, upper case, and passwords containing @ or :', () => {
    const text = 'a MONGODB://x:y@h1 and mongodb://me:p@ss:w0rd@h2/db';
    const out = redactSecrets(text);
    expect(out).not.toMatch(/x:y|p@ss|w0rd/);
    expect(out).toContain('h1');
    expect(out).toContain('h2/db');
  });

  it('leaves text without credentials alone, and non-strings untouched', () => {
    expect(redactSecrets('plain message')).toBe('plain message');
    expect(redactSecrets('mongodb://127.0.0.1:27017')).toBe('mongodb://127.0.0.1:27017');
    expect(redactSecrets(undefined)).toBeUndefined();
    expect(redactSecrets(42)).toBe(42);
  });
});

describe('logger redaction', () => {
  it('hides passwords, tokens, cookies and connection strings, but keeps normal fields', () => {
    const { logger, text } = createLogCapture();
    logger.info(
      {
        password: 'pw-1',
        user: { password: 'pw-2', name: 'ali' },
        token: 'tok-1',
        mongodbUri: 'mongodb+srv://a:pw-3@h/',
        data: { user: { password: 'pw-4' } },
        recoveryCodes: ['code-1'],
        req: { headers: { cookie: 'sid=cookie-secret', authorization: 'Bearer auth-secret', accept: 'json' } },
        res: { headers: { 'set-cookie': ['sid=set-cookie-secret'] } },
        orderNumber: 7,
      },
      'hello'
    );
    const out = text();
    for (const secret of ['pw-1', 'pw-2', 'tok-1', 'pw-3', 'pw-4', 'code-1', 'cookie-secret', 'auth-secret', 'set-cookie-secret']) {
      expect(out, `${secret} must not appear in the log`).not.toContain(secret);
    }
    expect(out).toContain('[REDACTED]');
    expect(out).toContain('"orderNumber":7');
    expect(out).toContain('"name":"ali"');
    expect(out).toContain('"accept":"json"');
  });

  it('hides PINs, device credentials and private keys (for the offline sign-in work still to come)', () => {
    const { logger, text } = createLogCapture();
    logger.info(
      {
        pin: '123456-a',
        body: { newPin: '654321-b', managerPin: '111222-c', deviceCredential: 'dev-cred-d' },
        data: { staff: { pin: '999888-e' }, device: { deviceSecret: 'dev-secret-f' } },
        privateKey: 'key-g',
        pinVerifier: 'verifier-h',
        orderNumber: 9,
      },
      'pin test'
    );
    const out = text();
    for (const secret of ['123456-a', '654321-b', '111222-c', 'dev-cred-d', '999888-e', 'dev-secret-f', 'key-g', 'verifier-h']) {
      expect(out, `${secret} must not appear in the log`).not.toContain(secret);
    }
    expect(out).toContain('"orderNumber":9');
  });

  it('writes structured JSON with the level as a word and the service name', () => {
    const { logger, entries } = createLogCapture();
    logger.warn('careful');
    const [entry] = entries();
    expect(entry).toMatchObject({ level: 'warn', service: 'pos-backend', msg: 'careful' });
    expect(typeof entry.time).toBe('string');
  });

  it('removes connection-string passwords from logged errors (message and stack)', () => {
    const { logger, text } = createLogCapture();
    logger.error({ err: new Error('connect failed for mongodb+srv://appuser:HuntER2@cluster0.x.mongodb.net/') }, 'db problem');
    const out = text();
    expect(out).not.toContain('HuntER2');
    expect(out).not.toContain('appuser');
    expect(out).toContain('cluster0.x.mongodb.net');
  });

  it('respects the log level', () => {
    const { logger, entries } = createLogCapture('warn');
    logger.info('quiet');
    logger.warn('loud');
    expect(entries().map((e) => e.msg)).toEqual(['loud']);
  });
});
