// Guards that fail if someone bypasses the safety design. They read the source files.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const listJsFiles = (dir) =>
  fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const relative = path.join(dir, entry.name);
    if (entry.isDirectory()) return listJsFiles(relative);
    return entry.name.endsWith('.js') ? [relative] : [];
  });

// Comments are removed first: these guards look at what the code DOES, not at what it mentions.
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
const read = (file) => stripComments(fs.readFileSync(path.join(root, file), 'utf8'));
const normalize = (file) => file.split(path.sep).join('/');

const FEATURE_FILES = [...listJsFiles('src/modules'), ...listJsFiles('src/middleware'), 'src/app.js'].map(normalize);

describe('architecture guards', () => {
  it('finds the feature files it is meant to check', () => {
    expect(FEATURE_FILES.length).toBeGreaterThan(5);
    expect(FEATURE_FILES).toContain('src/modules/health/health.routes.js');
  });

  it('feature code never imports database models or the repository internals', () => {
    const offenders = FEATURE_FILES.filter((file) =>
      /from\s+['"][^'"]*db\/(models|tenantRepository|platformRepository)/.test(read(file))
    );
    expect(offenders).toEqual([]);
  });

  it('only the authorization helper creates Express routers', () => {
    const offenders = FEATURE_FILES.filter(
      (file) => file !== 'src/modules/auth/authorization.js' && /\bRouter\s*\(|express\.Router/.test(read(file))
    );
    expect(offenders).toEqual([]);
  });

  it('the tenant repository offers no way to delete records or to leave its restaurant', () => {
    const source = read('src/db/tenantRepository.js');
    const returned = source.slice(source.lastIndexOf('return Object.freeze({'));
    for (const forbidden of ['delete', 'remove', 'drop', 'save', 'model', 'Model,']) {
      expect(returned.toLowerCase(), `repository must not expose "${forbidden}"`).not.toContain(forbidden.toLowerCase());
    }
  });

  it('no source file under src/ uses console (logs go through the redacting logger)', () => {
    const offenders = listJsFiles('src')
      .map(normalize)
      .filter((file) => file !== 'src/server.js')
      .filter((file) => /\bconsole\./.test(read(file)));
    expect(offenders).toEqual([]);
  });
});

describe('the guards themselves work', () => {
  it('stripComments removes comments but keeps code', () => {
    expect(stripComments('a(); // console.log(1)\n/* console.log(2) */ b();')).not.toMatch(/console/);
    expect(stripComments('const x = 1;')).toBe('const x = 1;');
  });

  it('the console guard would catch a real call', () => {
    expect(/\bconsole\./.test(stripComments('console.log(config);'))).toBe(true);
  });
});
