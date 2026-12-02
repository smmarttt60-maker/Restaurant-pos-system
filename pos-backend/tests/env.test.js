import { describe, it, expect } from 'vitest';
import { parseEnv, EnvError } from '../src/config/env.js';

const SECRET = 'SuperSecret123';
const URI = `mongodb+srv://appuser:${SECRET}@cluster0.example.mongodb.net/?retryWrites=true`;
const valid = (extra = {}) => ({ MONGODB_URI: URI, ...extra });

// Returns the list of problems, and checks that the failure is an EnvError.
const problemsOf = (source) => {
  try {
    parseEnv(source);
  } catch (err) {
    expect(err).toBeInstanceOf(EnvError);
    return err.problems;
  }
  throw new Error('expected parseEnv to throw');
};

describe('parseEnv: valid settings', () => {
  it('accepts the minimum and fills in safe defaults', () => {
    const config = parseEnv(valid());
    expect(config).toMatchObject({
      nodeEnv: 'development',
      isProduction: false,
      host: '127.0.0.1',
      port: 4000,
      dbName: 'restaurant_pos',
      corsOrigins: ['http://localhost:5173'],
      logLevel: 'info',
      trustProxy: 0,
    });
    expect(config.mongodbUri).toBe(URI);
  });

  it('is quiet by default when running tests', () => {
    expect(parseEnv(valid({ NODE_ENV: 'test' })).logLevel).toBe('silent');
  });

  it('reads explicit values', () => {
    const config = parseEnv(
      valid({ NODE_ENV: 'production', HOST: '0.0.0.0', PORT: '5000', MONGODB_DB_NAME: 'my-db_1', LOG_LEVEL: 'debug', TRUST_PROXY: '1', CORS_ORIGINS: 'https://pos.example.com' })
    );
    expect(config).toMatchObject({
      nodeEnv: 'production',
      isProduction: true,
      host: '0.0.0.0',
      port: 5000,
      dbName: 'my-db_1',
      logLevel: 'debug',
      trustProxy: 1,
      corsOrigins: ['https://pos.example.com'],
    });
  });

  it('treats blank values as "not set" and trims spaces', () => {
    const config = parseEnv(valid({ PORT: '', CORS_ORIGINS: '   ', LOG_LEVEL: ' ', MONGODB_DB_NAME: '  mydb ' }));
    expect(config.port).toBe(4000);
    expect(config.corsOrigins).toEqual(['http://localhost:5173']);
    expect(config.dbName).toBe('mydb');
  });

  it('keeps the connection string out of console.log and JSON, but still usable', () => {
    const config = parseEnv(valid());
    expect(JSON.stringify(config)).not.toContain(SECRET);
    expect(Object.keys(config)).not.toContain('mongodbUri');
    expect(config.mongodbUri).toBe(URI);
  });

  it('is read-only after creation', () => {
    const config = parseEnv(valid());
    expect(() => {
      config.port = 1;
    }).toThrow();
  });
});

describe('parseEnv: MONGODB_URI', () => {
  it('is required', () => {
    expect(problemsOf({}).join('\n')).toMatch(/MONGODB_URI: is required/);
    expect(problemsOf({ MONGODB_URI: '' }).join('\n')).toMatch(/MONGODB_URI: is required/);
  });

  it.each(['http://example.com', 'postgres://u:p@host/db', 'cluster0.mongodb.net', 'mongodb:/missing-slash'])(
    'rejects %s',
    (bad) => {
      expect(problemsOf({ MONGODB_URI: bad }).join('\n')).toMatch(/MONGODB_URI: must start with mongodb/);
    }
  );

  it('rejects an Atlas placeholder that was never replaced', () => {
    const problems = problemsOf({ MONGODB_URI: 'mongodb+srv://appuser:<db_password>@cluster0.example.mongodb.net/' });
    expect(problems.join('\n')).toMatch(/placeholder/);
  });

  it('accepts a plain local-style string too', () => {
    expect(parseEnv({ MONGODB_URI: 'mongodb://127.0.0.1:27017' }).mongodbUri).toBe('mongodb://127.0.0.1:27017');
  });
});

