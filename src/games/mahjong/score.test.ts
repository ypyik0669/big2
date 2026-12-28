import { test } from 'node:test';
import assert from 'node:assert/strict';
import { payments, score, type Meld, type Winning } from './score.ts';
import { kinds, tiles } from './notation.ts';
import { FEI, kindOf, type RuleSet, type Tile } from './tiles.ts';

type Change = Partial<Omit<Winning, 'rules' | 'hand' | 'melds' | 'bonus' | 'tile'>> & { melds?: string; hidden?: string; bonus?: string; tile?: string };

/** A finished hand. `tile` completed it: the last one written, if it is not named. `hidden`: kongs declared from the hand. */
function finished(rules: RuleSet, text: string, { melds = '', hidden = '', bonus = '', tile, ...rest }: Change = {}): Winning {
  const taken = new Set<Tile>();
  const hand = tiles(text, taken);
  const set = (concealed: boolean) => (word: string): Meld => {
    const pieces = tiles(word, taken);
    const real = pieces.map(kindOf).filter((kind) => kind !== FEI).sort((a, b) => a - b);
    const type = new Set(real).size > 1 ? 'chow' : pieces.length === 4 ? 'kong' : 'pong';
    return { type, kind: real[0]!, tiles: pieces, concealed, from: concealed ? null : 0 };
  };
  const words = (list: string) => list.split(' ').filter(Boolean);
  const wanted = tile ? kinds(tile)[0]! : kindOf(hand.at(-1)!);
  return {
    rules,
    hand,
    melds: [...words(melds).map(set(false)), ...words(hidden).map(set(true))],
    bonus: tiles(bonus, taken),
    seatWind: 1,
    roundWind: 1,
    by: 'discard',
    after: null,
    last: false,
    first: null,
    ...rest,
    tile: hand.find((piece) => kindOf(piece) === wanted)!,
  };
}
const my3 = (text: string, change: Change = {}) => score(finished('my3', text, change));
const sg4 = (text: string, change: Change = {}) => score(finished('sg4', text, change));
/** What each thing brought, added up by name. */
const parts = (result: ReturnType<typeof score>) => {
  const sum: Record<string, number> = {};
  for (const { key, value } of result?.parts ?? []) sum[key] = (sum[key] ?? 0) + value;
  return sum;
};

// The numbered cases are those of the rules notes: docs/research_notes/贺岁游戏与皮肤商店/mahjong_rules_my_sg.md, section 12.

test('three players, cases 1 and 2: the same tiles are 4 fan for west and, with a face, 6 for south', () => {
  const tilesHeld = 'EEE SSS RRR 345d 88d';
  assert.equal(my3(tilesHeld, { seatWind: 3, bonus: 'se1 se2 se3' })!.value, 4);
  const south = my3(tilesHeld, { seatWind: 2, bonus: 'se1 se2 se3 face' });
  assert.equal(south!.value, 6);
  assert.deepEqual(parts(south), { mixed: 1, pong: 3, season: 1, face: 1 });
});

test('three players, cases 3 and 4: dots and all threes are 5, and with no flower at all the most there is', () => {
  const hand = '333d 555d 777d 99d';
  assert.deepEqual(parts(my3(hand, { melds: '111d', bonus: 'se2' })), { dots: 3, allPongs: 2 });
  const plain = my3(hand, { melds: '111d' });
  assert.deepEqual([plain!.value, plain!.limit, parts(plain)], [10, true, { noBonus: 10 }]);
});

test('three players, case 5: little three dragons with a fei', () => {
  const hand = my3('RRR GG* HH 123d 678d', { seatWind: 2, bonus: 'cat', by: 'draw' });
  assert.equal(hand!.value, 5);
  assert.deepEqual(parts(hand), { mixed: 1, pong: 2, littleDragons: 1, animal: 1 });
});

test('three players, case 6: dots and all runs', () => {
  const hand = my3('123d 234d 567d 789d 55d', { seatWind: 3, bonus: 'se3 face' });
  assert.deepEqual([hand!.value, parts(hand)], [6, { dots: 3, allChows: 1, season: 1, face: 1 }]);
});

test('three players, case 7: east is worth two to the dealer, north one to anybody, and so is a fei laid down', () => {
  const hand = my3('EEE NNN 234d 567d 99d', { bonus: 'cat *' });
  assert.deepEqual([hand!.value, parts(hand)], [6, { mixed: 1, pong: 3, animal: 1, fei: 1 }]);
  assert.equal(parts(my3('EEE NNN 234d 567d 99d', { seatWind: 2, bonus: 'cat' })).pong, 2);
});

