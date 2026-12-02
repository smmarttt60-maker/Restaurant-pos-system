// Security-related middleware: standard headers, CORS allowlist, no caching of API answers.
import helmet from 'helmet';
import cors from 'cors';

// Adds protective HTTP headers (no MIME sniffing, no framing, HSTS, and so on).
export const securityHeaders = () => helmet();

// API answers can contain private business data, so browsers/proxies must not store them.
export const noStore = (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
};

// Only websites in the allowlist may call this API from a browser.
// "credentials: true" lets the browser send the login cookie (needed from Step 2).
// Requests with no Origin header (for example curl or server-to-server) are unaffected by CORS.
export const corsAllowlist = (allowedOrigins) => {
  const allowed = new Set(allowedOrigins);
  return cors({
    origin: (origin, callback) => callback(null, Boolean(origin) && allowed.has(origin)),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'X-Request-Id'], // later steps add more as they need them
    exposedHeaders: ['X-Request-Id'],
    maxAge: 600,
    optionsSuccessStatus: 204,
  });
};
