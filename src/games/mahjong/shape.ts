/** The shape of a hand: how it falls into sets and a pair, with fei standing in for anything, and how far it is from that. */
import { FEI, isSuited, rankOf, suitOf, type Kind } from './tiles.ts';

const KINDS = FEI;

/** A set found in the hand. `kind` is the lowest tile of a run. `fei` of its three tiles are jokers. */
export interface HandSet {
  type: 'chow' | 'pong';
  kind: Kind;
  fei: number;
}
export interface Reading {
  sets: HandSet[];
  pair: { kind: Kind; fei: number };
}

/**
 * Every way to divide the hand into this many sets and a pair. `counts` holds ordinary tiles by kind, and all of
 * them and all the fei have to be used. A pair of two fei may stand for any kind `inPlay`. Three fei are not a set,
 * and the same three does not come twice.
 */
export function readings(counts: readonly number[], fei: number, sets: number, inPlay: readonly Kind[]): Reading[] {
  const left = [...counts];
  const taken: HandSet[] = [];
  const found = new Map<string, Reading>();
  let pair: Reading['pair'] | null = null;

  const keep = (as: Reading['pair']) => {
    const sorted = [...taken].sort((a, b) => a.kind - b.kind || a.type.localeCompare(b.type) || a.fei - b.fei);
    found.set(`${sorted.map((s) => `${s.type[0]}${s.kind}.${s.fei}`).join()}|${as.kind}.${as.fei}`, { sets: sorted, pair: as });
  };
  /** Always deals with the lowest tile that is left, so nothing is skipped and little is tried twice. */
  const go = (from: number, jokers: number) => {
    let kind = from;
    while (kind < KINDS && left[kind] === 0) kind++;
    if (kind === KINDS) {
      if (taken.length !== sets) return;
      if (pair) return jokers === 0 ? keep(pair) : undefined;
      if (jokers === 2) for (const wild of inPlay) keep({ kind: wild, fei: 2 });
      return;
    }
    const n = left[kind]!;
    if (!pair) {
      for (let real = Math.min(2, n); real >= 1 && 2 - real <= jokers; real--) {
        left[kind]! -= real;
        pair = { kind, fei: 2 - real };
        go(kind, jokers - (2 - real));
        pair = null;
        left[kind]! += real;
      }
    }
    if (taken.length === sets) return;
    const again = taken.some((set) => set.type === 'pong' && set.kind === kind);
    for (let real = Math.min(3, n); !again && real >= 1 && 3 - real <= jokers; real--) {
      left[kind]! -= real;
      taken.push({ type: 'pong', kind, fei: 3 - real });
      go(kind, jokers - (3 - real));
      taken.pop();
      left[kind]! += real;
    }
    if (!isSuited(kind)) return;
    // This tile is the lowest real one of the run, so any place below it is a fei. Above it, either will do.
    for (let start = kind; start >= Math.max(0, kind - 2); start--) {
      if (suitOf(start) !== suitOf(kind) || rankOf(start) > 6) continue;
      const above = [kind + 1, kind + 2].filter((other) => other <= start + 2);
      for (let mask = 0; mask < 1 << above.length; mask++) {
        const real = above.filter((other, i) => mask & (1 << i) && left[other]! > 0);
        if (real.length !== [0, 1, 1, 2][mask]) continue;
        const needed = 2 - real.length;
        if (needed > jokers) continue;
        for (const other of [kind, ...real]) left[other]!--;
        taken.push({ type: 'chow', kind: start, fei: needed });
        go(kind, jokers - needed);
        taken.pop();
        for (const other of [kind, ...real]) left[other]!++;
      }
    }
  };
  go(0, fei);
  return [...found.values()];
}

// --- How far away ---

/** For a group of tiles: the fewest that are missing for this many sets, without and with the pair. Index: sets × 2 + pair. */
type Table = Uint8Array;
const MOST_SETS = 4;
const SIZE = (MOST_SETS + 1) * 2;
const NEVER = 99;
const emptyTable = (): Table => {
  const table = new Uint8Array(SIZE).fill(NEVER);
  table[0] = 0;
  return table;
};

