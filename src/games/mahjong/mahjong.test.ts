import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apply, auto, choices, create, deal, needsDeal, optionsFor, result, view, waitingFor, worth, type MahjongMove, type MahjongOptions, type MahjongState } from './mahjong.ts';
import { kinds, label, tiles } from './notation.ts';
import type { Meld } from './score.ts';
import { FEI, isBonus, kindOf, tilesFor, type RuleSet, type Tile } from './tiles.ts';

/**
 * A table just dealt. Seat 0 deals; `next` are the tiles that will be drawn, the dealer's fourteenth first, and
 * `tail` those that replace flowers and kongs. Flowers and fei nobody mentions lie in the middle of the wall.
 */
function dealt(rules: RuleSet, hands: string[], { next = '', tail = '', ...options }: { next?: string; tail?: string } & Partial<MahjongOptions> = {}): MahjongState {
  const taken = new Set<Tile>();
  const given = hands.map((text) => tiles(text, taken));
  for (const hand of given) assert.equal(hand.length, 13, 'thirteen each');
  const [front, back] = [tiles(next, taken), tiles(tail, taken)];
  const rest = tilesFor(rules).filter((tile) => !taken.has(tile));
  const plain = rest.filter((tile) => kindOf(tile) < FEI);
  const odd = rest.filter((tile) => kindOf(tile) >= FEI);
  const half = plain.length >> 1;
  const wall = [...given.flat(), ...front, ...plain.slice(0, half), ...odd, ...plain.slice(half), ...back.reverse()];
  return deal(create({ ...optionsFor(rules), ...options }), () => 0, wall);
}
const ok = (state: MahjongState, seat: number, move: MahjongMove): MahjongState => {
  const done = apply(state, seat, move);
  assert.ok(done.ok, `seat ${seat} ${JSON.stringify(move)}: ${done.ok ? '' : done.error}`);
  return done.state;
};
const kind = (text: string) => kinds(text)[0]!;
const held = (state: MahjongState, seat: number, text: string) => state.hands[seat]!.find((tile) => kindOf(tile) === kind(text))!;
const toss = (state: MahjongState, seat: number, text: string) => ok(state, seat, { t: 'discard', tile: held(state, seat, text) });
const pass = (state: MahjongState, seat: number) => ok(state, seat, { t: 'pass' });
const names = (list: Tile[]) => list.map(kindOf).sort((a, b) => a - b).map(label).join(' ');

/** Every tile of the set is somewhere, once. */
function census(state: MahjongState) {
  const { wall, hands, melds, bonus, pool, offer } = state;
  const all = [...wall, ...hands.flat(), ...melds.flat().flatMap((meld) => meld.tiles), ...bonus.flat(), ...pool.map(({ tile }) => tile), ...(offer?.rob ? [offer.tile] : [])];
  assert.deepEqual(all.sort((a, b) => a - b), tilesFor(state.options.rules));
}

/** Three hands in which nobody can use what another throws. */
const QUIET = ['1111d 2222d 3333d 4d', 'EEEE SSSS WWWW N', 'RRRR GGGG HHHH N'];
const QUIET4 = ['1111b 2222b 3333b 4b', 'EEEE SSSS WWWW N', 'RRRR GGGG HHHH N', '1111c 2222c 3333c 4c'];

test('everyone gets thirteen tiles without flowers, and the dealer one more', () => {
  let n = 1;
  const bytes = () => (n = (n * 141 + 71) % 256);
  for (const rules of ['my3', 'sg4'] as const) {
    for (let round = 0; round < 30; round++) {
      const start = create(optionsFor(rules));
      assert.ok(needsDeal(start));
      const state = deal(start, bytes);
      census(state);
      if (state.last) continue;
      assert.deepEqual(state.hands.map((hand) => hand.length), state.hands.map((_, seat) => (seat === state.dealer ? 14 : 13)));
      assert.ok(state.hands.flat().every((tile) => !isBonus(kindOf(tile))));
      assert.deepEqual(waitingFor(state), [state.dealer]);
    }
  }
});

