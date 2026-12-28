import { test } from 'node:test';
import assert from 'node:assert/strict';
import { away, completing, readings } from './shape.ts';
import { kinds, label } from './notation.ts';
import { FEI, type Kind } from './tiles.ts';

const DOTS_AND_HONOURS = kinds('123456789d ESWN RGH');
const ALL = Array.from({ length: 34 }, (_, kind) => kind);
const count = (text: string | Kind[]) => {
  const counts = new Array<number>(34).fill(0);
  let fei = 0;
  for (const kind of typeof text === 'string' ? kinds(text) : text) kind === FEI ? fei++ : counts[kind]!++;
  return { counts, fei };
};
const read = (text: string, sets = 4, inPlay = DOTS_AND_HONOURS) => {
  const { counts, fei } = count(text);
  return readings(counts, fei, sets, inPlay).map(
    ({ sets, pair }) => `${sets.map((s) => (s.type === 'chow' ? `${label(s.kind)}+` : label(s.kind)) + "'".repeat(s.fei)).sort().join(' ')} | ${label(pair.kind)}${"'".repeat(pair.fei)}`,
  );
};

test('a plain hand reads in one way', () => {
  assert.deepEqual(read('123d 456d 789d EEE SS'), ['1d+ 4d+ 7d+ E | S']);
});

test('three equal runs are also three threes', () => {
  assert.deepEqual(read('111222333d EEE SS').sort(), ['1d 2d 3d E | S', '1d+ 1d+ 1d+ E | S']);
});

test('a hand that is not complete has no reading', () => {
  assert.deepEqual(read('124d 456d 789d EEE SS'), []);
  assert.deepEqual(read('123d 456d 789d ESW RR'), [], 'winds make no run');
  assert.deepEqual(readings(count('789d 123b').counts, 0, 2, ALL), [], 'runs do not cross from one suit to the next');
});

test('fei stand in for what is missing, and every way of using them is found', () => {
  assert.deepEqual(read('12d * 456d 789d EEE SS'), ["1d+' 4d+ 7d+ E | S"]);
  // The fei may make three of the 5s or of the 9s. Or the three 9s are a set, and it goes below or above 7 and 8.
  const ways = read('123d 789d EEE 55d 99d *');
  assert.deepEqual(ways.sort(), ["1d+ 5d' 7d+ E | 9d", "1d+ 6d+' 9d E | 5d", "1d+ 7d+ 9d' E | 5d", "1d+ 7d+' 9d E | 5d"]);
});

test('a pair can be one tile and a fei, or two fei that stand for anything', () => {
  assert.ok(read('123d 456d 789d EEE S*').includes("1d+ 4d+ 7d+ E | S'"));
  assert.equal(read('123d 456d 789d EEE **').filter((way) => way.startsWith('1d+ 4d+ 7d+ E |')).length, 16);
});

test('three fei alone are not a set', () => {
  assert.ok(read('123d 456d 789d SS ***').every((way) => !way.includes("'''")));
});

test('the same three is not found twice: there are only four of each tile', () => {
  const ways = read('RRRR ** 123d 456d 99d');
  assert.ok(ways.length > 0);
  for (const way of ways) assert.ok((way.split(' | ')[0]!.match(/R/g) ?? []).length <= 1, way);
});

test('exposed sets leave fewer to find in the hand', () => {
  assert.deepEqual(read('123d SS', 1), ['1d+ | S']);
  assert.deepEqual(read('SS', 0), [' | S']);
});

test('away says how many tiles are still missing', () => {
  const missing = (text: string, sets = 4) => away(count(text).counts, count(text).fei, sets);
  assert.equal(missing('123d 456d 789d EEE SS'), 0);
  assert.equal(missing('123d 456d 789d EEE S'), 1);
  assert.equal(missing('123d 456d 79d EEE SS'), 1);
  assert.equal(missing('123d 456d 789d EE S W'), 2);
  // The 8 and an east are missing, and one of them the fei can be.
  assert.equal(missing('123d 456d 79d EE SS *'), 1);
  // Of use are the pair of 1s, 3 and 5, 7 and 9, and one tile each for two threes: 8 of 14.
  assert.equal(missing('11d 3579d ESWN RGH'), 6);
  assert.equal(missing('S', 0), 1);
});

test('all four of a wind or dragon and a fei: three of them, and the fourth makes the pair with the fei', () => {
  const missing = (text: string, sets = 4) => away(count(text).counts, count(text).fei, sets);
  assert.equal(missing('111d 234d 567d EEEE *'), 0);
  assert.equal(missing('RRRR ** 123d 456d 99d'), 0);
  assert.equal(missing('111d 234d 567d EEE *'), 1);
  assert.equal(missing('1111d * 345d 678d EEE'), 0, 'as with the tiles of a suit');
  assert.ok(read('111d 234d 567d EEEE *').includes("1d 2d+ 5d+ E | E'"));
  // Whatever reads is complete, with honours as many as there can be.
  for (const hand of ['EEEE * SSS WWW NNN', 'EEEE * SSSS * WWW N', 'RRRR * GGGG * HHHH']) assert.equal(missing(hand) === 0, read(hand).length > 0, hand);
});

