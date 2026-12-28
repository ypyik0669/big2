import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ITEMS, PLAIN } from '../shared/shop.ts';
import { openWardrobe, RETURN_MS } from './wardrobe.ts';

const ANN = 'ann';
const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 24);
/** Orders this and pays for it. */
function buy(wardrobe: ReturnType<typeof openWardrobe>, item: string, now = T0) {
  const order = wardrobe.order(ANN, item, 'MYR', now);
  assert.ok(typeof order === 'object');
  assert.equal(wardrobe.paid(order.id, { payment: `pay-${order.id}`, method: 'fpx' }, now), 'given');
  return order;
}

test('somebody new has everything that is free, and wears the plain look', () => {
  const { owned, worn, played, won } = openWardrobe(':memory:').of(ANN);
  assert.deepEqual(new Set(owned), new Set(ITEMS.filter(({ how }) => 'free' in how).map(({ id }) => id)));
  assert.deepEqual([worn, played, won], [PLAIN, 0, 0]);
});

test('nobody wears what they do not have, or what there is not', () => {
  const wardrobe = openWardrobe(':memory:');
  assert.equal(wardrobe.wear(ANN, 'mat'), 'ok');
  assert.equal(wardrobe.of(ANN).worn.back, 'mat');
  assert.equal(wardrobe.wear(ANN, 'rooster'), 'not_owned');
  assert.equal(wardrobe.wear(ANN, 'emperor'), 'unknown_item');
  assert.deepEqual(wardrobe.look(ANN), { ...PLAIN, back: 'mat' });
  assert.deepEqual(wardrobe.look('ben'), PLAIN, 'and it is hers alone');
});

test('some things come by playing, and some by winning, at just the right time and once', () => {
  const wardrobe = openWardrobe(':memory:');
  const got = Array.from({ length: 21 }, (_, i) => wardrobe.finished(ANN, i % 4 === 0));
  assert.deepEqual(got.map((items, i) => (items.length ? `${i + 1}: ${items}` : '')).filter(Boolean), ['8: goat', '17: cups', '20: news']);
  assert.equal(wardrobe.wear(ANN, 'goat'), 'ok');
  assert.deepEqual([wardrobe.of(ANN).played, wardrobe.of(ANN).won], [21, 6]);
});

test('an order gives nothing until it is paid, and then once', () => {
  const wardrobe = openWardrobe(':memory:');
  const order = wardrobe.order(ANN, 'durian', 'SGD', T0);
  assert.ok(typeof order === 'object');
  assert.deepEqual([order.item, order.amount, order.currency, order.status], ['durian', 398, 'SGD', 'open']);
  assert.equal(wardrobe.of(ANN).owned.includes('durian'), false);
  assert.equal(wardrobe.paid(order.id, { payment: 'p1', method: 'card' }, T0), 'given');
  assert.equal(wardrobe.of(ANN).owned.includes('durian'), true);
  assert.equal(wardrobe.paid(order.id, { payment: 'p1', method: 'card' }, T0), 'already');
  assert.equal(wardrobe.paid('nothing', { payment: 'p1', method: 'card' }, T0), 'unknown');
  assert.equal(wardrobe.order(ANN, 'durian', 'MYR', T0), 'owned', 'nobody pays twice for the same');
});

test('two quick taps make one order; another currency, or a day later, another', () => {
  const wardrobe = openWardrobe(':memory:');
  const id = (currency: 'MYR' | 'SGD', now: number) => (wardrobe.order(ANN, 'marble', currency, now) as { id: string }).id;
  const first = id('MYR', T0);
  wardrobe.opened(first, { request: 'req-1', url: 'https://pay.example/1' });
  assert.equal(id('MYR', T0 + 500), first);
  assert.notEqual(id('SGD', T0 + 600), first);
  assert.notEqual(id('MYR', T0 + 24 * HOUR), first);
});

test('what is free, earned or unknown cannot be ordered', () => {
  const wardrobe = openWardrobe(':memory:');
  assert.equal(wardrobe.order(ANN, 'felt', 'MYR', T0), 'owned');
  assert.equal(wardrobe.order(ANN, 'goat', 'MYR', T0), 'not_for_sale');
  assert.equal(wardrobe.order(ANN, 'emperor', 'MYR', T0), 'unknown_item');
});

test('something can be given back for a day, as long as it has not been to a table', () => {
  const wardrobe = openWardrobe(':memory:');
  buy(wardrobe, 'batik');
  wardrobe.wear(ANN, 'batik');
  assert.deepEqual(wardrobe.of(ANN, T0 + HOUR).returnable, ['batik']);
  const back = wardrobe.giveBack(ANN, 'batik', T0 + HOUR);
  assert.ok(typeof back === 'object' && back.payment !== null);
  assert.equal(wardrobe.of(ANN).owned.includes('batik'), false);
  assert.equal(wardrobe.of(ANN).worn.back, PLAIN.back, 'and it is taken off');
  assert.equal(wardrobe.paid(back.id, { payment: 'p', method: 'fpx' }, T0 + 2 * HOUR), 'already', 'a late notice does not bring it back');

  buy(wardrobe, 'rooster', T0);
  assert.equal(wardrobe.giveBack(ANN, 'rooster', T0 + RETURN_MS + 1), 'not_returnable');
  buy(wardrobe, 'kuih', T0);
  wardrobe.wear(ANN, 'kuih');
  wardrobe.toTheTable(ANN);
  assert.equal(wardrobe.giveBack(ANN, 'kuih', T0 + HOUR), 'not_returnable');
  assert.equal(wardrobe.giveBack(ANN, 'mat', T0), 'not_returnable');
});