test('a tile nobody can use goes to the pool, and the next player draws', () => {
  const state = toss(dealt('my3', QUIET, { next: '5d 6d' }), 0, '5d');
  assert.deepEqual([state.phase, state.turn, label(kindOf(state.drawn!))], ['turn', 1, '6d']);
  assert.deepEqual(state.pool.map(({ seat, tile }) => [seat, label(kindOf(tile))]), [[0, '5d']]);
  census(state);
});

test('only the next player may take a tile for a run', () => {
  const start = dealt('my3', ['159d EEE SSS WWW N', '12468d RRR GG HH N', '2346789d R G HH NN'], { next: 'S' });
  const offered = toss(start, 0, '5d');
  assert.deepEqual(waitingFor(offered), [1]);
  assert.deepEqual(choices(offered, 1)!.chow, [kind('4d')]);
  assert.equal(choices(offered, 2), null);
  const taken = ok(offered, 1, { t: 'chow', low: kind('4d') });
  assert.deepEqual([taken.turn, taken.drawn, taken.pool.length, taken.melds[1]![0]!.type, taken.melds[1]![0]!.from], [1, null, 0, 'chow', 0]);
  assert.equal(names(taken.melds[1]![0]!.tiles), '4d 5d 6d');
  assert.equal(choices(taken, 1)!.win, false);
  census(taken);
});

const CONTEST = ['159d EEE SSS WWW N', '12468d RRR GG HH N', '2355789d R G HH NN'];

test('three of a kind goes before a run, whoever speaks first', () => {
  const offered = toss(dealt('my3', CONTEST, { next: 'S' }), 0, '5d');
  assert.deepEqual(waitingFor(offered), [1, 2]);
  const first = ok(offered, 1, { t: 'chow', low: kind('4d') });
  assert.deepEqual([first.phase, waitingFor(first)], ['claim', [2]]);
  assert.equal(ok(first, 2, { t: 'pong' }).melds[2]![0]!.type, 'pong');
  assert.equal(pass(first, 2).melds[1]![0]!.type, 'chow');
  // Nobody can go before this one, so there is nothing to wait for.
  const at = ok(offered, 2, { t: 'pong' });
  assert.deepEqual([at.phase, at.turn], ['turn', 2]);
});

test('case 9: three real tiles go before two and a fei', () => {
  const start = dealt('my3', ['5519d EEE SSS WW N', '1258d RRR GGG HH N', '2345679d * HH NN W'], { next: '1d G' });
  const offered = toss(toss(start, 0, 'E'), 1, '5d');
  assert.deepEqual(waitingFor(offered), [0, 2]);
  const west = ok(offered, 2, { t: 'pong' });
  assert.deepEqual(waitingFor(west), [0]);
  assert.equal(ok(west, 0, { t: 'pong' }).melds[0]!.length, 1);
  const alone = pass(west, 0);
  assert.equal(names(alone.melds[2]![0]!.tiles), '5d 5d *');
});

const TWO_WAIT = ['H 135588d EE NN W S', '123d 456d RRR GGG H', '123d 789d WWW SSS H'];

test('two who wait for the same tile: the next in turn wins', () => {
  const offered = toss(dealt('my3', TWO_WAIT, { next: 'E' }), 0, 'H');
  const far = ok(offered, 2, { t: 'win' });
  assert.deepEqual(waitingFor(far), [1]);
  const near = ok(far, 1, { t: 'win' });
  assert.deepEqual([near.last!.winner, near.last!.by, near.last!.feeder, near.points], [1, 'discard', 0, [-20, 30, -10]]);
  assert.deepEqual(pass(far, 1).points, [-20, -10, 30]);
  census(near);
});

const ROBBED = ['159d EEE SSS WWW G', '5528d RRR GGG HH N', '123d 46d 789d NNN HH'];
/** Seat 1 has three 5s on the table and draws the last one; seat 2 waits for it. */
function beforeRobbing() {
  let state = toss(dealt('my3', ROBBED, { next: '3d 4d 1d 5d', tail: 'S' }), 0, '5d');
  state = pass(ok(state, 1, { t: 'pong' }), 2);
  state = pass(toss(state, 1, '8d'), 2);
  state = toss(toss(state, 2, '4d'), 0, '1d');
  assert.deepEqual([state.turn, choices(state, 1)!.kong], [1, [kind('5d')]]);
  return ok(state, 1, { t: 'kong', kind: kind('5d') });
}