test('the tiles that complete a waiting hand', () => {
  const waits = (text: string, sets = 4) => completing(count(text).counts, count(text).fei, sets, ALL).map(label);
  assert.deepEqual(waits('123d 456d 345b 78c 22c'), ['6c', '9c']);
  assert.deepEqual(waits('123d 456d 345b 79c 22c'), ['8c']);
  assert.deepEqual(waits('4567d 123b 555b RRR'), ['4d', '7d']);
  assert.deepEqual(waits('1112345678999d'), ['1d', '2d', '3d', '4d', '5d', '6d', '7d', '8d', '9d']);
  assert.deepEqual(waits('123d 456d 78c 22c'), [], 'one set too few');
});

test('away agrees with trying every one of the 239,200 complete hands of dots and honours', () => {
  // Every set there is, as counts of the sixteen kinds, and every way to take four of them with a pair.
  const sets = [...Array.from({ length: 7 }, (_, i) => [i, i + 1, i + 2]), ...Array.from({ length: 16 }, (_, i) => [i, i, i])];
  const hands: Uint8Array[] = [];
  const build = (from: number, left: number, sum: Uint8Array) => {
    if (left === 0) {
      for (let pair = 0; pair < 16; pair++) {
        const hand = sum.slice();
        hand[pair]! += 2;
        hands.push(hand);
      }
      return;
    }
    for (let i = from; i < sets.length; i++) {
      const next = sum.slice();
      for (const at of sets[i]!) next[at]!++;
      build(i, left - 1, next);
    }
  };
  build(0, 4, new Uint8Array(16));
  assert.equal(hands.length, 239_200);

  let seed = 5;
  const random = (n: number) => ((seed = (seed * 48271) % 2147483647) % n);
  for (let round = 0; round < 64; round++) {
    const pool = [...DOTS_AND_HONOURS.flatMap((kind) => [kind, kind, kind, kind]), FEI, FEI, FEI, FEI];
    // The last rounds begin with all four of a wind or dragon and a fei, which chance hardly ever deals.
    const first = round < 50 ? [] : [...new Array<Kind>(4).fill(27 + (round % 7)), FEI];
    for (const kind of first) pool.splice(pool.indexOf(kind), 1);
    const drawn = [...first, ...Array.from({ length: 13 - first.length }, () => pool.splice(random(pool.length), 1)[0]!)];
    const { counts, fei } = count(drawn);
    const mine = DOTS_AND_HONOURS.map((kind) => counts[kind]!);
    let least = 99;
    for (const hand of hands) {
      let missing = 0;
      for (let k = 0; k < 16 && missing < least; k++) if (hand[k]! > mine[k]!) missing += hand[k]! - mine[k]!;
      if (missing < least) least = missing;
    }
    assert.equal(away(counts, fei, 4), Math.max(0, least - fei), drawn.map(label).join(' '));
  }
});

test('in three suits: nothing is missing exactly when the hand reads, and one more tile never brings it more than one nearer', () => {
  let seed = 11;
  const random = (n: number) => ((seed = (seed * 48271) % 2147483647) % n);
  let complete = 0;
  for (let round = 0; round < 260; round++) {
    // Start from a complete hand and spoil a few of its tiles.
    const counts = new Array<number>(34).fill(0);
    /** Adds these, if there are that many of them in a set of tiles. */
    const add = (list: Kind[]) => {
      for (const kind of list) counts[kind]!++;
      if (list.every((kind) => counts[kind]! <= 4)) return true;
      for (const kind of list) counts[kind]!--;
      return false;
    };
    for (let sets = 0; sets < 4; ) {
      const kind = random(34);
      if (add(kind < 27 && kind % 9 < 7 && random(3) ? [kind, kind + 1, kind + 2] : [kind, kind, kind])) sets++;
    }
    for (let kind = random(34); !add([kind, kind]); kind = random(34));
    for (let spoil = random(5); spoil > 0; spoil--) {
      const held = counts.flatMap((n, kind) => (n > 0 ? [kind] : []));
      counts[held[random(held.length)]!]!--;
      for (let kind = random(34); !add([kind]); kind = random(34));
    }
    const missing = away(counts, 0, 4);
    assert.equal(missing === 0, readings(counts, 0, 4, ALL).length > 0);
    if (missing === 0) {
      complete++;
      continue;
    }
    const after = ALL.map((kind) => {
      counts[kind]!++;
      const then = away(counts, 0, 4);
      counts[kind]!--;
      return then;
    });
    assert.equal(Math.min(...after), missing - 1);
  }
  assert.ok(complete > 20 && complete < 240, `${complete}`);
});