/** The same suits come up again and again. There are some 400,000 of them, so a server that runs for weeks must not keep them all. */
const suitTables = new Map<number, Table>();
const TABLES_KEPT = 50_000;
/** Goes along the nine ranks, remembering how many runs began one and two ranks ago. */
function suitTable(counts: readonly number[], first: Kind): Table {
  let key = 0;
  for (let r = 0; r < 9; r++) key = key * 15 + counts[first + r]!;
  const known = suitTables.get(key);
  if (known) return known;

  const at = (one: number, two: number, slot: number) => (one * 5 + two) * SIZE + slot;
  let now = new Uint8Array(25 * SIZE).fill(NEVER);
  now[0] = 0;
  for (let r = 0; r < 9; r++) {
    const next = new Uint8Array(25 * SIZE).fill(NEVER);
    const held = counts[first + r]!;
    for (let one = 0; one <= MOST_SETS; one++)
      for (let two = 0; two <= MOST_SETS; two++)
        for (let slot = 0; slot < SIZE; slot++) {
          const so = now[at(one, two, slot)]!;
          if (so === NEVER) continue;
          const sets = slot >> 1;
          for (let runs = 0; runs <= (r <= 6 ? MOST_SETS - sets : 0); runs++)
            for (let pong = 0; pong <= 1 && sets + runs + pong <= MOST_SETS; pong++)
              for (let pair = 0; pair <= 1 - (slot & 1); pair++) {
                const need = one + two + runs + 3 * pong + 2 * pair;
                const cost = so + Math.max(0, need - held);
                const to = at(runs, one, slot + 2 * (runs + pong) + pair);
                if (cost < next[to]!) next[to] = cost;
              }
        }
    now = next;
  }
  const table = now.slice(0, SIZE);
  if (suitTables.size >= TABLES_KEPT) suitTables.clear();
  suitTables.set(key, table);
  return table;
}
/** Winds and dragons make no runs: of each kind there are three, the pair, or both, with a fei for the fifth. */
function honourTable(counts: readonly number[]): Table {
  let table = emptyTable();
  for (let kind = 27; kind < KINDS; kind++) {
    const held = counts[kind]!;
    const next = table.slice();
    for (let slot = 0; slot < SIZE; slot++) {
      if (table[slot] === NEVER) continue;
      const [three, pair] = [slot + 2 < SIZE, !(slot & 1)];
      if (three) next[slot + 2] = Math.min(next[slot + 2]!, table[slot]! + Math.max(0, 3 - held));
      if (pair) next[slot + 1] = Math.min(next[slot + 1]!, table[slot]! + Math.max(0, 2 - held));
      if (three && pair) next[slot + 3] = Math.min(next[slot + 3]!, table[slot]! + Math.max(0, 5 - held));
    }
    table = next;
  }
  return table;
}
function together(a: Table, b: Table): Table {
  const out = new Uint8Array(SIZE).fill(NEVER);
  for (let i = 0; i < SIZE; i++)
    for (let j = 0; j < SIZE; j++) {
      if (i & j & 1 || (i >> 1) + (j >> 1) > MOST_SETS) continue;
      const cost = a[i]! + b[j]!;
      if (cost < out[i + j]!) out[i + j] = cost;
    }
  return out;
}

/**
 * How many real tiles are still missing for this many sets and a pair. `suits` narrows it down to hands of these
 * only: 0 dots, 1 bamboos, 2 characters, 3 honours.
 */
export function missingFor(counts: readonly number[], sets: number, suits: readonly number[] = [0, 1, 2, 3]): number {
  let table = emptyTable();
  for (const suit of suits) table = together(table, suit === 3 ? honourTable(counts) : suitTable(counts, suit * 9));
  return table[sets * 2 + 1]!;
}
/** The same with fei to fill in: 0 for a complete hand, 1 for one that waits. */
export const away = (counts: readonly number[], fei: number, sets: number): number => Math.max(0, missingFor(counts, sets) - fei);

/** The kinds that would complete a hand that is one tile short. */
export function completing(counts: readonly number[], fei: number, sets: number, inPlay: readonly Kind[]): Kind[] {
  if (away(counts, fei, sets) > 1) return [];
  const held = counts.reduce((a, b) => a + b, 0) + fei;
  if (held !== sets * 3 + 1) return [];
  return inPlay.filter((kind) => {
    const then = counts.map((n, k) => (k === kind ? n + 1 : n));
    return readings(then, fei, sets, inPlay).length > 0;
  });
}