test('a fourth tile added to a set can be robbed, and is paid for only when it was not', () => {
  const adding = beforeRobbing();
  census(adding);
  assert.deepEqual([adding.phase, waitingFor(adding), adding.points], ['claim', [2], [0, 0, 0]]);
  const robbed = ok(adding, 2, { t: 'win' });
  assert.deepEqual([robbed.last!.by, robbed.last!.feeder, robbed.points, robbed.melds[1]![0]!.type], ['rob', 1, [-10, -20, 30], 'pong']);
  census(robbed);
  const kept = pass(adding, 2);
  assert.deepEqual([kept.points, kept.melds[1]![0]!.type, kept.after, label(kindOf(kept.drawn!))], [[-1, 2, -1], 'kong', 'kong', 'S']);
  census(kept);
});

test('a kong from the hand is paid at once and replaced from the back of the wall; a second one is noticed', () => {
  const once = ok(dealt('my3', QUIET, { next: '5d', tail: '9d 8d' }), 0, { t: 'kong', kind: kind('1d') });
  assert.deepEqual([once.points, once.after, label(kindOf(once.drawn!)), once.melds[0]![0]!.concealed], [[4, -2, -2], 'kong', '9d', true]);
  const twice = ok(once, 0, { t: 'kong', kind: kind('2d') });
  assert.deepEqual([twice.points, twice.after, label(kindOf(twice.drawn!))], [[8, -4, -4], 'kongs', '8d']);
  assert.equal(toss(twice, 0, '8d').after, null);
  census(twice);
});

test('for four, a kong costs everybody 2, from the hand 4', () => {
  const state = ok(dealt('sg4', QUIET4, { next: '9d', tail: '8d' }), 0, { t: 'kong', kind: kind('1b') });
  assert.deepEqual(state.points, [12, -4, -4, -4]);
});

test('a fei is swapped back for the real tile, laid down for a fan, and never thrown', () => {
  let state = toss(dealt('my3', ['159d EEE SSS WWW G', '528d * RRR GGG HH N', '23346788d NN HH W'], { next: '1d R 1d 5d', tail: '7d' }), 0, '5d');
  state = pass(toss(ok(state, 1, { t: 'pong' }), 1, '8d'), 2);
  state = toss(pass(toss(state, 2, 'R'), 1), 0, '1d');
  assert.deepEqual(choices(state, 1)!.swap, [0]);
  state = ok(state, 1, { t: 'swapFei', meld: 0 });
  assert.equal(names(state.melds[1]![0]!.tiles), '5d 5d 5d');
  assert.ok(state.hands[1]!.some((tile) => kindOf(tile) === FEI));
  assert.deepEqual(apply(state, 1, { t: 'discard', tile: held(state, 1, '*') }), { ok: false, error: 'not_allowed' });
  const many = state.hands[1]!.length;
  state = ok(state, 1, { t: 'layFei' });
  assert.deepEqual([names(state.bonus[1]!), state.hands[1]!.length, label(kindOf(state.drawn!)), state.after], ['*', many, '7d', 'flower']);
  assert.equal(choices(state, 1)!.lay, false);
  census(state);
});

