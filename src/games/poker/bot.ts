/**
 * Plays poker for a computer-controlled seat, from what a player in its place would see. It imagines a few hundred ways
 * in which the hidden cards could lie. Whether to stay in, it asks what that would bring if nobody raised after it. It
 * raises as people do at a family table: when it thinks that it holds the best cards, and by little. Mostly it just
 * calls, and it puts in everything only when it is as good as certain.
 */
import { fullDeck, suitOf, type Card } from '../../engine/cards.ts';
import { heightOf, strength } from '../pokerhands.ts';
import type { PokerMove, PokerView } from './poker.ts';

/** Ways to imagine the cards, and examples of what somebody could hold. More would hardly change what it does. */
const GUESSES = 200;
const EXAMPLES = 200;
/** What it raises by, as parts of the pot: the smaller one as a rule, and the bigger one with cards that are better still. */
const RAISES = { small: 1 / 3, big: 2 / 3 };
/** If a raise would take most of its points, it thinks about all of them instead. */
const MOST = 2 / 3;
/**
 * How sure of winning it has to be before it raises. With one other player its even share of wins is a half, and with
 * four a fifth: it wants a tenth more than that share, and a tenth again.
 */
const sureFor = (others: number): number => 0.1 + 1.1 / (others + 1);
/** So much surer for the bigger raise. */
const SURER = 0.15;
/**
 * And the surer, the more of its points a raise takes: a tenth of them it does not count, and for most of them, which
 * means all of them, it has to be as good as certain.
 */
const FREE = 0.1;
const CERTAIN = 0.99;
/**
 * How much it reads into what somebody has put in. At a family table people raise with all sorts of cards: whoever
 * believed every raise could be driven out of any hand by somebody who raises every time.
 */
const TRUST = 0.5;
/**
 * How often it raises although nothing speaks for it, with one other player. Otherwise everybody would know what a
 * raise means. With more players it tries less often: somebody always has something.
 */
const BLUFFS = 0.1;
/**
 * How it feels about points: with 1 it would risk everything on an even chance, and with less it holds on to its last
 * ones, as people do.
 */
const NERVE = 0.6;

/** Somebody else who can still win. */
interface Other {
  put: number;
  /** All that it can put in during this stage. */
  most: number;
  /** The weakest cards it is thought to hold, on a scale from the worst, 0, to the best, 1. */
  from: number;
}
/** One way in which the hidden cards could lie. */
interface Guess {
  mine: number;
  /** For each of the others, where its cards are on that scale now, and what they are worth in the end. */
  others: { at: number; worth: number }[];
}

const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0);

