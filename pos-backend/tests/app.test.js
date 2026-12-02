import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { AppError } from '../src/lib/AppError.js';
import { createSecureRouter, PUBLIC } from '../src/modules/auth/authorization.js';
import { makeConfig } from './helpers/testConfig.js';
import { createFakeDb } from './helpers/fakeDb.js';
import { createLogCapture } from './helpers/logCapture.js';

const ALLOWED = 'http://localhost:5173';

const build = ({ db = createFakeDb(), config = makeConfig(), modules = [], lifecycle } = {}) => {
  const log = createLogCapture();
  const app = createApp({ config, logger: log.logger, db, modules, ...(lifecycle ? { lifecycle } : {}) });
  return { app, db, log };
};

// A test-only feature with public routes. Routes must declare a permission, like real ones.
const moduleWith = (register) => {
  const secure = createSecureRouter();
  register({
    get: (path, handler) => secure.get(path, PUBLIC, handler),
  });
  return { path: '/test', router: secure.router };
};

describe('health endpoints', () => {
  it('GET /api/v1/health says the program is running, without touching the database', async () => {
    const { app, db } = build();
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body).toEqual({ status: 'ok' });
    expect(db.checkReady).not.toHaveBeenCalled();
  });

  it('GET /api/v1/health/ready is 200 when the database is ready', async () => {
    const { app } = build({ db: createFakeDb({ ready: true }) });
    const res = await request(app).get('/api/v1/health/ready');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ready' });
  });

  it('is 503 when the database is not ready, and exposes NO internal details', async () => {
    const reason = 'secret-internal: connection to cluster0.internal-host:27017 refused';
    const { app, log } = build({ db: createFakeDb({ ready: false, reason }) });
    const res = await request(app).get('/api/v1/health/ready');

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      error: { code: 'NOT_READY', message: 'The service is not ready to accept requests.', requestId: res.headers['x-request-id'] },
    });
    expect(JSON.stringify(res.body)).not.toContain('secret-internal');
    expect(JSON.stringify(res.headers)).not.toContain('secret-internal');
    // ...but the reason IS in the server log, so you can debug it
    expect(log.text()).toContain('secret-internal');
  });

  it('is 503 while the server is shutting down, without even asking the database', async () => {
    const { app, db } = build({ lifecycle: { isShuttingDown: () => true } });
    const res = await request(app).get('/api/v1/health/ready');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('NOT_READY');
    expect(db.checkReady).not.toHaveBeenCalled();
  });

  it('recovers: 503 first, then 200 once the database comes back', async () => {
    const db = { checkReady: vi.fn().mockResolvedValueOnce({ ready: false, reason: 'down' }).mockResolvedValueOnce({ ready: true }) };
    const { app } = build({ db });
    expect((await request(app).get('/api/v1/health/ready')).status).toBe(503);
    expect((await request(app).get('/api/v1/health/ready')).status).toBe(200);
  });
});