test('a fei can also be swapped back in a turn that began with somebody else\'s tile', () => {
  // As above, seat 1 has laid down 5 5 and a fei, and draws the last 5. It keeps it, and throws north.
  let state = toss(dealt('my3', ['159d EEE SSS WWW G', '528d * RRR GGG HH N', '23346788d NN HH W'], { next: '1d R 1d 5d', tail: '7d' }), 0, '5d');
  state = pass(toss(ok(state, 1, { t: 'pong' }), 1, '8d'), 2);
  state = toss(pass(toss(state, 2, 'R'), 1), 0, '1d');
  state = pass(toss(state, 1, 'N'), 2);
  // Then it takes a dragon for a set: no tile is drawn, and the 5 is still in its hand.
  state = ok(toss(state, 2, 'H'), 1, { t: 'pong' });
  assert.deepEqual([state.turn, state.drawn, names(state.hands[1]!)], [1, null, '2d 5d R R R G G G']);
  assert.deepEqual(choices(state, 1)!.swap, [0]);
  state = ok(state, 1, { t: 'swapFei', meld: 0 });
  assert.deepEqual([names(state.melds[1]![0]!.tiles), names(state.hands[1]!)], ['5d 5d 5d', '2d R R R G G G *']);
  // The turn goes on as it would have: a tile is thrown, or the fei laid down.
  assert.deepEqual([choices(state, 1)!.swap, choices(state, 1)!.lay, choices(state, 1)!.discard.length], [[], true, 7]);
  census(state);
});

test('for three, the fourth of a wind completes a hand with the other three and a fei, thrown or drawn', () => {
  const waiting = '111d 234d 567d EEE *';
  const thrown = toss(dealt('my3', ['8888d 9d SS WW GG H E', waiting, '234567d 99d NNN H R'], { next: '9d' }), 0, 'E');
  // It may also be taken as a fourth.
  assert.deepEqual([choices(thrown, 1)!.win, choices(thrown, 1)!.kong], [true, [kind('E')]]);
  const won = ok(thrown, 1, { t: 'win' });
  assert.deepEqual([won.last!.winner, won.last!.by, won.last!.feeder], [1, 'discard', 0]);
  const drawn = dealt('my3', [waiting, '8888d 9d SS WW GG H R', '234567d 99d NNN H G'], { next: 'E' });
  assert.deepEqual([drawn.turn, label(kindOf(drawn.drawn!)), choices(drawn, 0)!.win], [0, 'E', true]);
});

test('for three, the tiles run out: the last one thrown can be won with but not taken, and then nobody has won', () => {
  const end = (hands: string[], next: string, throws: string) => toss({ ...dealt('my3', hands, { next }), wall: [] }, 0, throws);
  const nobody = end(CONTEST, 'S', '5d');
  assert.deepEqual([nobody.last!.winner, nobody.points, nobody.phase, nobody.hand, nobody.dealer], [null, [0, 0, 0], 'deal', 2, 0]);
  assert.deepEqual(waitingFor(end(TWO_WAIT, 'E', 'H')), [1, 2]);
});

test('for four, fifteen tiles stay in the wall, and whoever takes the last one before them does not throw', () => {
  const start = dealt('sg4', QUIET4, { next: '9d' });
  const last = toss({ ...start, wall: start.wall.slice(-16) }, 0, '9d');
  assert.equal(last.wall.length, 15);
  assert.deepEqual([last.turn, choices(last, 1)!.discard, choices(last, 1)!.pass], [1, [], true]);
  assert.deepEqual([pass(last, 1).last!.winner, pass(last, 1).points], [null, [0, 0, 0, 0]]);
  const paid = ok(last, 1, { t: 'kong', kind: kind('E') });
  assert.deepEqual([paid.last!.winner, paid.points], [null, [-4, 12, -4, -4]]);
});

test('for four, a tile that was let go cannot be taken from the next player either', () => {
  const start = dealt('sg4', ['159d EEE SSS WWW G', '5d 19b 1c RRR GGG HH N', '55d 28b 2468c NNN HH', '369d 134679b 1457c'], { next: '9c 8d 7d' });
  const again = toss(pass(toss(start, 0, '5d'), 2), 1, '5d');
  assert.deepEqual([again.phase, again.turn], ['turn', 2]);
  assert.deepEqual(again.locked[2], [], 'drawing makes up for it');
});

