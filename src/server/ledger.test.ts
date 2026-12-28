import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acct, openLedger } from './ledger.ts';

const alice = acct.player('alice');
const bob = acct.player('bob');

function funded() {
  const ledger = openLedger(':memory:');
  ledger.post('signup:alice', 'signup', [
    { account: acct.grants, amount: -1000 },
    { account: alice, amount: 1000 },
  ]);
  return ledger;
}

test('account names are namespaced', () => {
  assert.equal(acct.player('p1'), 'player:p1');
  assert.equal(acct.escrow('r1'), 'escrow:r1');
  assert.equal(acct.grants, 'system:grants');
});

test('an unknown account has a zero balance', () => {
  assert.equal(openLedger(':memory:').balance(alice), 0);
});

test('a posting moves chips between accounts', () => {
  const ledger = funded();
  assert.equal(ledger.balance(alice), 1000);
  assert.equal(ledger.balance(acct.grants), -1000);
  assert.equal(ledger.post('fee:r1:1:alice', 'fee', [
    { account: alice, amount: -100 },
    { account: acct.escrow('r1'), amount: 100 },
  ]), 'ok');
  assert.equal(ledger.balance(alice), 900);
  assert.equal(ledger.balance(acct.escrow('r1')), 100);
});

test('a posting whose entries do not sum to zero is refused', () => {
  const ledger = funded();
  assert.throws(() => ledger.post('bad', 'fee', [{ account: alice, amount: -100 }]));
  assert.throws(() => ledger.post('bad2', 'fee', [
    { account: alice, amount: -100 },
    { account: bob, amount: 99 },
  ]));
  assert.equal(ledger.balance(alice), 1000);
  assert.equal(ledger.hasPosting('bad'), false);
});

test('amounts must be whole chips', () => {
  const ledger = funded();
  assert.throws(() => ledger.post('half', 'fee', [
    { account: alice, amount: -0.5 },
    { account: bob, amount: 0.5 },
  ]));
});

test('posting the same key twice is a no-op', () => {
  const ledger = funded();
  const entries = [
    { account: alice, amount: -100 },
    { account: bob, amount: 100 },
  ];
  assert.equal(ledger.post('gift:1', 'test', entries), 'ok');
  assert.equal(ledger.post('gift:1', 'test', entries), 'duplicate');
  assert.equal(ledger.balance(alice), 900);
  assert.equal(ledger.balance(bob), 100);
});

test('a player can never go below zero, and nothing is written when they would', () => {
  const ledger = funded();
  const result = ledger.post('fee:r1:1:alice', 'fee', [
    { account: alice, amount: -1001 },
    { account: acct.escrow('r1'), amount: 1001 },
  ]);
  assert.equal(result, 'insufficient');
  assert.equal(ledger.balance(alice), 1000);
  assert.equal(ledger.balance(acct.escrow('r1')), 0);
  assert.equal(ledger.hasPosting('fee:r1:1:alice'), false);
});

test('a player may spend down to exactly zero', () => {
  const ledger = funded();
  assert.equal(ledger.post('all', 'test', [
    { account: alice, amount: -1000 },
    { account: bob, amount: 1000 },
  ]), 'ok');
  assert.equal(ledger.balance(alice), 0);
});

test('the grants account may run negative', () => {
  const ledger = funded();
  assert.equal(ledger.balance(acct.grants), -1000);
});

test('keysWithPrefix lists only matching postings', () => {
  const ledger = funded();
  ledger.post('fee:r1:1:alice', 'fee', [
    { account: alice, amount: -100 },
    { account: acct.escrow('r1'), amount: 100 },
  ]);
  assert.deepEqual(ledger.keysWithPrefix('fee:'), ['fee:r1:1:alice']);
  assert.deepEqual(ledger.keysWithPrefix('refund:'), []);
  assert.equal(ledger.hasPosting('fee:r1:1:alice'), true);
});

test('a prefix containing SQL wildcards is matched literally', () => {
  const ledger = funded();
  assert.deepEqual(ledger.keysWithPrefix('sign%'), []);
  assert.deepEqual(ledger.keysWithPrefix('s_gnup'), []);
});

test('all chips in the system always sum to zero', () => {
  const ledger = funded();
  ledger.post('fee:r1:1:alice', 'fee', [
    { account: alice, amount: -100 },
    { account: acct.escrow('r1'), amount: 100 },
  ]);
  ledger.post('payout:r1:1', 'payout', [
    { account: acct.escrow('r1'), amount: -100 },
    { account: bob, amount: 100 },
  ]);
  const total = [alice, bob, acct.escrow('r1'), acct.grants].reduce((sum, a) => sum + ledger.balance(a), 0);
  assert.equal(total, 0);
});