describe('consistent errors', () => {
  it('unknown path -> 404 in the standard format', async () => {
    const { app } = build();
    const res = await request(app).get('/api/v1/nope');
    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({ code: 'NOT_FOUND', requestId: res.headers['x-request-id'] });
    expect(typeof res.body.error.message).toBe('string');
  });

  it('wrong method on a real path -> 404 as well (nothing is revealed)', async () => {
    const { app } = build();
    expect((await request(app).post('/api/v1/health/ready')).status).toBe(404);
  });

  it('malformed JSON -> 400 INVALID_JSON', async () => {
    const { app } = build();
    const res = await request(app).post('/api/v1/anything').set('Content-Type', 'application/json').send('{"broken": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
    expect(JSON.stringify(res.body)).not.toMatch(/SyntaxError|Unexpected|at /);
  });

  it('a body over 100kb -> 413 PAYLOAD_TOO_LARGE, but a 90kb body is accepted by the parser', async () => {
    const { app } = build();
    const big = JSON.stringify({ data: 'x'.repeat(150 * 1024) });
    const tooLarge = await request(app).post('/api/v1/anything').set('Content-Type', 'application/json').send(big);
    expect(tooLarge.status).toBe(413);
    expect(tooLarge.body.error.code).toBe('PAYLOAD_TOO_LARGE');

    const ok = JSON.stringify({ data: 'x'.repeat(90 * 1024) });
    const accepted = await request(app).post('/api/v1/anything').set('Content-Type', 'application/json').send(ok);
    expect(accepted.status).toBe(404); // got past the body reader; only the route does not exist
  });

  it('an unsupported content encoding -> 415', async () => {
    const { app } = build();
    const res = await request(app)
      .post('/api/v1/anything')
      .set('Content-Type', 'application/json')
      .set('Content-Encoding', 'weird-encoding')
      .send('{"a":1}');
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('a thrown AppError keeps its status, code and (safe) message', async () => {
    const modules = [moduleWith((r) => r.get('/conflict', () => { throw new AppError(409, 'CONFLICT', 'That already exists.'); }))];
    const { app } = build({ modules });
    const res = await request(app).get('/api/v1/test/conflict');
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'CONFLICT', message: 'That already exists.' });
  });

  it.each([
    ['development', false],
    ['production', true],
  ])('an unexpected error in %s -> generic 500, no stack, no secrets, logged in full', async (_name, isProduction) => {
    const modules = [moduleWith((r) => r.get('/boom', () => { throw new Error('db password is hunter2 at /srv/app/secret.js'); }))];
    const { app, log } = build({ modules, config: makeConfig({ isProduction, nodeEnv: isProduction ? 'production' : 'development' }) });
    const res = await request(app).get('/api/v1/test/boom');

    expect(res.status).toBe(500);
    expect(res.body.error).toMatchObject({ code: 'INTERNAL_ERROR', message: 'Something went wrong on our side.' });
    const raw = res.text;
    expect(raw).not.toContain('hunter2');
    expect(raw).not.toContain('secret.js');
    expect(raw).not.toMatch(/stack|\bat \w/i);
    expect(Object.keys(res.body.error).sort()).toEqual(['code', 'message', 'requestId']);
    // the developer can still see the real problem in the log
    expect(log.text()).toContain('hunter2');
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('errors from async code are caught too (Express 5)', async () => {
    const modules = [moduleWith((r) => r.get('/async', async () => { throw new Error('async failure'); }))];
    const { app } = build({ modules });
    const res = await request(app).get('/api/v1/test/async');
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
  });

  it('later features can plug in under /api/v1', async () => {
    const modules = [moduleWith((r) => r.get('/hello', (_req, res) => res.json({ hi: true })))];
    const { app } = build({ modules });
    const res = await request(app).get('/api/v1/test/hello');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ hi: true });
  });
});

describe('request IDs', () => {
  it('every response has a different ID', async () => {
    const { app } = build();
    const a = await request(app).get('/api/v1/health');
    const b = await request(app).get('/api/v1/health');
    expect(a.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(a.headers['x-request-id']).not.toBe(b.headers['x-request-id']);
  });

  it('keeps a safe ID sent by a proxy', async () => {
    const { app } = build();
    const res = await request(app).get('/api/v1/health').set('X-Request-Id', 'proxy-abc_123.XYZ');
    expect(res.headers['x-request-id']).toBe('proxy-abc_123.XYZ');
  });

  it.each(['short', 'x'.repeat(65), '<script>alert(1)</script>', 'has spaces in it here', 'semi;colon;value'])(
    'replaces an unsafe ID (%s)',
    async (bad) => {
      const { app } = build();
      const res = await request(app).get('/api/v1/health').set('X-Request-Id', bad);
      expect(res.headers['x-request-id']).not.toBe(bad);
      expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    }
  );
});

describe('security headers', () => {
  it('sends protective headers, hides Express, and forbids caching', async () => {
    const { app } = build();
    const res = await request(app).get('/api/v1/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeDefined();
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['referrer-policy']).toBeDefined();
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('the same headers are on error responses', async () => {
    const { app } = build();
    const res = await request(app).get('/api/v1/nope');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toBe('no-store');
  });
});

describe('CORS allowlist', () => {
  it('lets an allowed website call the API (with cookies)', async () => {
    const { app } = build();
    const res = await request(app).get('/api/v1/health').set('Origin', ALLOWED);
    expect(res.headers['access-control-allow-origin']).toBe(ALLOWED);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    expect(res.headers['access-control-expose-headers']).toMatch(/X-Request-Id/i);
    expect(res.headers.vary).toMatch(/Origin/);
  });

  it.each(['https://evil.example', 'http://localhost:5174', 'http://localhost:5173.evil.com', 'null', 'HTTP://LOCALHOST:5173'])(
    'gives no permission to %s',
    async (origin) => {
      const { app } = build();
      const res = await request(app).get('/api/v1/health').set('Origin', origin);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
      expect(res.headers['access-control-allow-credentials']).toBeUndefined();
    }
  );

  it('never answers with a wildcard', async () => {
    const { app } = build();
    for (const origin of [ALLOWED, 'https://evil.example', undefined]) {
      const req = request(app).get('/api/v1/health');
      const res = await (origin ? req.set('Origin', origin) : req);
      expect(res.headers['access-control-allow-origin']).not.toBe('*');
    }
  });

  it('adds no CORS headers when there is no Origin (curl, server-to-server)', async () => {
    const { app } = build();
    const res = await request(app).get('/api/v1/health');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('answers a browser preflight for an allowed website', async () => {
    const { app } = build();
    const res = await request(app)
      .options('/api/v1/health')
      .set('Origin', ALLOWED)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(ALLOWED);
    expect(res.headers['access-control-allow-methods']).toMatch(/POST/);
    expect(res.headers['access-control-allow-headers']).toMatch(/content-type/i);
    expect(res.headers['access-control-max-age']).toBe('600');
  });

  it('refuses permission in a preflight from another website', async () => {
    const { app } = build();
    const res = await request(app)
      .options('/api/v1/health')
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'POST');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.headers['access-control-allow-methods']).toBeUndefined();
  });

  it('only allows the websites in the configuration', async () => {
    const { app } = build({ config: makeConfig({ corsOrigins: ['https://pos.example.com'] }) });
    expect((await request(app).get('/api/v1/health').set('Origin', ALLOWED)).headers['access-control-allow-origin']).toBeUndefined();
    expect((await request(app).get('/api/v1/health').set('Origin', 'https://pos.example.com')).headers['access-control-allow-origin']).toBe('https://pos.example.com');
  });
});

describe('proxy setting', () => {
  const ipModule = moduleWith((r) => r.get('/ip', (req, res) => res.json({ ip: req.ip })));

  it('ignores X-Forwarded-For when no proxy is trusted (cannot be faked)', async () => {
    const { app } = build({ modules: [ipModule], config: makeConfig({ trustProxy: 0 }) });
    const res = await request(app).get('/api/v1/test/ip').set('X-Forwarded-For', '203.0.113.9');
    expect(res.body.ip).not.toContain('203.0.113.9');
  });

  it('uses X-Forwarded-For when one proxy is trusted', async () => {
    const { app } = build({ modules: [ipModule], config: makeConfig({ trustProxy: 1 }) });
    const res = await request(app).get('/api/v1/test/ip').set('X-Forwarded-For', '203.0.113.9');
    expect(res.body.ip).toBe('203.0.113.9');
  });
});

describe('request logging', () => {
  it('logs the path only: never the query string, cookies or authorization', async () => {
    const { app, log } = build();
    await request(app)
      .get('/api/v1/nope?token=QUERY-SECRET')
      .set('Cookie', 'sid=COOKIE-SECRET')
      .set('Authorization', 'Bearer AUTH-SECRET');
    const out = log.text();
    expect(out).toContain('/api/v1/nope');
    for (const secret of ['QUERY-SECRET', 'COOKIE-SECRET', 'AUTH-SECRET']) expect(out).not.toContain(secret);
    // pino-http logs one "request completed" line per request; that is the one carrying the status
    const entry = log.entries().find((e) => e.req?.path === '/api/v1/nope' && e.res);
    expect(entry.req.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(entry.res.statusCode).toBe(404);
  });

  it('keeps routine health checks out of the normal (info) log', async () => {
    const infoLog = createLogCapture('info');
    const app = createApp({ config: makeConfig(), logger: infoLog.logger, db: createFakeDb() });
    await request(app).get('/api/v1/health');
    expect(infoLog.text()).toBe('');
  });
});