test('for four, a hand of runs that waits for the middle of 1 and 3 does not win with somebody else\'s tile, and does with its own', () => {
  // Nobody has a flower. Seat 2 holds three 1s and a 3 of bamboos beside three runs: the 2 would make a run, and the 3 a pair.
  const hands = ['EEEE SSSS WWWW N', '2b 9d 9d RRRR GGGG HH', '123d 345c 789c 111b 3b', '4444b 5555b 6666b N'];
  const thrown = toss(toss(dealt('sg4', hands, { next: '8d 7b' }), 0, '8d'), 1, '2b');
  assert.equal(worth(thrown, 2, 'discard', thrown.offer!.tile)!.value, 0);
  // It may still be taken for the run.
  assert.deepEqual([choices(thrown, 2)!.win, choices(thrown, 2)!.chow], [false, [kind('1b')]]);
  const swapped = [hands[0]!, hands[2]!, hands[1]!, hands[3]!];
  const drawn = toss(dealt('sg4', swapped, { next: '8d 2b' }), 0, '8d');
  assert.deepEqual([drawn.turn, choices(drawn, 1)!.win], [1, true]);
  const won = ok(drawn, 1, { t: 'win' });
  assert.deepEqual(won.last!.score!.parts.map(({ key, value }) => [key, value]), [['pinghu', 4], ['hiddenDraw', 1]]);
});

test('for four, whoever could have won with a tile and asked for it as something else may not win with the next one like it', () => {
  // Seat 1 waits for the 5 of dots and could also take it for a run. Seat 2 has the other three.
  const hands = ['5d EEEE SSSS WWWW', '34d 678d 234b 567b 99c', '555d RRRR GGGG HH', QUIET4[3]!];
  const offered = toss(dealt('sg4', hands, { next: '9d' }), 0, '5d');
  assert.deepEqual([waitingFor(offered), choices(offered, 1)!.win], [[1, 2], true]);
  // It asks for the run, and three of a kind go before that.
  const taken = ok(ok(offered, 1, { t: 'chow', low: kind('3d') }), 2, { t: 'pong' });
  assert.deepEqual([taken.turn, taken.melds[2]!.length, taken.locked[1]], [2, 1, [kind('5d')]]);
  // The last 5 comes at once, and is not for seat 1 any more: nobody is asked, and the next player draws.
  const again = toss(taken, 2, '5d');
  assert.deepEqual([again.phase, again.turn, choices(again, 1)], ['turn', 3, null]);
  // Had it let the first one go, it would be the same. Having drawn again, it may win with a 5 once more.
  assert.deepEqual(ok(pass(offered, 1), 2, { t: 'pong' }).locked[1], [kind('5d')]);
  assert.equal(ok(offered, 1, { t: 'win' }).last!.winner, 1);
});

test('for four, cat and rat, or your own flower and season, are paid at once, and double among the first thirteen', () => {
  assert.deepEqual(dealt('sg4', ['cat rat 1111b 2222b 333b', ...QUIET4.slice(1)], { next: '9d', tail: '7d 8d' }).points, [12, -4, -4, -4]);
  assert.deepEqual(dealt('sg4', ['cat 1111b 2222b 3333b', ...QUIET4.slice(1)], { next: 'rat', tail: '7d 8d' }).points, [6, -2, -2, -2]);
  assert.deepEqual(dealt('sg4', [QUIET4[0]!, 'fl2 se2 EEEE SSSS WWW', ...QUIET4.slice(2)], { next: '9d', tail: '7d 8d' }).points, [-4, 12, -4, -4]);
  assert.deepEqual(dealt('sg4', [QUIET4[0]!, 'fl1 se1 EEEE SSSS WWW', ...QUIET4.slice(2)], { next: '9d', tail: '7d 8d' }).points, [0, 0, 0, 0], 'not their own');
});

/** Seat 0 is fed all three dragons by seat 1 and later draws the winning tile. */
function threeDragons(options: Partial<MahjongOptions> = {}) {
  let state = dealt('my3', ['RR GG HH 1234599d', 'R G H EEE SSS WWW N', '677889d R G H NN W E'], { next: '9d 2d 2d 3d 3d 6d 4d', ...options });
  state = toss(state, 0, '9d');
  for (const [dragon, thrown] of [['R', '5d'], ['G', '9d'], ['H', '9d']] as const) state = toss(ok(toss(state, 1, dragon), 0, { t: 'pong' }), 0, thrown);
  state = toss(toss(state, 1, '3d'), 2, '6d');
  return ok(state, 0, { t: 'win' });
}

