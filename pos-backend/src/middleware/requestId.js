// Gives every request an ID so one request can be followed through the logs, and so a
// customer can quote the ID when something goes wrong. A proxy may supply the ID;
// we only accept it if it is short and made of safe characters (prevents log tampering).
import { randomUUID } from 'node:crypto';

const SAFE_ID = /^[A-Za-z0-9._-]{8,64}$/;

export const requestId = (req, res, next) => {
  const incoming = req.get('x-request-id');
  req.id = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();
  res.setHeader('X-Request-Id', req.id);
  next();
};
