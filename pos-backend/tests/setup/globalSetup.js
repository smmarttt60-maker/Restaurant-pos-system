// Runs ONCE before all tests. Starts two throw-away MongoDB servers that live only in
// memory/temp files on your own computer (127.0.0.1) and are deleted afterwards:
//   - a REPLICA SET   (like Atlas: transactions work)
//   - a STANDALONE    (like a plain local install: transactions do NOT work)
// The first ever run downloads the MongoDB test binary, which can take a few minutes.
import { MongoMemoryReplSet, MongoMemoryServer } from 'mongodb-memory-server';

export default async function setup(project) {
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const standalone = await MongoMemoryServer.create();

  project.provide('replSetUri', replSet.getUri());
  project.provide('standaloneUri', standalone.getUri());

  return async () => {
    await replSet.stop();
    await standalone.stop();
  };
}