test('case 8: whoever fed the third dragon pays for all, if the house has it so', () => {
  const { last } = threeDragons();
  assert.deepEqual([last!.score!.parts[0]!.key, last!.payer, last!.changes], ['bigDragons', 1, [40, -40, 0]]);
  assert.deepEqual(threeDragons({ liability: false }).last!.changes, [40, -20, -20]);
});

const pong = (text: string, from: number): Meld => ({ type: 'pong', kind: kind(text), tiles: tiles(text), concealed: false, from });

test('for four, three dragons on the table win at once', () => {
  const start = toss(dealt('sg4', ['HH 1111b 2222b 333b', 'H EEEE SSSS WWWW', 'RR GG 1111c 2222c 3c', 'NNNN 4444c 5555c 6c'], { next: '9d 8d' }), 0, '9d');
  const ready = { ...start, hands: [start.hands[0]!.slice(0, 7), ...start.hands.slice(1)], melds: [[pong('RRR', 1), pong('GGG', 2)], [], [], []] };
  const won = ok(toss(ready, 1, 'H'), 0, { t: 'pong' });
  assert.deepEqual([won.last!.winner, won.last!.score!.parts[0]!.key, won.last!.changes], [0, 'bigDragons', [64, -64, 0, 0]]);
});

test('four fei in the first hand win at once', () => {
  const state = dealt('my3', ['**** 19d ESWN RGH', '2222d 3333d 4444d 5d', '6666d 7777d 8888d 5d'], { next: '9d' });
  assert.deepEqual([state.last!.score!.parts[0]!.key, state.points, state.phase], ['fourFei', [40, -20, -20], 'deal']);
});

test('for four, all eight flowers and seasons win at once, and with seven the eighth is taken from whoever has it', () => {
  const eight = dealt('sg4', ['fl1 fl2 fl3 fl4 se1 se2 se3 se4 12345b', ...QUIET4.slice(1)], { next: '9d', tail: '1d 2d 3d 4d 5d 6d 7d 8d' });
  assert.deepEqual([eight.last!.winner, eight.last!.by, eight.last!.score!.parts[0]!.key], [0, 'draw', 'eightFlowers']);
  const seven = dealt('sg4', ['fl1 fl2 fl3 fl4 se1 se2 se3 123456b', 'se4 EEEE SSSS WWWW', ...QUIET4.slice(2)], { next: '9d', tail: '1d 2d 3d 4d 5d 6d 7d 8d' });
  assert.deepEqual([seven.last!.winner, seven.last!.by, seven.last!.feeder], [0, 'discard', 1]);
});

test('for four, seven flowers and seasons take the eighth whichever was shown first', () => {
  const tail = '1d 2d 3d 4d 5d 6d 7d 8d 9b 9b 9b';
  // At the deal the first seat shows one, and the last seat the other seven.
  const dealtSo = dealt('sg4', ['se4 EEEE SSSS WWWW', ...QUIET4.slice(2), 'fl1 fl2 fl3 fl4 se1 se2 se3 123456b'], { next: '9d', tail });
  assert.deepEqual([dealtSo.last?.winner, dealtSo.last?.by, dealtSo.last?.feeder, dealtSo.last?.score?.parts[0]?.key], [3, 'discard', 0, 'eightFlowers']);
  assert.deepEqual(dealtSo.last!.changes, [-32, -16, -16, 64]);
  // One seat shows the eighth at the deal. Another has six, and draws the seventh a round later.
  let state = dealt('sg4', ['fl1 fl2 fl3 fl4 se1 se2 1234567b', 'se4 EEEE SSSS WWWW', ...QUIET4.slice(2)], { next: '9d 8d 7d 6d se3', tail });
  assert.equal(state.last, null);
  state = toss(state, 0, '9d');
  for (const seat of [1, 2, 3]) {
    state = ok(state, seat, { t: 'discard', tile: state.drawn! });
    // Whoever could use what was thrown lets it go.
    while (state.phase === 'claim') state = pass(state, waitingFor(state)[0]!);
  }
  assert.deepEqual([state.last?.winner, state.last?.by, state.last?.feeder, state.last?.score?.parts[0]?.key], [0, 'discard', 1, 'eightFlowers']);
  census(state);
});