/** Many numbers by chance from a single one, and the same ones every time. */
function chanceFrom(start: number): () => number {
  let seed = Math.floor(start * 2 ** 32);
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

/** About how often two cards win against two others at the end: for the 169 kinds, right within a hundredth on average. */
function promiseOf([one, two]: readonly Card[]): number {
  const [low, high] = [heightOf(one!), heightOf(two!)].sort((a, b) => a - b) as [number, number];
  if (low === high) return 0.5 + 0.029 * (high - 2);
  const suited = suitOf(one!) === suitOf(two!) ? 0.027 : 0;
  return 0.17 + 0.025 * high + 0.0075 * low + suited + 0.014 * Math.max(0, 4 - (high - low));
}

/** What has been put in before this stage. */
const before = ({ pot, put }: PokerView): number => pot - sum(put);

/**
 * Who has put in a lot is thought to hold something: as much as was in the pot, and the worst quarter of all cards is
 * ruled out. Nobody is ever taken to hold more than something from the better half.
 */
function othersIn(seen: PokerView): Other[] {
  const { yourSeat, status, put, points, big, table } = seen;
  return status.flatMap((state, seat) => {
    if (seat === yourSeat || state === 'folded' || state === 'out') return [];
    // To match the big part, as everybody has to, says nothing yet.
    const [freely, pot] = table.length > 0 ? [put[seat]!, before(seen)] : [Math.max(0, put[seat]! - big), 1.5 * big];
    return [{ put: put[seat]!, most: put[seat]! + points[seat]!, from: (TRUST * freely) / (freely + pot) }];
  });
}

/**
 * Lays out the cards that this seat cannot see, over and over. What others hold is taken from a row of examples that
 * goes from bad to good, so that somebody who has shown strength gets one from its better end.
 */
function imagine({ hand, table }: PokerView, others: readonly Other[], next: () => number): Guess[] {
  const hidden = fullDeck().filter((card) => !hand.includes(card) && !table.includes(card));
  const draw = (used: Set<Card>): Card => {
    for (;;) {
      const card = hidden[Math.floor(next() * hidden.length)]!;
      if (used.has(card)) continue;
      used.add(card);
      return card;
    }
  };
  const examples = Array.from({ length: EXAMPLES }, () => {
    const used = new Set<Card>();
    const cards = [draw(used), draw(used)];
    return { cards, now: table.length > 0 ? strength([...cards, ...table]) : promiseOf(cards) };
  }).sort((a, b) => a.now - b.now);

  return Array.from({ length: GUESSES }, () => {
    const used = new Set<Card>();
    const held = others.map(({ from }) => {
      const pick = () => Math.floor((from + (1 - from) * next()) * EXAMPLES);
      let at = pick();
      // No card is there twice. If that cannot be had in a few tries, it does not matter much.
      for (let tries = 0; tries < 8 && examples[at]!.cards.some((card) => used.has(card)); tries++) at = pick();
      for (const card of examples[at]!.cards) used.add(card);
      return at;
    });
    const all = [...table];
    while (all.length < 5) all.push(draw(used));
    return { mine: strength([...hand, ...all]), others: held.map((at) => ({ at: at / EXAMPLES, worth: strength([...examples[at]!.cards, ...all]) })) };
  });
}

/**
 * How many of those who are asked for more let go: the more it is beside the pot, the more of them, and also if others
 * are asked as well. Whoever has raised holds on, and people like to see what happens.
 */
const letGo = (more: number, pot: number, asked: number, raised: boolean): number => (more > 0 ? 0.65 * (more / (more + pot)) ** (1 / Math.sqrt(asked)) * (raised ? 0.5 : 1) : 0);

/** What it is worth to have put in so much in this stage, in points, compared with folding. */
function worthOf(seen: PokerView, others: readonly Other[], guesses: readonly Guess[], to: number, nerve: number): number {
  const { yourSeat, put, points, pot, table, can } = seen;
  const added = to - put[yourSeat]!;
  const left = points[yourSeat]! - added;
  // From each of the others nobody can win more than they have put in themselves.
  const inPot = before(seen) + sum(put.map((points) => Math.min(points, to))) + added;
  const more = others.map(({ put, most }) => Math.max(0, Math.min(to, most) - put));
  const asked = more.filter((points) => points > 0).length;
  const stays = others.map(({ from }, i) => from + (1 - from) * letGo(more[i]!, pot, asked, from > 0));
  // Whoever only calls may still be driven out before the last card.
  const sure = added > can!.call || left === 0 || table.length === 5 ? 1 : 0.95;

  const feelings = guesses.map(({ mine, others: held }) => {
    const staying = held.flatMap((other, i) => (more[i]! > 0 && other.at < stays[i]! ? [] : [{ ...other, more: more[i]! }]));
    if (staying.some(({ worth }) => worth > mine)) return left ** nerve;
    const won = (inPot + sum(staying.map(({ more }) => more))) / (1 + staying.filter(({ worth }) => worth === mine).length);
    return (left + sure * won) ** nerve;
  });
  return (sum(feelings) / feelings.length) ** (1 / nerve) - points[yourSeat]!;
}

/** How often its cards are the best in the end, if everybody who is in stays in. */
const sureOf = (guesses: readonly Guess[]): number => guesses.filter(({ mine, others }) => others.every(({ worth }) => worth <= mine)).length / guesses.length;

export function choosePokerMove(seen: PokerView, random: () => number): PokerMove {
  const { yourSeat, put, points, pot, round, rounds, table, big } = seen;
  const { check, call, raise } = seen.can!;
  const [mine, held] = [put[yourSeat]!, points[yourSeat]!];
  const others = othersIn(seen);
  const guesses = imagine(seen, others, chanceFrom(random()));
  // In the last hand, whoever is behind has nothing to save points for.
  const nerve = round === rounds && held < Math.max(...points) ? 1 : NERVE;
  const worth = (to: number) => worthOf(seen, others, guesses, to, nerve);

  const staying = worth(mine + call);
  const quiet: PokerMove = { t: check ? 'check' : staying < 0 ? 'fold' : 'call' };
  if (!raise) return quiet;

  const sure = sureOf(guesses);
  // Round amounts, as people name them.
  const sizeOf = (part: number): number => Math.max(raise.min, Math.round((mine + call + part * (pot + call)) / 5) * 5);
  /** What a raise by this part of the pot comes to, if it is sure enough for what that takes of its points. */
  const raiseBy = (part: number, surer: number): number | null => {
    const to = sizeOf(part) - mine > MOST * held ? raise.max : sizeOf(part);
    const least = Math.min(CERTAIN, sureFor(others.length) + surer);
    // From what it does not count to most of its points, which is everything.
    const taken = nerve === 1 ? 0 : Math.min(1, Math.max(0, (to - mine) / held - FREE) / (MOST - FREE));
    return sure >= least + (CERTAIN - least) * taken ? to : null;
  };
  const to = raiseBy(RAISES.big, SURER) ?? raiseBy(RAISES.small, 0);
  if (to !== null) return { t: 'raise', to };

  // A bluff is small, comes where nobody has raised, and must not be hopeless. To match the big part, as everybody has to, is no raise.
  const little = sizeOf(RAISES.small);
  const raised = Math.max(...put) > (table.length === 0 ? big : 0);
  const bluffs = !raised && little - mine <= held / 3 && random() < BLUFFS / others.length;
  return bluffs && worth(little) + pot / 4 > Math.max(staying, 0) ? { t: 'raise', to: little } : quiet;
}