test('three players: flowers count for the seat with their number, a 4 for anybody, and all four of a sort one more', () => {
  const hand = '123d 456d EEE SS 99d 9d';
  const of = (bonus: string, seatWind = 2) => parts(my3(hand, { seatWind, bonus }));
  assert.deepEqual([of('fl1').flower, of('fl2').flower, of('fl4').flower, of('se4', 1).season], [undefined, 1, 1, 1]);
  const all = of('cat rat rooster centipede');
  assert.deepEqual([all.animal, all['all.animal']], [4, 1]);
});

test('three players: the reading that is worth most counts', () => {
  assert.deepEqual(parts(my3('111222333d 555d 99d', { bonus: 'se2' })), { dots: 3, allPongs: 2 });
  // The two fei are the white pair.
  assert.equal(parts(my3('RRR GGG 123d 456d **', { bonus: 'se2' })).littleDragons, 1);
});

test('three players: hands that are worth the most whatever else is in them', () => {
  const name = (text: string, change: Change = {}) => {
    const result = my3(text, { bonus: 'se2', ...change });
    return result!.limit ? result!.parts[0]!.key : `${result!.value}`;
  };
  assert.equal(name('RRR GGG HHH 123d 99d'), 'bigDragons');
  assert.equal(name('EEE SSS WWW NNN 99d'), 'bigWinds');
  assert.equal(name('EEE SSS WWW NN 123d'), 'littleWinds');
  assert.equal(name('EEE SSS RRR GGG HH'), 'allHonours');
  assert.equal(name('111d 333d EEE RRR 99d', { by: 'draw' }), 'hiddenPongs');
  assert.notEqual(name('111d 333d EEE RR* 99d', { by: 'draw' }), 'hiddenPongs', 'with real tiles only');
  assert.notEqual(name('111d 333d EEE RRR 99d', { by: 'discard' }), 'hiddenPongs');
  assert.equal(name('99d', { melds: '1111d 3333d EEEE', hidden: 'RRRR' }), 'fourKongs');
  assert.equal(name('1112345678999d 5d'), 'nineGates');
  assert.equal(name('123d 456d EEE SSS 99d', { by: 'draw', after: 'kongs' }), 'twoKongs');
  assert.equal(name('123d 45d * EE * S ** 99d'), 'fourFei');
  assert.equal(name('123d 456d EEE SSS 99d', { by: 'draw', first: 'heaven' }), 'heaven');
  assert.equal(name('123d 456d EEE SSS 99d', { by: 'draw', last: true }), 'lastTile');
  assert.equal(name('123d 456d EEE SSS 99d', { last: true }), 'lastDiscard');
});

test('three players: a tile taken after a flower or a kong, and a robbed kong, bring one each', () => {
  const hand = '123d 456d EEE SSS 99d';
  assert.equal(parts(my3(hand, { bonus: 'se2', by: 'draw', after: 'flower' })).afterFlower, 1);
  assert.equal(parts(my3(hand, { bonus: 'se2', by: 'draw', after: 'kong' })).afterKong, 1);
  assert.equal(parts(my3(hand, { bonus: 'se2', by: 'rob' })).rob, 1);
});

test('a hand that is not complete is worth nothing at all', () => {
  assert.equal(my3('123d 456d EEE SSS 9d 8d', { bonus: 'cat' }), null);
  assert.equal(sg4('123d 456d EEE SSS 9d 8d'), null);
});

test('four players, cases 1 and 2: one red dragon, and with a half flush', () => {
  assert.deepEqual(parts(sg4('234b 123d 789c RRR EE', { seatWind: 2 })), { pong: 1 });
  const half = sg4('123b 789b RRR EE', { seatWind: 2, melds: '555b' });
  assert.deepEqual([half!.value, parts(half)], [3, { halfFlush: 2, pong: 1 }]);
});

test('four players, cases 3 to 5: ping hu is worth 4, with a flower 1, and nothing when only one tile would do', () => {
  const south = { seatWind: 2 };
  assert.equal(sg4('123d 456d 345b 22c 78c 9c', south)!.value, 4);
  assert.equal(sg4('123d 456d 345b 22c 78c 9c', { ...south, bonus: 'fl1' })!.value, 1);
  assert.equal(sg4('123d 456d 345b 22c 79c 8c', south)!.value, 0);
  assert.deepEqual(parts(sg4('123d 456d 345b 22c 79c 8c', { ...south, by: 'draw' })), { pinghu: 4, hiddenDraw: 1 });
});

