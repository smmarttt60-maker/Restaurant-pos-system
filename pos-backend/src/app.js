// Builds the Express application. It is created by a function (and does not start listening)
// so that tests can build as many independent copies as they need.
import express from 'express';
import pinoHttp from 'pino-http';
import { API_PREFIX, BODY_LIMIT } from './config/constants.js';
import { requestId } from './middleware/requestId.js';
import { securityHeaders, noStore, corsAllowlist } from './middleware/security.js';
import { notFound } from './middleware/notFound.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import { createHealthRouter } from './modules/health/health.routes.js';
import { findUndeclaredRoutes } from './modules/auth/authorization.js';

// `modules` lets later steps plug in features: [{ path: '/orders', router }].
export const createApp = ({ config, logger, db, lifecycle = { isShuttingDown: () => false }, modules = [] }) => {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(requestId);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      // Log only what we need: never headers (cookies, tokens) and never the query string.
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, path: (req.originalUrl ?? req.url).split('?')[0] }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
      customLogLevel: (req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        if ((req.originalUrl ?? req.url).startsWith(`${API_PREFIX}/health`)) return 'debug'; // monitors call often
        return 'info';
      },
    })
  );
  app.use(securityHeaders());
  app.use(noStore);
  app.use(corsAllowlist(config.corsOrigins));
  app.use(express.json({ limit: BODY_LIMIT }));

  app.use(API_PREFIX, createHealthRouter({ db, lifecycle }));
  for (const { path, router } of modules) {
    app.use(`${API_PREFIX}${path}`, router);
  }

  // Safety net: refuse to build an app that has a route nobody declared a permission for.
  const undeclared = findUndeclaredRoutes(app);
  if (undeclared.length > 0) {
    throw new Error(`Routes without a declared permission (use createSecureRouter): ${undeclared.join(', ')}`);
  }

  app.use(notFound);
  app.use(createErrorHandler({ logger }));
  return app;
};
