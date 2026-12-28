import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCards } from './cards.ts';
import { beats, classify, compareCombos, DEFAULT_RULES, type Combo, type Rules } from './combos.ts';

const HK_FLUSH: Rules = { ...DEFAULT_RULES, flushCompare: 'rank' };

function combo(text: string, rules: Rules = DEFAULT_RULES): Combo {
  const result = classify(parseCards(text), rules);
  assert.ok(result, `expected "${text}" to be a valid combination`);
  return result;
}
const typeOf = (text: string) => classify(parseCards(text), DEFAULT_RULES)?.type ?? null;

/** Asserts each hand in the list is beaten by the next one. */
function assertAscending(hands: string[], rules: Rules = DEFAULT_RULES) {
  for (let i = 0; i + 1 < hands.length; i++) {
    const low = combo(hands[i]!, rules);
    const high = combo(hands[i + 1]!, rules);
    assert.ok(beats(high, low), `"${hands[i + 1]}" should beat "${hands[i]}"`);
    assert.ok(!beats(low, high), `"${hands[i]}" should not beat "${hands[i + 1]}"`);
  }
}

test('defaults are the SG/MY rules', () => {
  assert.deepEqual(DEFAULT_RULES, { flushCompare: 'suit', passRule: 'reenter' });
});

test('recognises singles, pairs and triples', () => {
  assert.equal(typeOf('3d'), 'single');
  assert.equal(typeOf('3d 3s'), 'pair');
  assert.equal(typeOf('7d 7c 7h'), 'triple');
});

test('rejects mismatched pairs and triples', () => {
  assert.equal(typeOf('3d 4s'), null);
  assert.equal(typeOf('7d 7c 8h'), null);
});

test('rejects four-card, six-card and empty plays', () => {
  assert.equal(typeOf('7d 7c 7h 7s'), null);
  assert.equal(typeOf('3d 4d 5d 6d'), null);
  assert.equal(typeOf('3d 4d 5d 6d 7d 8d'), null);
  assert.equal(typeOf(''), null);
});

test('rejects the same card played twice', () => {
  assert.equal(classify([0, 0], DEFAULT_RULES), null);
});

test('recognises every five-card hand', () => {
  assert.equal(typeOf('3d 4c 5h 6s 7d'), 'straight');
  assert.equal(typeOf('3h 5h 7h 9h Jh'), 'flush');
  assert.equal(typeOf('3d 3c 3h 4d 4c'), 'fullHouse');
  assert.equal(typeOf('5d 5c 5h 5s 3d'), 'fourOfAKind');
  assert.equal(typeOf('3d 4d 5d 6d 7d'), 'straightFlush');
  assert.equal(typeOf('3d 4c 5h 6s 8d'), null);
});

test('straights run A-2-3-4-5 up to 10-J-Q-K-A', () => {
  assert.deepEqual(combo('Ad 2c 3h 4s 5d').key[0], 0);
  assert.deepEqual(combo('2d 3c 4h 5s 6d').key[0], 1);
  assert.deepEqual(combo('3d 4c 5h 6s 7d').key[0], 2);
  assert.deepEqual(combo('10d Jc Qh Ks Ad').key[0], 9);
});

test('straights cannot wrap through the 2', () => {
  assert.equal(typeOf('Jd Qc Kh As 2d'), null);
  assert.equal(typeOf('Qd Kc Ah 2s 3d'), null);
  assert.equal(typeOf('Kd Ac 2h 3s 4d'), null);
});

test('straights rank by sequence: A-2-3-4-5 lowest, 10-J-Q-K-A highest', () => {
  assertAscending(['As 2s 3s 4s 5d', '2d 3c 4h 5s 6d', '3d 4c 5h 6s 7d', '10d Jc Qh Ks Ad']);
});

test('equal straights tie-break on the suit of the last card in the sequence', () => {
  assertAscending(['3d 4c 5h 6s 7d', '3c 4d 5d 6d 7s']);
  // The top card of A-2-3-4-5 is the 5, not the A or the 2.
  assertAscending(['As 2s 3s 4s 5d', 'Ad 2d 3d 4d 5c']);
  // The top card of 2-3-4-5-6 is the 6.
  assertAscending(['2s 3s 4s 5s 6d', '2d 3d 4d 5d 6c']);
});

test('flushes compare suit first under the SG/MY default', () => {
  assertAscending(['2h Ah Kh Qh 10h', '3s 4s 6s 7s 8s']);
});

test('flushes compare highest card first under the HK switch', () => {
  assertAscending(['3s 4s 6s 7s 8s', '2h Ah Kh Qh 10h'], HK_FLUSH);
  // Same ranks: suit decides.
  assertAscending(['3h 5h 7h 9h Jh', '3s 5s 7s 9s Js'], HK_FLUSH);
});

test('same-suit flushes compare card by card from the top', () => {
  assertAscending(['4h 6h 8h 10h Ah', '3h 5h 7h 9h 2h']);
  assertAscending(['3h 5h 7h 9h Kh', '4h 5h 7h 9h Kh']);
});

test('five-card hands rank straight < flush < full house < four of a kind < straight flush', () => {
  assertAscending(['10d Jc Qh Ks Ad', '3h 5h 7h 9h Jh', '3d 3c 3h 4d 4c', '5d 5c 5h 5s 3d', '3d 4d 5d 6d 7d']);
});

test('full houses compare the triple, four of a kind the quad', () => {
  assertAscending(['3d 3c 3h 2d 2c', '4d 4c 4h 5s 5c']);
  assertAscending(['4d 4c 4h 4s 3d', '5d 5c 5h 5s 3c']);
});

test('straight flushes compare like straights', () => {
  assertAscending(['Ad 2d 3d 4d 5d', '3d 4d 5d 6d 7d', '3s 4s 5s 6s 7s', '10d Jd Qd Kd Ad']);
});

test('pairs compare rank, then the higher suit', () => {
  assertAscending(['3d 3c', '3h 3s', 'As Ah', '2d 2c']);
  assertAscending(['9d 9s', '10d 10c']);
});

test('triples compare rank', () => {
  assertAscending(['3d 3c 3h', 'Kd Kc Kh', '2d 2c 2h']);
});

test('singles compare rank then suit', () => {
  assertAscending(['3d', '3s', '4d', 'Ks', 'Ad', '2d', '2s']);
});

test('a play never beats a play of a different size or itself', () => {
  assert.equal(beats(combo('2s'), combo('3d 3c')), false);
  assert.equal(beats(combo('3d 4d 5d 6d 7d'), combo('2d 2c 2h')), false);
  assert.equal(beats(combo('9d 9c'), combo('9d 9c')), false);
  assert.equal(compareCombos(combo('9d 9c'), combo('9d 9c')), 0);
});

test('classified cards are sorted ascending', () => {
  assert.deepEqual(combo('7d 3c 5h 6s 4d').cards, parseCards('3c 4d 5h 6s 7d'));
});
