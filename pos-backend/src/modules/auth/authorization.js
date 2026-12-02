// Makes sure EVERY route says who may use it, and checks it on the server.
//
//   const secure = createSecureRouter();
//   secure.get('/orders', PERMISSIONS.ORDERS_READ, handler);   // needs that permission
//   secure.get('/health', PUBLIC, handler);                    // open to everyone, on purpose
//
// A route with no declaration cannot be created with this helper, and createApp refuses to start
// if it finds any route (made another way) that has no declaration.
import { Router } from 'express';
import { AppError } from '../../lib/AppError.js';
import { can, isKnownPermission } from '../../domain/access.js';

export const PUBLIC = 'public';

// The login step (built in Step 2b) sets req.auth = { userId, restaurantId, role }.
export const requirePermission = (permission) => {
  if (!isKnownPermission(permission)) {
    throw new TypeError(`Unknown permission: ${String(permission)}`);
  }
  const middleware = (req, _res, next) => {
    if (!req.auth) return next(new AppError(401, 'UNAUTHENTICATED', 'Please sign in.'));
    if (!can(req.auth.role, permission)) {
      return next(new AppError(403, 'FORBIDDEN', 'You do not have permission to do this.'));
    }
    return next();
  };
  middleware.__permission = permission; // the marker the route check looks for
  return middleware;
};

const publicRoute = () => {
  const middleware = (_req, _res, next) => next();
  middleware.__permission = PUBLIC;
  return middleware;
};

const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

export const createSecureRouter = () => {
  const router = Router();
  const secure = { router };
  for (const method of METHODS) {
    secure[method] = (path, permission, ...handlers) => {
      const label = `${method.toUpperCase()} ${path}`;
      if (permission !== PUBLIC && !isKnownPermission(permission)) {
        throw new TypeError(`Route ${label} must declare a known permission or PUBLIC (got ${String(permission)})`);
      }
      if (handlers.length === 0) throw new TypeError(`Route ${label} has no handler`);
      router[method](path, permission === PUBLIC ? publicRoute() : requirePermission(permission), ...handlers);
      return secure;
    };
  }
  return secure;
};

// Walks every route in an Express app and lists the ones with no permission declaration.
export const findUndeclaredRoutes = (app) => {
  const missing = [];
  const walk = (stack) => {
    for (const layer of stack) {
      if (layer.route) {
        const declared = layer.route.stack.some((item) => item.handle?.__permission !== undefined);
        if (!declared) {
          missing.push(`${Object.keys(layer.route.methods).join(',').toUpperCase()} ${layer.route.path}`);
        }
      } else if (layer.handle?.stack) {
        walk(layer.handle.stack);
      }
    }
  };
  walk(app.router.stack);
  return missing;
};