test('four players: on somebody else\'s tile ping hu needs a run that is open at both ends, as a hand of runs has them', () => {
  const south = { seatWind: 2 };
  // Each of these waits for two kinds of tile, but one of the two only makes a hand with three alike in it.
  const closed: [string, string][] = [
    ['123d 345c 789c 111b 3b 2b', 'the middle of 1 and 3'],
    ['123d 345c 789c 1112b 3b', '1 and 2 wait for the 3 only'],
    ['123d 345c 789c 5557b 6b', 'the middle of 5 and 7'],
    ['123d 345c 789c 9997b 8b', 'the middle of 7 and 9'],
    ['123d 456d 345b 22c 12c 3c', '1 and 2 beside a pair of 2s'],
    ['123d 456d 345b 88c 89c 7c', '8 and 9 wait for the 7 only'],
  ];
  for (const [hand, why] of closed) {
    assert.equal(sg4(hand, south)!.value, 0, why);
    assert.equal(sg4(hand, { ...south, by: 'rob' })!.parts.some(({ key }) => key === 'pinghu'), false, why);
    // With a tile of one's own any wait will do.
    assert.equal(parts(sg4(hand, { ...south, by: 'draw' })).pinghu, 4, why);
  }
  // Open at both ends, also beside three alike.
  for (const hand of ['123d 345c 789c 4445b 3b', '123d 345c 789c 4445b 6b', '123d 456d 345b 22c 78c 6c', '123d 456d 345b 11c 23c 1c', '123d 456d 345b 11c 23c 4c']) assert.equal(sg4(hand, south)!.value, 4, hand);
});

test('four players: the tile that makes the pair is ping hu only where another tile would have completed a hand of runs as well', () => {
  const south = { seatWind: 2 };
  // 4 5 6 7 waits for 4 and for 7.
  for (const hand of ['123d 456d 345b 4567c 4c', '123d 456d 345b 4567c 7c', '123d 456d 345b 1234c 1c', '123d 456d 345b 6789c 9c']) assert.equal(sg4(hand, south)!.value, 4, hand);
  assert.equal(sg4('123d 456d 345b 678b 5c 5c', south)!.value, 0, 'a single tile waits for its like only');
  assert.equal(sg4('123d 456d 345b 5679c 9c', south)!.value, 0, 'and so does one beside a run that it does not touch');
  assert.equal(sg4('123d 456d 345b 5667c 6c', south)!.value, 0, 'nor does the tile in the middle of 5 6 6 7');
  // 3 4 4 4 is completed by 3 as well as by 2 and 5, but with the 3 it has three alike.
  assert.equal(sg4('123d 456d 345b 3444c 3c', south)!.value, 0);
  assert.equal(sg4('123d 456d 345b 3444c 2c', south)!.value, 4);
});

test('four players: a pair that is worth something is no ping hu, another wind is, and neither is the last single tile', () => {
  assert.equal(sg4('123d 456d 345b RR 78c 9c')!.value, 0);
  assert.equal(sg4('123d 456d 345b EE 78c 9c')!.value, 0);
  assert.equal(sg4('123d 456d 345b WW 78c 9c')!.value, 4);
  assert.equal(sg4('22c', { melds: '123d 456d 345b 789c', by: 'draw' })!.value, 0);
});

test('three players: all four of a wind with a fei are three of them and a pair', () => {
  const east = my3('111d 234d 567d EEEE *', { bonus: 'cat', seatWind: 2 });
  assert.deepEqual([east?.value, parts(east)], [3, { mixed: 1, pong: 1, animal: 1 }]);
  assert.equal(my3('RRRR ** 123d 456d 99d', { bonus: 'cat', seatWind: 2 })?.value, 3);
  // Without the fei the fourth one has nothing to go with.
  assert.equal(my3('111d 234d 567d EEEE 9d', { bonus: 'cat' }), null);
});

test('four players, cases 6 and 7: all threes, and all four animals', () => {
  const pongs = sg4('555c 888b EEE GG', { melds: '222d', roundWind: 2, bonus: 'fl1', by: 'draw' });
  assert.deepEqual([pongs!.value, parts(pongs)], [4, { allPongs: 2, pong: 1, flower: 1 }]);
  const animals = sg4('123d 456d 789c EE', { melds: '333b', seatWind: 2, roundWind: 2, bonus: 'cat rat rooster centipede' });
  assert.deepEqual([animals!.value, parts(animals)], [5, { animal: 4, 'all.animal': 1 }]);
});

