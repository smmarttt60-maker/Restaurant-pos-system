// Reads and checks the settings (environment variables) when the app starts.
// If anything is missing or wrong, the app refuses to start and says exactly what to fix.
// Error messages name the setting but NEVER print its value, because a value can be a secret.
import net from 'node:net';
import { z } from 'zod';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'];
const DEFAULT_DEV_ORIGIN = 'http://localhost:5173'; // the Vite dev server

export class EnvError extends Error {
  constructor(problems) {
    super(`Invalid settings:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
    this.name = 'EnvError';
    this.problems = problems;
  }
}

const isValidOrigin = (value) => {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.origin === value;
  } catch {
    return false;
  }
};

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production'], 'must be development, test or production'),
  HOST: z
    .string()
    .refine((v) => net.isIP(v) !== 0, 'must be an IP address: 127.0.0.1 (this computer only) or 0.0.0.0 (every network interface)'),
  PORT: z
    .string()
    .regex(/^\d{1,5}$/, 'must be a whole number between 1 and 65535')
    .transform(Number)
    .refine((n) => n >= 1 && n <= 65535, 'must be between 1 and 65535'),
  MONGODB_URI: z
    .string('is required (copy it from Atlas into your .env file)')
    .refine((v) => /^mongodb(\+srv)?:\/\//.test(v), 'must start with mongodb:// or mongodb+srv://')
    .refine((v) => !/[<>]/.test(v), 'still contains a placeholder such as <db_password>; put the real password there'),
  MONGODB_DB_NAME: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,38}$/, 'may only contain letters, numbers, _ and - (max 38 characters)'),
  LOG_LEVEL: z.enum(LOG_LEVELS, `must be one of: ${LOG_LEVELS.join(', ')}`).optional(),
  TRUST_PROXY: z
    .string()
    .regex(/^\d{1,2}$/, 'must be a whole number from 0 to 10')
    .transform(Number)
    .refine((n) => n <= 10, 'must be a whole number from 0 to 10'),
});

const ENV_KEYS = [...Object.keys(schema.shape), 'CORS_ORIGINS'];

// Turns "https://a.com, https://b.com" into a checked list. Pushes problems into `problems`.
const parseOrigins = (raw, isProduction, problems) => {
  const origins = raw.split(',').map((item) => item.trim()).filter(Boolean);
  if (origins.length === 0) {
    problems.push('CORS_ORIGINS: must list at least one website address');
    return [];
  }
  for (const origin of origins) {
    if (!isValidOrigin(origin)) {
      problems.push(
        'CORS_ORIGINS: every item must look like https://app.example.com (no path, no trailing slash, no *)'
      );
      return [];
    }
    if (isProduction && !origin.startsWith('https://')) {
      problems.push('CORS_ORIGINS: in production every address must start with https://');
      return [];
    }
  }
  return [...new Set(origins)];
};

// Pass any object of settings (tests do); by default the real process settings are used.
export const parseEnv = (source = process.env) => {
  // Blank values (like an empty line in .env) count as "not set".
  const input = {};
  for (const key of ENV_KEYS) {
    const value = source[key];
    if (typeof value === 'string' && value.trim() !== '') input[key] = value.trim();
  }

  const result = schema.safeParse({
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: '4000',
    MONGODB_DB_NAME: 'restaurant_pos',
    TRUST_PROXY: '0',
    ...input,
  });

  const problems = result.success
    ? []
    : result.error.issues.map((issue) => `${issue.path.join('.') || 'settings'}: ${issue.message}`);

  const nodeEnv = result.success ? result.data.NODE_ENV : input.NODE_ENV;
  const isProduction = nodeEnv === 'production';

  let corsOrigins = [];
  if (input.CORS_ORIGINS !== undefined) {
    corsOrigins = parseOrigins(input.CORS_ORIGINS, isProduction, problems);
  } else if (isProduction) {
    problems.push('CORS_ORIGINS: is required in production');
  } else {
    corsOrigins = [DEFAULT_DEV_ORIGIN];
  }

  if (problems.length > 0) throw new EnvError(problems);

  const data = result.data;
  const config = {
    nodeEnv: data.NODE_ENV,
    isProduction,
    host: data.HOST,
    port: data.PORT,
    dbName: data.MONGODB_DB_NAME,
    corsOrigins,
    logLevel: data.LOG_LEVEL ?? (data.NODE_ENV === 'test' ? 'silent' : 'info'),
    trustProxy: data.TRUST_PROXY,
  };
  // The connection string holds the database password. Making it non-enumerable means
  // console.log(config) or JSON.stringify(config) can never print it by accident.
  Object.defineProperty(config, 'mongodbUri', { value: data.MONGODB_URI, enumerable: false });
  return Object.freeze(config);
};
