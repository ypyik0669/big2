import {
  allCombos,
  beats,
  compareCombos,
  classify,
  rankOf,
  suitOf,
  THREE_OF_DIAMONDS,
  type Card,
  type Combo,
  type MoveError,
  type Rules,
} from '../engine/index.ts';
import type { GameView } from '../shared/protocol.ts';

export type SelectionVerdict = { ok: true; combo: Combo } | { ok: false; reason: MoveError | 'none_selected' };

/**
 * Whether the selected cards can be played right now, checked with the same
 * rules the server uses. It only decides what the Play button shows: the server
 * checks every move again.
 */
export function judgeSelection(game: GameView, rules: Rules, selected: readonly Card[]): SelectionVerdict {
  if (game.turn !== game.yourSeat) return { ok: false, reason: 'not_your_turn' };
  if (selected.length === 0) return { ok: false, reason: 'none_selected' };
  const combo = classify(selected, rules);
  if (!combo) return { ok: false, reason: 'invalid_combo' };
  if (game.isOpening && !combo.cards.includes(THREE_OF_DIAMONDS)) return { ok: false, reason: 'must_include_3d' };
  if (game.lastPlay) {
    if (combo.cards.length !== game.lastPlay.cards.length) return { ok: false, reason: 'wrong_count' };
    const toBeat = classify(game.lastPlay.cards, rules);
    if (toBeat && !beats(combo, toBeat)) return { ok: false, reason: 'not_higher' };
  }
  return { ok: true, combo };
}

/** Hand order grouped by suit (♦ ♣ ♥ ♠), low to high inside each suit. */
export function sortBySuit(cards: readonly Card[]): Card[] {
  return [...cards].sort((a, b) => suitOf(a) - suitOf(b) || rankOf(a) - rankOf(b));
}

/**
 * Plays worth offering right now, best offer first. Following, they are the plays that beat the
 * table, weakest first, so strong cards are kept. Leading, they are ordered by their lowest card,
 * and for the same lowest card the bigger combination comes first: get rid of small cards together.
 */
export function suggestPlays(game: GameView, rules: Rules): Combo[] {
  const playable = allCombos(game.hand, rules).filter((combo) => judgeSelection(game, rules, combo.cards).ok);
  const lowest = (combo: Combo) => Math.min(...combo.cards);
  if (game.lastPlay) return playable.sort((a, b) => compareCombos(a, b) || lowest(a) - lowest(b));
  return playable.sort((a, b) => lowest(a) - lowest(b) || b.cards.length - a.cards.length || compareCombos(a, b));
}