test('four players: what else counts', () => {
  assert.deepEqual(parts(sg4('EEE 123d 456b 789c 22d')), { pong: 2 }, 'the wind of the seat and of the round');
  assert.deepEqual(parts(sg4('123b 345b 567b 22b 999b')), { fullFlush: 4 });
  assert.deepEqual(parts(sg4('WWW NNN 111d 11c 999d', { seatWind: 2 })), { allPongs: 2, ends: 2 });
  assert.deepEqual(parts(sg4('RRR GGG HH 456b 123d')), { pong: 2, littleDragons: 1 });
  assert.equal(parts(sg4('EEE WWW NNN SS 123d', { seatWind: 2 })).littleWinds, 2);
  assert.deepEqual(parts(sg4('123d 456d 345b 99c 555c', { by: 'draw' })), { hiddenDraw: 1 });
  assert.deepEqual(parts(sg4('123d 456d 99c 555c', { by: 'draw', hidden: '3333b' })), { hiddenDraw: 1 });
  assert.equal(sg4('123d 456d 99c 555c', { by: 'draw', melds: '345b' })!.value, 0);
  assert.equal(parts(sg4('123d 456d 99c 555c', { by: 'draw', melds: '345b', last: true })).lastTile, 1);
  assert.equal(parts(sg4('123d 456d 99c 555c', { by: 'draw', melds: '345b', last: true, after: 'flower' })).lastTile, undefined);
  assert.equal(parts(sg4('123d 456d 99c 555c', { by: 'rob', melds: '345b' })).rob, 1);
});

test('four players: limit hands', () => {
  const name = (text: string, change: Change = {}) => {
    const result = sg4(text, { bonus: 'fl3', ...change });
    return result!.limit ? result!.parts[0]!.key : `${result!.value}`;
  };
  assert.equal(name('19d 19b 19c ESWN RGH 1d'), 'orphans');
  assert.equal(name('111d 999d 111b 999b 99c'), 'allTerminals');
  assert.equal(name('RRR GGG HHH 123d 99c'), 'bigDragons');
  assert.equal(name('EEE SSS WWW NNN 99c'), 'bigWinds');
  assert.equal(name('EEE SSS RRR GGG HH'), 'allHonours');
  assert.equal(name('111d 333b 555c 777d 99b', { by: 'draw' }), 'hiddenPongs');
  assert.equal(name('111d 333b 555c 777d 99b'), '2');
  assert.equal(name('1112345678999c 5c'), 'nineGates');
  assert.equal(name('99c', { melds: '1111d 3333b EEEE', hidden: 'RRRR' }), 'fourKongs');
  assert.equal(name('123d 456d 345b 555c 99c', { first: 'earth' }), 'earth');
  assert.equal(name('123d 456d 345b 555c 99c', { by: 'draw', after: 'kongs' }), 'twoKongs');
});

test('for four, everyone pays and it doubles with every tai; who threw the tile pays twice, as all do when it was drawn', () => {
  const pay = (value: number, by: 'draw' | 'discard') =>
    payments({ rules: 'sg4', shooter: 'double' }, { seats: 4, winner: 0, by, feeder: by === 'draw' ? null : 2, payer: null }, { value, limit: value === 5, parts: [] });
  assert.deepEqual([1, 2, 3, 4, 5].map((tai) => pay(tai, 'discard')), [[4, -1, -2, -1], [8, -2, -4, -2], [16, -4, -8, -4], [32, -8, -16, -8], [64, -16, -32, -16]]);
  assert.deepEqual([1, 5].map((tai) => pay(tai, 'draw')), [[6, -2, -2, -2], [96, -32, -32, -32]]);
});

test('for three, every fan costs the same', () => {
  const pay = (value: number, change: object) =>
    payments({ rules: 'my3', shooter: 'double' }, { seats: 3, winner: 0, by: 'discard', feeder: 1, payer: null, ...change }, { value, limit: false, parts: [] });
  assert.deepEqual(pay(6, {}), [18, -12, -6]);
  assert.deepEqual(pay(5, { by: 'draw', feeder: null }), [20, -10, -10]);
  assert.deepEqual(pay(10, { by: 'draw', feeder: null, payer: 1 }), [40, -40, 0], 'case 8: whoever fed the third dragon pays for all');
});

test('where the house says so, whoever threw it pays for all, and thirteen orphans cost everyone the most', () => {
  const discard = { seats: 4, winner: 0, by: 'discard' as const, feeder: 2, payer: null };
  assert.deepEqual(payments({ rules: 'sg4', shooter: 'all' }, discard, { value: 3, limit: false, parts: [] }), [16, 0, -16, 0]);
  assert.deepEqual(payments({ rules: 'sg4', shooter: 'double' }, discard, { value: 5, limit: true, parts: [{ key: 'orphans', value: 5 }] }), [96, -32, -32, -32]);
});
