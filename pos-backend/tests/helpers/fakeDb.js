// A pretend database for tests of the web layer: we decide whether it is "ready".
import { vi } from 'vitest';

export const createFakeDb = (result = { ready: true }) => ({
  checkReady: vi.fn(async () => result),
});