describe('parseEnv: other settings', () => {
  it.each(['0', '65536', '99999', 'abc', '4000abc', '-1', '1.5', '4e3', '0x10', '123456'])('rejects PORT=%s', (bad) => {
    expect(problemsOf(valid({ PORT: bad })).join('\n')).toMatch(/PORT:/);
  });

  it.each(['1', '80', '4000', '65535'])('accepts PORT=%s', (good) => {
    expect(parseEnv(valid({ PORT: good })).port).toBe(Number(good));
  });

  it('listens only on this computer unless told otherwise (other devices on the network cannot reach it)', () => {
    expect(parseEnv(valid()).host).toBe('127.0.0.1');
  });

  it.each(['127.0.0.1', '0.0.0.0', '192.168.1.20', '::1', '::'])('accepts HOST=%s', (good) => {
    expect(parseEnv(valid({ HOST: good })).host).toBe(good);
  });

  it.each(['localhost', 'example.com', '256.256.256.256', '127.0.0.1:4000', '0.0.0.0/0', 'all', '1.2.3'])(
    'rejects HOST=%s (it must be an IP address, so there is no guessing)',
    (bad) => {
      expect(problemsOf(valid({ HOST: bad })).join('\n')).toMatch(/HOST:/);
    }
  );

  it('rejects an unknown NODE_ENV and LOG_LEVEL', () => {
    expect(problemsOf(valid({ NODE_ENV: 'staging' })).join('\n')).toMatch(/NODE_ENV:/);
    expect(problemsOf(valid({ LOG_LEVEL: 'loud' })).join('\n')).toMatch(/LOG_LEVEL:/);
  });

  it.each(['-1', '11', 'abc', '1.5', '100'])('rejects TRUST_PROXY=%s', (bad) => {
    expect(problemsOf(valid({ TRUST_PROXY: bad })).join('\n')).toMatch(/TRUST_PROXY:/);
  });

  it.each(['has space', 'a/b', 'a.b', 'a$b', 'x'.repeat(39), 'نام'])('rejects MONGODB_DB_NAME=%s', (bad) => {
    expect(problemsOf(valid({ MONGODB_DB_NAME: bad })).join('\n')).toMatch(/MONGODB_DB_NAME:/);
  });

  it('reports every problem at once, not just the first', () => {
    const problems = problemsOf({ PORT: 'abc', NODE_ENV: 'staging', TRUST_PROXY: '99' });
    expect(problems.length).toBeGreaterThanOrEqual(4); // URI + PORT + NODE_ENV + TRUST_PROXY
  });
});

describe('parseEnv: CORS_ORIGINS', () => {
  it('parses, trims and removes duplicates', () => {
    const config = parseEnv(valid({ CORS_ORIGINS: ' http://localhost:5173 , https://pos.example.com,http://localhost:5173' }));
    expect(config.corsOrigins).toEqual(['http://localhost:5173', 'https://pos.example.com']);
  });

  it.each(['*', 'https://pos.example.com/', 'https://pos.example.com/app', 'pos.example.com', 'ftp://pos.example.com', 'https://', 'null'])(
    'rejects %s',
    (bad) => {
      expect(problemsOf(valid({ CORS_ORIGINS: bad })).join('\n')).toMatch(/CORS_ORIGINS:/);
    }
  );

  it('rejects the list if any single item is bad', () => {
    expect(problemsOf(valid({ CORS_ORIGINS: 'https://good.example.com,*' })).join('\n')).toMatch(/CORS_ORIGINS:/);
  });

  it('must be set in production', () => {
    expect(problemsOf(valid({ NODE_ENV: 'production' })).join('\n')).toMatch(/CORS_ORIGINS: is required in production/);
  });

  it('must be https in production', () => {
    expect(problemsOf(valid({ NODE_ENV: 'production', CORS_ORIGINS: 'http://pos.example.com' })).join('\n')).toMatch(/https/);
    expect(parseEnv(valid({ NODE_ENV: 'production', CORS_ORIGINS: 'https://pos.example.com' })).corsOrigins).toEqual([
      'https://pos.example.com',
    ]);
  });
});

describe('parseEnv: secrets never leak into error messages', () => {
  it('does not echo the connection string or password, even when several things are wrong', () => {
    const badUri = `mongodb+srv://appuser:${SECRET}@cluster0.example.mongodb.net/<db_name>`;
    try {
      parseEnv({ MONGODB_URI: badUri, PORT: 'abc', CORS_ORIGINS: '*', NODE_ENV: 'staging' });
      throw new Error('expected failure');
    } catch (err) {
      expect(err).toBeInstanceOf(EnvError);
      const everything = `${err.message} ${JSON.stringify(err.problems)}`;
      expect(everything).not.toContain(SECRET);
      expect(everything).not.toContain('appuser');
      expect(everything).not.toContain('cluster0.example');
    }
  });
});
