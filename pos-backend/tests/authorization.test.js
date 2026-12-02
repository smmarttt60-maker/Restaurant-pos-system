import { describe, it, expect } from 'vitest';
import express, { Router } from 'express';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createSecureRouter, requirePermission, findUndeclaredRoutes, PUBLIC } from '../src/modules/auth/authorization.js';
import { PERMISSIONS, PERMISSION_VALUES, ROLE_VALUES, can } from '../src/domain/access.js';
import { makeConfig } from './helpers/testConfig.js';
import { createFakeDb } from './helpers/fakeDb.js';
import { createLogCapture } from './helpers/logCapture.js';

// A pretend "login": the test says which role is calling. (Real login arrives in Step 2b.)
const withTestAuth = (secure) => {
  secure.router.use((req, _res, next) => {
    const role = req.get('x-test-role');
    if (role !== undefined) req.auth = { userId: 'user-1', restaurantId: 'restaurant-1', role };
    next();
  });
};

const buildApp = (register) => {
  const secure = createSecureRouter();
  withTestAuth(secure);
  register(secure);
  const app = createApp({
    config: makeConfig(),
    logger: createLogCapture().logger,
    db: createFakeDb(),
    modules: [{ path: '/t', router: secure.router }],
  });
  return app;
};

describe('requirePermission', () => {
  it('refuses to be created for a permission that does not exist', () => {
    expect(() => requirePermission('orders:everything')).toThrow(/Unknown permission/);
    expect(() => requirePermission(undefined)).toThrow(/Unknown permission/);
  });

  it('answers 401 when nobody is signed in, in the standard error format', async () => {
    const app = buildApp((s) => s.get('/x', PERMISSIONS.ORDERS_READ, (_req, res) => res.json({ ok: true })));
    const res = await request(app).get('/api/v1/t/x');
    expect(res.status).toBe(401);
    expect(res.body.error).toMatchObject({ code: 'UNAUTHENTICATED', requestId: res.headers['x-request-id'] });
  });

  it('answers 403 when the role lacks the permission, and never runs the handler', async () => {
    let ran = false;
    const app = buildApp((s) =>
      s.post('/orders', PERMISSIONS.ORDERS_CREATE, (_req, res) => {
        ran = true;
        res.json({ ok: true });
      })
    );
    const res = await request(app).post('/api/v1/t/orders').set('x-test-role', 'kitchen');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(ran).toBe(false);
  });

  it('lets an allowed role through', async () => {
    const app = buildApp((s) => s.post('/orders', PERMISSIONS.ORDERS_CREATE, (_req, res) => res.json({ ok: true })));
    const res = await request(app).post('/api/v1/t/orders').set('x-test-role', 'cashier');
    expect(res.status).toBe(200);
  });

  it.each(['hacker', 'OWNER', '', 'constructor', '__proto__'])('treats the made-up role %j as forbidden', async (role) => {
    const app = buildApp((s) => s.get('/x', PERMISSIONS.ORDERS_READ, (_req, res) => res.json({ ok: true })));
    const res = await request(app).get('/api/v1/t/x').set('x-test-role', role);
    expect(res.status).toBe(403);
  });

  it('checks EVERY role against EVERY permission, and the result always matches the table', async () => {
    const app = buildApp((s) => {
      PERMISSION_VALUES.forEach((permission, index) => s.get(`/p/${index}`, permission, (_req, res) => res.json({ ok: true })));
    });
    for (const role of ROLE_VALUES) {
      for (const [index, permission] of PERMISSION_VALUES.entries()) {
        const res = await request(app).get(`/api/v1/t/p/${index}`).set('x-test-role', role);
        expect(res.status, `${role} on ${permission}`).toBe(can(role, permission) ? 200 : 403);
      }
    }
  });

  it('a PUBLIC route needs no sign-in', async () => {
    const app = buildApp((s) => s.get('/open', PUBLIC, (_req, res) => res.json({ open: true })));
    const res = await request(app).get('/api/v1/t/open');
    expect(res.status).toBe(200);
  });
});

describe('createSecureRouter', () => {
  it.each([
    ['no permission at all (handler passed instead)', (s) => s.get('/x', () => {})],
    ['a permission that does not exist', (s) => s.get('/x', 'orders:everything', () => {})],
    ['an empty permission', (s) => s.get('/x', '', () => {})],
    ['undefined', (s) => s.post('/x', undefined, () => {})],
    ['no handler', (s) => s.get('/x', PERMISSIONS.ORDERS_READ)],
  ])('refuses a route with %s', (_name, register) => {
    expect(() => register(createSecureRouter())).toThrow(TypeError);
  });

  it('supports every method used by the API', () => {
    const secure = createSecureRouter();
    for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
      expect(() => secure[method]('/x', PUBLIC, () => {})).not.toThrow();
    }
  });
});

describe('finding routes with no declared permission', () => {
  it('reports plain routes, in plain routers and directly on the app', () => {
    const app = express();
    const plain = Router();
    plain.get('/sneaky', (_req, res) => res.end());
    app.use('/api', plain);
    app.post('/direct', (_req, res) => res.end());
    expect(findUndeclaredRoutes(app).sort()).toEqual(['GET /sneaky', 'POST /direct']);
  });

  it('reports nothing for secure routes, and ignores ordinary middleware', () => {
    const app = express();
    const secure = createSecureRouter();
    secure.get('/a', PUBLIC, (_req, res) => res.end());
    secure.get('/b', PERMISSIONS.MENU_READ, (_req, res) => res.end());
    app.use((_req, _res, next) => next());
    app.use('/api', secure.router);
    expect(findUndeclaredRoutes(app)).toEqual([]);
  });

  it('createApp REFUSES to build an app that contains an undeclared route', () => {
    const plain = Router();
    plain.get('/forgot-to-protect', (_req, res) => res.json({ secret: true }));
    expect(() =>
      createApp({ config: makeConfig(), logger: createLogCapture().logger, db: createFakeDb(), modules: [{ path: '/oops', router: plain }] })
    ).toThrow(/without a declared permission.*GET \/forgot-to-protect/);
  });

  it('the real app has no undeclared routes, and its health routes are PUBLIC on purpose', async () => {
    const app = createApp({ config: makeConfig(), logger: createLogCapture().logger, db: createFakeDb() });
    expect(findUndeclaredRoutes(app)).toEqual([]);
    expect((await request(app).get('/api/v1/health')).status).toBe(200);
  });
});
