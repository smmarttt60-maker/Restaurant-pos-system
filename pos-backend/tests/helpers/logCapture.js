// A logger that keeps everything it logs in memory so tests can look at it.
import { Writable } from 'node:stream';
import { createLogger } from '../../src/lib/logger.js';

export const createLogCapture = (level = 'debug') => {
  const chunks = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(chunk.toString());
      callback();
    },
  });
  const logger = createLogger({ level }, stream);
  return {
    logger,
    text: () => chunks.join(''),
    entries: () =>
      chunks
        .join('')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
  };
};
