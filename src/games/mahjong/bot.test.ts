import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseMahjongMove } from './bot.ts';
import { my3 } from './index.ts';
import { apply, auto, create, deal, needsDeal, optionsFor, result, SEATS, view, waitingFor, type MahjongState } from './mahjong.ts';
import { kinds, label, tiles } from './notation.ts';
import type { Meld } from './score.ts';
import { FEI, isBonus, kindOf, tilesFor, type RuleSet, type Tile } from './tiles.ts';

const bytesFrom = (seed: number) => () => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return (seed >>> 16) & 255;
};

/** Somebody's turn with these tiles, the last one just drawn, and everything else in the wall. `sets` lie on the table before them. */
function turnWith(rules: RuleSet, text: string, bonus = '', sets: string[] = []): MahjongState {
  const taken = new Set<Tile>();
  const hand = tiles(text, taken);
  const open = tiles(bonus, taken);
  const shown = sets.map((set): Meld => {
    const real = kinds(set).filter((kind) => kind !== FEI);
    return { type: new Set(real).size > 1 ? 'chow' : 'pong', kind: Math.min(...real), tiles: tiles(set, taken), concealed: false, from: 1 };
  });
  const start = create(optionsFor(rules));
  const seats = SEATS[rules];
  const wall = tilesFor(rules).filter((tile) => !taken.has(tile));
  const others = Array.from({ length: seats - 1 }, () => wall.filter((tile) => kindOf(tile) < FEI).slice(0, 13).map((tile) => wall.splice(wall.indexOf(tile), 1)[0]!));
  const first = <T>(mine: T[], empty: T[][]): T[][] => empty.map((none, seat) => (seat === 0 ? mine : none));
  return { ...start, phase: 'turn', wall, hands: [hand, ...others], bonus: first(open, start.bonus), melds: first(shown, start.melds), turn: 0, drawn: hand.at(-1)!, thrown: start.thrown.map(() => 3) };
}
const thrown = (state: MahjongState) => {
  const move = chooseMahjongMove(state, 0);
  return move.t === 'discard' ? label(kindOf(move.tile)) : move.t;
};

test('a bot wins when it can', () => {
  assert.equal(thrown(turnWith('sg4', '123d 456d 345b 555c 99c')), 'win');
});

test('it keeps what fits together and throws what stands alone', () => {
  assert.equal(thrown(turnWith('sg4', '123d 456d 34b 555c 99c 1b', 'cat')), '1b');
  assert.equal(thrown(turnWith('my3', '123d 456d 78d 99d RRR W', 'cat rat face')), 'W');
});

test('it does not break a hand that waits for a tile worth winning with', () => {
  // For three: thrown the 7, north would make three with the fei, and the hand is worth five. Thrown north, anything completes it for four.
  assert.equal(thrown(turnWith('my3', '2345d 5678d 7d * N', 'fl1 fl3 fl4 rat', ['SS*'])), '7d');
  // For four: 5 and 6 wait at both ends for a hand of runs. The two pairs would wait for a third of either, which is worth nothing here.
  assert.equal(thrown(turnWith('sg4', '234d 678c 88c 66b 5b', '', ['789d'])), '6b');
});

test('a wait for tiles that all lie on the table is no wait: it keeps one for a tile that can still come', () => {
  // 4 5 6 7 waits for 4 and 7 without the 9, and the lone 9 for another without one of them.
  const state = turnWith('sg4', '123d 789c 456c 4567b 9d', 'cat');
  assert.equal(thrown(state), '9d');
  const gone = state.wall.filter((tile) => ['4b', '7b'].includes(label(kindOf(tile))));
  assert.equal(gone.length, 6);
  const seen: MahjongState = { ...state, wall: state.wall.filter((tile) => !gone.includes(tile)), pool: gone.map((tile) => ({ seat: 1, tile })) };
  assert.ok(['4b', '7b'].includes(thrown(seen)), thrown(seen));
});

test('whoever runs out of time without a tile to throw back throws what does least harm, not whatever comes last in the hand', () => {
  // A fei has been drawn, which is never thrown. The last tile before it is one of a pair of dragons, and west stands alone.
  const state = turnWith('my3', 'W 123d 456d 78d 99d RR *', 'cat');
  const west = state.hands[0]![0]!;
  assert.equal(label(kindOf(auto(state, 0).t === 'discard' ? (auto(state, 0) as { tile: Tile }).tile : -1)), 'R', 'the rules alone would take the last one');
  assert.deepEqual(my3.auto(state, 0), { t: 'discard', tile: west });
  // The same after taking somebody else's tile, when nothing was drawn.
  assert.deepEqual(my3.auto({ ...state, hands: state.hands.map((hand, seat) => (seat === 0 ? hand.slice(0, -1) : hand)), drawn: null }, 0), { t: 'discard', tile: west });
  // A tile that was drawn and can be thrown goes out again as before, and a win is taken.
  const plain = turnWith('my3', 'W 123d 456d 78d 99d RR 5d', 'cat');
  assert.deepEqual(my3.auto(plain, 0), { t: 'discard', tile: plain.drawn });
  assert.deepEqual(my3.auto(turnWith('sg4', '123d 456d 345b 555c 99c'), 0), { t: 'win' });
});