test('money that has to go back by hand is not forgotten', () => {
  const wardrobe = openWardrobe(':memory:');
  const order = buy(wardrobe, 'gems');
  wardrobe.giveBack(ANN, 'gems', T0);
  assert.deepEqual(wardrobe.owing().map(({ id }) => id), [order.id]);
  wardrobe.refunded(order.id, 'refund-1');
  assert.deepEqual(wardrobe.owing(), []);
});

test('whoever pays for the same thing twice, once in each currency, gets the second payment back', () => {
  const wardrobe = openWardrobe(':memory:');
  const [ringgit, dollars] = (['MYR', 'SGD'] as const).map((currency) => wardrobe.order(ANN, 'lion', currency, T0) as { id: string });
  assert.equal(wardrobe.paid(ringgit!.id, { payment: 'p1', method: 'fpx' }, T0), 'given');
  assert.equal(wardrobe.paid(dollars!.id, { payment: 'p2', method: 'card' }, T0), 'twice');
  assert.deepEqual(wardrobe.owing().map(({ payment }) => payment), ['p2']);
  assert.equal(wardrobe.of(ANN).owned.includes('lion'), true);
});

test('a thing that was given back once and bought again stays', () => {
  const wardrobe = openWardrobe(':memory:');
  buy(wardrobe, 'batik');
  assert.ok(typeof wardrobe.giveBack(ANN, 'batik', T0 + HOUR) === 'object');
  buy(wardrobe, 'batik', T0 + 2 * HOUR);
  assert.deepEqual(wardrobe.of(ANN, T0 + 3 * HOUR).returnable, []);
  assert.equal(wardrobe.giveBack(ANN, 'batik', T0 + 3 * HOUR), 'not_returnable');
  assert.ok(wardrobe.of(ANN).owned.includes('batik'));
  // Something else of hers can still go back, once.
  buy(wardrobe, 'gems', T0 + 2 * HOUR);
  assert.deepEqual(wardrobe.of(ANN, T0 + 3 * HOUR).returnable, ['gems']);
});

test('a second payment that went back by itself does not count as giving the thing back', () => {
  const wardrobe = openWardrobe(':memory:');
  const [ringgit, dollars] = (['MYR', 'SGD'] as const).map((currency) => wardrobe.order(ANN, 'lion', currency, T0) as { id: string });
  wardrobe.paid(ringgit!.id, { payment: 'p1', method: 'fpx' }, T0);
  assert.equal(wardrobe.paid(dollars!.id, { payment: 'p2', method: 'card' }, T0), 'twice');
  assert.deepEqual(wardrobe.of(ANN, T0 + HOUR).returnable, ['lion']);
});

test('orders that were opened and never heard of again can be listed, for a day', () => {
  const wardrobe = openWardrobe(':memory:');
  const order = wardrobe.order(ANN, 'durian', 'MYR', T0) as { id: string };
  assert.deepEqual(wardrobe.waiting(ANN, T0 - 1), [], 'there is no page to ask about yet');
  wardrobe.opened(order.id, { request: 'req-1', url: 'https://pay.example/1' });
  assert.deepEqual(wardrobe.waiting(ANN, T0 - 1).map(({ id, request }) => [id, request]), [[order.id, 'req-1']]);
  assert.deepEqual(wardrobe.waiting(ANN, T0), [], 'too old');
  assert.deepEqual(wardrobe.waiting('ben', T0 - 1), []);
  wardrobe.paid(order.id, { payment: 'p', method: 'fpx' }, T0);
  assert.deepEqual(wardrobe.waiting(ANN, T0 - 1), []);
});

test('data from before things could go back only once goes on working', () => {
  const dir = mkdtempSync(join(tmpdir(), 'big2-test-'));
  const dbPath = join(dir, 'big2.db');
  try {
    const old = new DatabaseSync(dbPath);
    old.exec(`
      CREATE TABLE orders (id TEXT PRIMARY KEY, player_id TEXT NOT NULL, item TEXT NOT NULL, amount INTEGER NOT NULL, currency TEXT NOT NULL, status TEXT NOT NULL,
        request TEXT, url TEXT, payment TEXT, method TEXT, created_at INTEGER NOT NULL, paid_at INTEGER, used_at INTEGER, back_at INTEGER, refund TEXT);
      INSERT INTO orders (id, player_id, item, amount, currency, status, payment, method, created_at, paid_at) VALUES ('o1', 'ann', 'batik', 490, 'MYR', 'paid', 'p', 'fpx', ${T0}, ${T0});
    `);
    old.close();
    for (let run = 0; run < 2; run++) {
      const wardrobe = openWardrobe(dbPath);
      assert.deepEqual(wardrobe.of(ANN, T0 + HOUR).returnable, ['batik']);
      wardrobe.close();
    }
    const wardrobe = openWardrobe(dbPath);
    assert.ok(typeof wardrobe.giveBack(ANN, 'batik', T0 + HOUR) === 'object');
    buy(wardrobe, 'batik', T0 + HOUR);
    assert.deepEqual(wardrobe.of(ANN, T0 + 2 * HOUR).returnable, []);
    wardrobe.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
