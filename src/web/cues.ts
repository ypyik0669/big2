import { RANK_TWO, rankOf } from '../engine/index.ts';
import type { TableEvent } from './events.ts';
import { LANDING_MS } from './flight.ts';

/** Every sound the table can make. `sound.ts` decides how each one is produced. */
export type Cue =
  | 'deal'
  | 'tick'
  | 'pick'
  | 'unpick'
  | 'throw'
  | 'snap'
  | 'slam'
  | 'knock'
  | 'sweep'
  | 'turn'
  | 'clock'
  | 'win'
  | 'lose'
  | 'deny';

export interface CuePlan {
  cue: Cue;
  /** For landings: one hit per card. */
  count?: number;
  /** Delay from now, in ms. */
  atMs: number;
}

/** A spoken line. `key` names the phrase ('combo.pair', 'voice.lastCard'); `seat` picks the voice. */
export interface Callout {
  key: string;
  seat: number;
  atMs: number;
}

/** Turns what happened at the table into sounds to play and lines to speak, in order. */
export function cuesFor(events: TableEvent[], yourSeat: number): { cues: CuePlan[]; callouts: Callout[] } {
  const cues: CuePlan[] = [];
  const callouts: Callout[] = [];
  let at = 0;

  for (const event of events) {
    switch (event.type) {
      case 'deal':
        cues.push({ cue: 'deal', atMs: at });
        at += 900;
        break;
      case 'play': {
        const heavy =
          event.combo === 'fourOfAKind' ||
          event.combo === 'straightFlush' ||
          event.cards.some((card) => rankOf(card) === RANK_TWO);
        cues.push({ cue: 'throw', atMs: at });
        cues.push({ cue: heavy ? 'slam' : 'snap', count: event.cards.length, atMs: at + LANDING_MS });
        if (event.combo !== 'single') callouts.push({ key: `combo.${event.combo}`, seat: event.seat, atMs: at + 300 });
        if (event.left === 1) callouts.push({ key: 'voice.lastCard', seat: event.seat, atMs: at + 1000 });
        at += 400;
        break;
      }
      case 'out':
        cues.push({ cue: event.seat === yourSeat ? 'win' : 'lose', atMs: at + 250 });
        break;
      case 'pass':
        cues.push({ cue: 'knock', atMs: at });
        at += 220;
        break;
      case 'trickEnd':
        cues.push({ cue: 'sweep', atMs: at + 200 });
        at += 420;
        break;
      case 'yourTurn':
        cues.push({ cue: 'turn', atMs: at + 250 });
        break;
      case 'resync':
        break;
    }
  }
  return { cues, callouts };
}
