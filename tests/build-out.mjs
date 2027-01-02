import {after} from 'node:test';
import {mkdirSync, mkdtempSync, rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

export function testOut(prefix) {
  mkdirSync(root + 'dist', {recursive: true});
  const abs = mkdtempSync(root + 'dist/' + prefix);
  after(() => rmSync(abs, {recursive: true, force: true}));
  return abs.slice(root.length).replace(/\\/g, '/') + '/';
}
