import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, DEFAULT_RULES, shuffledDeck } from '../engine/index.ts';
import { commitOf, keystream } from '../server/deal.ts';
import { verifyDeal, verifySeed } from './verify.ts';

function dealt(seed: Buffer) {
  return createGame(shuffledDeck(keystream(seed)), DEFAULT_RULES).hands;
}

test('a deal made by the server checks out for every seat', async () => {
  for (const fill of [1, 77, 200, 255]) {
    const seed = Buffer.alloc(32, fill);
    const hands = dealt(seed);
    for (let seat = 0; seat < 4; seat++) {
      assert.equal(await verifyDeal(seed.toString('hex'), commitOf(seed), seat, hands[seat]!), true);
    }
  }
});

test('a seed that does not match the published commitment fails', async () => {
  const seed = Buffer.alloc(32, 5);
  const other = Buffer.alloc(32, 6);
  assert.equal(await verifyDeal(seed.toString('hex'), commitOf(other), 0, dealt(seed)[0]!), false);
});

test('a hand that the seed would not have dealt fails', async () => {
  const seed = Buffer.alloc(32, 5);
  const hands = dealt(seed);
  assert.equal(await verifyDeal(seed.toString('hex'), commitOf(seed), 0, hands[1]!), false);
});

test('a malformed seed fails instead of throwing', async () => {
  assert.equal(await verifyDeal('not-hex', 'abc', 0, []), false);
});

test('the seed of a session matches what was published before it, or it does not', async () => {
  const seed = Buffer.alloc(32, 9);
  assert.equal(await verifySeed(seed.toString('hex'), commitOf(seed)), true);
  assert.equal(await verifySeed(seed.toString('hex'), commitOf(Buffer.alloc(32, 8))), false);
  assert.equal(await verifySeed('', commitOf(Buffer.alloc(0))), false);
  assert.equal(await verifySeed('not-hex', 'abc'), false);
});
