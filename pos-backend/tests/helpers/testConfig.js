// A ready-made config object for tests (the same shape parseEnv returns).
export const makeConfig = (overrides = {}) => ({
  nodeEnv: 'test',
  isProduction: false,
  host: '127.0.0.1',
  port: 0, // 0 = let the computer pick any free port
  dbName: 'restaurant_pos_test',
  corsOrigins: ['http://localhost:5173'],
  logLevel: 'silent',
  trustProxy: 0,
  mongodbUri: 'mongodb://127.0.0.1:27017',
  ...overrides,
});

// A different database name each time, so tests never see each other's data.
export const uniqueDbName = () => `pos_test_${Math.random().toString(36).slice(2, 10)}`;
