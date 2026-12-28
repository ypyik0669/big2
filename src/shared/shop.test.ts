import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CURRENCIES, ITEMS, itemOf, KINDS, readLook, PLAIN, priceText } from './shop.ts';

test('every kind has its plain look, which costs nothing', () => {
  for (const kind of KINDS) {
    const plain = itemOf(PLAIN[kind]);
    assert.equal(plain?.kind, kind);
    assert.ok(plain && 'free' in plain.how, kind);
  }
});

test('no two things share a name, and whatever is for sale has a price in every currency', () => {
  assert.equal(new Set(ITEMS.map(({ id }) => id)).size, ITEMS.length);
  for (const { id, how } of ITEMS) if ('price' in how) for (const currency of CURRENCIES) assert.ok(Number.isInteger(how.price[currency]) && how.price[currency] >= 100, `${id} in ${currency}`);
});

test('prices are written as people here write them', () => {
  assert.equal(priceText(490, 'MYR'), 'RM 4.90');
  assert.equal(priceText(1490, 'MYR'), 'RM 14.90');
  assert.equal(priceText(148, 'SGD'), 'S$1.48');
});

test('a look that is sent may be anything: what makes no sense is plain', () => {
  assert.deepEqual(readLook(undefined), PLAIN);
  assert.deepEqual(readLook({ back: 'rooster', cloth: 'rooster', slam: 7, party: 'lion' }), { ...PLAIN, back: 'rooster', party: 'lion' });
});
