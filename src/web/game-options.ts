/** What the page knows about each game before its table is opened: who can play, for how long, and which rules a host may choose. */
import type { GameId } from '../games/game.ts';
import type { RoomOptions } from '../shared/protocol.ts';

type Value = string | number | boolean;
export type Chosen = Record<string, Value>;
type Translate = (key: string, params?: Record<string, string | number>) => string;

/** In the order in which the lobby shows them. `fillTo`: with fewer people, bots sit down until there are that many. */
export const GAME_CARDS: { id: GameId; people: [number, number]; minutes: number; fillTo: number }[] = [
  { id: 'gate', people: [3, 8], minutes: 5, fillTo: 4 },
  { id: 'my3', people: [3, 3], minutes: 10, fillTo: 3 },
  { id: 'sg4', people: [4, 4], minutes: 20, fillTo: 4 },
  { id: 'banluck', people: [3, 8], minutes: 8, fillTo: 4 },
  { id: 'niuniu', people: [2, 8], minutes: 5, fillTo: 4 },
  { id: 'sangong', people: [2, 8], minutes: 4, fillTo: 4 },
  { id: 'thirteen', people: [2, 4], minutes: 7, fillTo: 4 },
  { id: 'turtle', people: [3, 8], minutes: 8, fillTo: 4 },
  { id: 'fishprawn', people: [2, 8], minutes: 6, fillTo: 4 },
  { id: 'pokdeng', people: [3, 8], minutes: 6, fillTo: 4 },
  { id: 'poker', people: [2, 8], minutes: 12, fillTo: 5 },
  { id: 'big2', people: [4, 4], minutes: 5, fillTo: 4 },
];

/** The lobby's cards with the game that was played last in front: it is the one most likely wanted again. */
export function cardsFrom(last: string | null): typeof GAME_CARDS {
  const at = GAME_CARDS.findIndex(({ id }) => id === last);
  return at <= 0 ? GAME_CARDS : [GAME_CARDS[at]!, ...GAME_CARDS.slice(0, at), ...GAME_CARDS.slice(at + 1)];
}

interface OptionRow {
  key: string;
  /** Wording by key. `n` fills in a number. `alone` is the wording where the question does not stand above the choice. */
  choices: { value: Value; text: string; n?: number; alone?: string }[];
  usual: Value;
}
const numbers = (key: string, text: string, list: number[], usual: number): OptionRow => ({ key, usual, choices: list.map((n) => ({ value: n, text, n })) });
/** The time for a turn. By itself "15 s" says nothing, so the line of rules says what the seconds are for. */
const clock = (key: string, list: number[], usual: number): OptionRow => ({ key, usual, choices: list.map((n) => ({ value: n, text: 'lobby.seconds', alone: 'lobby.seconds.alone', n })) });
/** `spelt`: a choice like "Skip them" says nothing without its question, so the line of rules has a wording of its own for it. */
const words = (key: string, list: Value[], spelt = false): OptionRow => ({
  key,
  usual: list[0]!,
  choices: list.map((value) => (spelt ? { value, text: `opt.${key}.${value}`, alone: `opt.${key}.${value}.alone` } : { value, text: `opt.${key}.${value}` })),
});

const mahjong = (least: OptionRow): OptionRow[] => [
  numbers('hands', 'opt.hands.n', [4, 8], 4),
  least,
  words('shooter', ['double', 'all']),
  words('liability', [true, false]),
  clock('seconds', [15, 25, 40], 25),
];
const ROWS: Partial<Record<GameId, OptionRow[]>> = {
  big2: [clock('timerSec', [20, 30, 45], 30), words('flushCompare', ['suit', 'rank'], true), words('passRule', ['reenter', 'locked'], true)],
  gate: [words('pairs', ['call', 'skip'], true), clock('seconds', [10, 15, 25], 15)],
  banluck: [clock('seconds', [10, 15, 25], 15)],
  pokdeng: [clock('seconds', [10, 15, 25], 15)],
  niuniu: [words('swap', [true, false], true), words('specials', [true, false]), clock('seconds', [10, 15, 25], 15)],
  thirteen: [clock('seconds', [45, 75, 120], 75)],
  fishprawn: [words('misses', ['cost', 'free'], true), clock('seconds', [10, 15, 25], 15)],
  poker: [clock('seconds', [15, 20, 30], 20)],
  my3: mahjong(numbers('least', 'opt.least.fan', [3, 5], 5)),
  sg4: mahjong(numbers('least', 'opt.least.tai', [1, 2, 3], 1)),
};
export const optionRows = (game: GameId): OptionRow[] => ROWS[game] ?? [];

export const usualOf = (game: GameId): Chosen => Object.fromEntries(optionRows(game).map(({ key, usual }) => [key, usual]));

/** The choices the way the server reads them. Big 2 has two of its rules in a place of their own. */
export function optionsOf(game: GameId, chosen: Chosen): object {
  if (game !== 'big2') return chosen;
  const { timerSec, flushCompare, passRule } = chosen;
  return { timerSec, rules: { flushCompare, passRule } };
}

/** The house rules of a table in one line. */
export function rulesLine(t: Translate, game: GameId, options: object): string {
  const flat = { ...options, ...(options as Partial<RoomOptions>).rules } as Chosen;
  return optionRows(game)
    .flatMap(({ key, choices }) => choices.filter(({ value }) => value === flat[key]))
    .map(({ text, alone, n }) => t(alone ?? text, n === undefined ? {} : { n }))
    .join(' / ');
}
