import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mayPutUpAfresh } from './afresh.ts';

test('a table whose picture is gone is put up afresh once, and not again within the minute', () => {
  assert.equal(mayPutUpAfresh(1_000_000), true);
  assert.equal(mayPutUpAfresh(1_004_000), false, 'the new picture went as well: the phone has none to give');
  assert.equal(mayPutUpAfresh(1_059_999), false);
  assert.equal(mayPutUpAfresh(1_060_000), true, 'a minute later it is worth another try');
  assert.equal(mayPutUpAfresh(1_061_000), false);
});
