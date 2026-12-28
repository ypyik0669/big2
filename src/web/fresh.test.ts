import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNewer } from './fresh.ts';

const page = (script: string) => `<!doctype html><html><head><script type="module" crossorigin src="${script}"></script></head></html>`;

test('a page that starts another script is newer', () => {
  assert.equal(isNewer(page('/assets/index-New.js'), '/assets/index-Old.js'), true);
});

test('a page that starts the script running here is not', () => {
  assert.equal(isNewer(page('/assets/index-Old.js'), '/assets/index-Old.js'), false);
});

test('a page that is not the game at all is not', () => {
  for (const other of ['', '<h1>Bad gateway</h1>', '<form action="/login"><script src="/wifi.js"></script></form>']) {
    assert.equal(isNewer(other, '/assets/index-Old.js'), false);
  }
});
