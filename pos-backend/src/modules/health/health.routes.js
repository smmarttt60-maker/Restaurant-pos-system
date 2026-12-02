// Two checks that monitoring tools (and you) can call:
//   /health        "is the program running?"          (cheap, never touches the database)
//   /health/ready  "can it actually serve requests?"  (database reachable + transactions work)
import { AppError } from '../../lib/AppError.js';
import { createSecureRouter, PUBLIC } from '../auth/authorization.js';

export const createHealthRouter = ({ db, lifecycle }) => {
  const secure = createSecureRouter();

  // Both are PUBLIC on purpose: monitoring tools call them without signing in.
  secure.get('/health', PUBLIC, (_req, res) => {
    res.json({ status: 'ok' });
  });

  secure.get('/health/ready', PUBLIC, async (req, res, next) => {
    const notReady = () => new AppError(503, 'NOT_READY', 'The service is not ready to accept requests.');

    if (lifecycle.isShuttingDown()) return next(notReady());

    const result = await db.checkReady();
    if (!result.ready) {
      // The reason may contain internal details, so it goes to the log only.
      req.log.warn({ reason: result.reason }, 'readiness check failed');
      return next(notReady());
    }
    return res.json({ status: 'ready' });
  });

  return secure.router;
};