test('for three the winner deals next, for four the deal goes round; after the last hand the points decide', () => {
  const won = ok(toss(dealt('my3', TWO_WAIT, { next: 'E' }), 0, 'H'), 1, { t: 'win' });
  assert.deepEqual([won.phase, won.hand, won.dealer, result(won)], ['deal', 2, 1, null]);
  const start = dealt('sg4', QUIET4, { next: '9d' });
  const four = pass(toss({ ...start, wall: start.wall.slice(-16) }, 0, '9d'), 1);
  assert.deepEqual([four.phase, four.hand, four.dealer], ['deal', 2, 1]);
  const over = ok(toss(dealt('my3', TWO_WAIT, { next: 'E', hands: 1 }), 0, 'H'), 1, { t: 'win' });
  assert.deepEqual([over.phase, result(over)], ['over', { places: [2, 0, 1], points: [-20, 30, -10] }]);
  assert.deepEqual(apply(over, 0, { t: 'pass' }), { ok: false, error: 'game_over' });
});

test('nobody is told more than they would see at a real table', () => {
  const offered = toss(dealt('my3', CONTEST, { next: 'S' }), 0, '5d');
  const mine = view(offered, 0);
  assert.equal(names(mine.yourHand), names(offered.hands[0]!));
  assert.deepEqual([mine.hands, mine.counts, mine.can], [null, [13, 13, 13], null]);
  // That others are thinking would tell what they hold.
  assert.ok(!JSON.stringify(mine).includes('claims') && !JSON.stringify(mine).includes('wall'));
  const drew = toss(dealt('my3', QUIET, { next: '5d 6d' }), 0, '5d');
  assert.deepEqual([view(drew, 0).drawn, view(drew, 1).drawn === drew.drawn], [null, true]);
  const done = ok(toss(dealt('my3', TWO_WAIT, { next: 'E' }), 0, 'H'), 1, { t: 'win' });
  assert.equal(view(done, 0).hands!.length, 3, 'at the end everything lies open');
});

test('what is not allowed is refused, and the table stays as it was', () => {
  const start = dealt('my3', QUIET, { next: '9d' });
  const before = JSON.stringify(start);
  const refused = (seat: number, move: MahjongMove) => {
    const done = apply(start, seat, move);
    return done.ok ? 'accepted' : done.error;
  };
  assert.equal(refused(1, { t: 'pass' }), 'not_your_turn');
  assert.equal(refused(0, { t: 'pass' }), 'not_allowed');
  assert.equal(refused(0, { t: 'win' }), 'not_allowed');
  assert.equal(refused(0, { t: 'discard', tile: start.hands[1]![0]! }), 'not_allowed');
  assert.equal(refused(0, { t: 'kong', kind: kind('4d') }), 'not_allowed');
  assert.equal(refused(0, { t: 'swapFei', meld: 0 }), 'not_allowed');
  assert.equal(refused(0, { t: 'pong' }), 'not_allowed');
  assert.equal(JSON.stringify(start), before);
});

test('somebody whose time is up throws what they have just drawn, lets a tile go, and takes a win', () => {
  const start = dealt('my3', QUIET, { next: '9d' });
  assert.deepEqual(auto(start, 0), { t: 'discard', tile: start.drawn });
  const offered = toss(dealt('my3', CONTEST, { next: 'S' }), 0, '5d');
  assert.deepEqual(auto(offered, 2), { t: 'pass' });
  assert.deepEqual(auto(toss(dealt('my3', TWO_WAIT, { next: 'E' }), 0, 'H'), 1), { t: 'win' });
});