test('for three it goes for dots when the hand would be worth too little otherwise', () => {
  // With the pair of west it would be one tile from complete, and worth two of the five it needs.
  assert.equal(thrown(turnWith('my3', '12345d 789d 1d 3d WW 6d 9d', 'cat')), 'W');
});

test('it lays a fei down when a finished hand is one fan short', () => {
  // Complete, with red dragon, cat and rat worth four. With the fei beside it, it waits for 6 or 9 and is worth five.
  assert.equal(thrown(turnWith('my3', 'RRR 123d 456d 99d 78d *', 'cat rat')), 'layFei');
});

test('it takes a tile that brings it nearer to a hand worth winning, and lets others go', () => {
  const offered = (text: string, bonus: string, tile: string): MahjongState => {
    const state = turnWith('sg4', `${text} ${tile}`, bonus);
    const piece = state.hands[0]!.pop()!;
    // Seat 0 has thirteen tiles, and seat 3, whose next it is, throws this one.
    const thrower = { ...state, turn: 3, drawn: piece, hands: state.hands.map((hand, seat) => (seat === 3 ? [...hand, piece] : seat === 0 ? hand : hand.slice(0, 0))) };
    const done = apply(thrower, 3, { t: 'discard', tile: piece });
    assert.ok(done.ok && done.state.phase === 'claim', 'seat 0 is asked');
    return done.state;
  };
  assert.equal(chooseMahjongMove(offered('RR 123d 456d 78c 99b 1b', '', 'R'), 0).t, 'pong');
  // Open and without a flower, a run more would leave a hand that is worth nothing.
  assert.equal(chooseMahjongMove(offered('WW 456d 78c 999b 11b S', '', '9c'), 0).t, 'pass');
});

/** Plays whole sessions of bots, and checks the table after every move. */
function sessions(rules: RuleSet, count: number, seed: number) {
  const bytes = bytesFrom(seed);
  const all = tilesFor(rules).join();
  const tally = { hands: 0, won: 0, by: { draw: 0, discard: 0, rob: 0 }, value: 0, limit: 0, moves: 0 };
  for (let n = 0; n < count; n++) {
    let state = create(optionsFor(rules));
    for (let steps = 0; !result(state); steps++) {
      assert.ok(steps < 2000, 'a session ends');
      if (needsDeal(state)) state = deal(state, bytes);
      else {
        const [seat] = waitingFor(state);
        const move = chooseMahjongMove(state, seat!);
        const done = apply(state, seat!, move);
        assert.ok(done.ok, `${done.ok ? '' : done.error}: ${JSON.stringify(move)}`);
        state = done.state;
        tally.moves++;
      }
      const { wall, hands, melds, bonus, pool, offer, points, last } = state;
      const pieces = [...wall, ...hands.flat(), ...melds.flat().flatMap((meld) => meld.tiles), ...bonus.flat(), ...pool.map(({ tile }) => tile), ...(offer?.rob ? [offer.tile] : [])];
      assert.equal(pieces.sort((a, b) => a - b).join(), all, 'every tile is somewhere, once');
      assert.equal(points.reduce((a, b) => a + b, 0), 0);
      if (!last) {
        for (const [seat, hand] of hands.entries()) {
          const drew = state.phase === 'turn' && state.turn === seat;
          assert.equal(hand.length + 3 * melds[seat]!.length + (offer?.rob && offer.seat === seat ? 1 : 0), drew || (offer?.rob && offer.seat === seat) ? 14 : 13);
          assert.ok(hand.every((tile) => !isBonus(kindOf(tile))));
          const others = hands.flatMap((held, other) => (other === seat ? [] : held));
          const seen = view(state, seat);
          assert.equal(seen.hands, null);
          assert.ok(seen.yourHand.every((tile) => !others.includes(tile)));
        }
      } else if (state.happened.at(-1)?.type === 'end') {
        tally.hands++;
        if (last.winner !== null) {
          assert.ok(last.score!.value >= state.options.least);
          tally.won++;
          tally.by[last.by!]++;
          tally.value += last.score!.value;
          tally.limit += Number(last.score!.limit);
        }
      }
    }
  }
  return tally;
}

test('three bots finish every session by the rules, and mostly somebody wins', () => {
  const tally = sessions('my3', 12, 5);
  assert.equal(tally.hands, 48);
  assert.ok(tally.won / tally.hands > 0.6, JSON.stringify(tally));
});

test('four bots do too', () => {
  const tally = sessions('sg4', 12, 9);
  assert.equal(tally.hands, 48);
  assert.ok(tally.won / tally.hands > 0.6, JSON.stringify(tally));
});
