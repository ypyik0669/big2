import { RANK_TWO, rankOf, type Card } from './cards.ts';
import { compareCombos, type Combo } from './combos.ts';
import type { GameState } from './game.ts';
import { legalPlays, type Move } from './moves.ts';

const RANK_ACE = 11;

const playOf = (combo: Combo): Move => ({ type: 'play', cards: combo.cards });

/**
 * How much a play hurts the rest of the hand: spending 2s and aces, and
 * splitting pairs or triples that would otherwise go out together.
 */
function damage(combo: Combo, hand: readonly Card[]): number {
  const held = (rank: number) => hand.filter((card) => rankOf(card) === rank).length;
  const used = (rank: number) => combo.cards.filter((card) => rankOf(card) === rank).length;
  let cost = 0;
  for (const rank of new Set(combo.cards.map(rankOf))) {
    if (rank === RANK_TWO) cost += 8 * used(rank);
    if (rank === RANK_ACE && hand.length > 6) cost += 2 * used(rank);
    if (held(rank) >= 2 && used(rank) < held(rank)) cost += combo.cards.length === 5 ? 2 : 5;
  }
  return cost;
}

/** Leading: shed many low cards, keep the strong ones for later. */
function chooseLead(options: Combo[], hand: readonly Card[], fewestOpponentCards: number): Combo {
  const score = (combo: Combo): number => {
    const averageRank = combo.cards.reduce((sum, card) => sum + rankOf(card), 0) / combo.cards.length;
    // A single led into a player on their last card hands them the game unless it is our best one.
    if (fewestOpponentCards === 1 && combo.cards.length === 1) return -100 + combo.cards[0]!;
    return combo.cards.length * 10 - averageRank * 1.5 - damage(combo, hand);
  };
  return options.reduce((best, combo) => (score(combo) > score(best) ? combo : best));
}

/** Following: win as cheaply as possible, or pass rather than waste a 2 early. */
function chooseFollow(options: Combo[], hand: readonly Card[], fewestOpponentCards: number): Move {
  const weakestFirst = [...options].sort(compareCombos);
  if (fewestOpponentCards === 1 && weakestFirst[0]!.cards.length === 1) return playOf(weakestFirst.at(-1)!);

  const cost = (combo: Combo) => damage(combo, hand) * 2 + weakestFirst.indexOf(combo);
  const best = weakestFirst.reduce((a, b) => (cost(b) < cost(a) ? b : a));
  const someoneIsClose = fewestOpponentCards <= 2;
  if (!someoneIsClose && hand.length > 6 && damage(best, hand) >= 8) return { type: 'pass' };
  return playOf(best);
}

/** Picks a legal move for a computer-controlled seat. */
export function chooseBotMove(state: GameState, seat: number): Move {
  const options = legalPlays(state, seat);
  if (options.length === 0) return { type: 'pass' };

  const hand = state.hands[seat]!;
  const goingOut = options.find((combo) => combo.cards.length === hand.length);
  if (goingOut) return playOf(goingOut);

  const fewestOpponentCards = Math.min(...state.hands.filter((_, index) => index !== seat).map((held) => held.length));
  return state.lastPlay
    ? chooseFollow(options, hand, fewestOpponentCards)
    : playOf(chooseLead(options, hand, fewestOpponentCards));
}
