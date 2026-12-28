/** Thirteen cards in three rows. This player's lie large before them, to be put in order; everybody else's lie small behind. */
import * as THREE from 'three';
import type { Card } from '../../engine/cards.ts';
import type { ThirteenView } from '../../games/thirteen/index.ts';
import { ROWS, SIZES, type Row, type Rows, type ThirteenEvent } from '../../games/thirteen/thirteen.ts';
import { CardSet, type CardPiece } from '../stage/cards.ts';
import { makeOrange } from '../stage/home.ts';
import { Movers, turned, type Place } from '../stage/movers.ts';
import { sfx } from '../stage/sfx.ts';
import { empty } from '../stage/shared.ts';
import { clamp, V, type Shot, type Stage } from '../stage/stage.ts';
import { CARD, Seeds } from '../stage/things.ts';
import type { Call, Tag } from './card-scene.ts';
import { pointsBefore } from './earlier.ts';
import { Looks } from './looks.ts';

export interface ThirteenHud {
  points: number[];
  tags: (Tag | null)[];
  /** What each of this player's rows has brought them, once they are compared. */
  won: Partial<Record<Row, number>>;
  call: Call | null;
  paid: { id: number; changes: number[] } | null;
  rows: Rows;
}
export const EMPTY_ROWS: Rows = { front: [], middle: [], back: [] };
/** The cards as they are dealt: low ones in front. */
export const rowsOf = (hand: readonly Card[]): Rows => ({ front: hand.slice(0, 3), middle: hand.slice(3, 8), back: hand.slice(8, 13) });
/** Two cards change places. */
export function swapped(rows: Rows, a: Card, b: Card): Rows {
  const put = (card: Card) => (card === a ? b : card === b ? a : card);
  return { front: rows.front.map(put), middle: rows.middle.map(put), back: rows.back.map(put) };
}

interface Layout {
  wide: boolean;
  shot: Shot;
  table: [w: number, d: number, z: number];
  own(row: Row, i: number): Place;
  /** `step`: turns after this player. `of`: how many others there are. */
  other(step: number, of: number, row: Row, i: number): Place;
  name(step: number, of: number): { x: number; y: number; z: number };
  tag(step: number, of: number): { x: number; y: number; z: number };
}
const DEEP: Record<Row, number> = { front: 0, middle: 1, back: 2 };
const FLAT = -Math.PI / 2;
function layoutFor(wide: boolean): Layout {
  const spots: Record<number, number[]> = wide ? { 1: [0], 2: [-15, 15], 3: [-24, 0, 24] } : { 1: [0], 2: [-8, 8], 3: [-10.6, 0, 10.6] };
  const s = wide ? 0.4 : 0.33;
  const far = wide ? -18.6 : -23.4;
  const at = (step: number, of: number) => spots[of]![step - 1]!;
  if (wide)
    return {
      wide,
      shot: { eye: [0, 34, 40], look: [0, 0, 0.6], width: 62, at: 44, minFov: 31 },
      table: [90, 64, -6],
      // On its side a phone has room for the rows beside each other.
      own: (row, i) => ({ x: { front: -22.4, middle: -3.8, back: 18.6 }[row] + (i - (SIZES[row] - 1) / 2) * 3.8, y: 1.55 + i * 0.07, z: 9.4, rx: FLAT + 0.34, s: 0.94 }),
      other: (step, of, row, i) => ({ x: at(step, of) + (i - (SIZES[row] - 1) / 2) * 2.5, y: 0.04 + i * 0.05, z: far + DEEP[row] * 4, rx: FLAT, s }),
      name: (step, of) => ({ x: at(step, of), y: 0, z: far - 2.2 }),
      tag: (step, of) => ({ x: at(step, of), y: 0, z: far + 10.6 }),
    };
  return {
    wide,
    shot: { eye: [0, 48, 35], look: [0, 0, -2.6], width: 22.6, at: 46, minFov: 34 },
    table: [46, 74, -8],
    own: (row, i) => ({ x: (i - (SIZES[row] - 1) / 2) * 4.2, y: 0.05 + i * 0.07, z: -5.9 + DEEP[row] * 8.35, rx: FLAT, s: 0.8 }),
    other: (step, of, row, i) => ({ x: at(step, of) + (i - (SIZES[row] - 1) / 2) * 1.86, y: 0.04 + i * 0.05, z: far + DEEP[row] * 3.15, rx: FLAT, s }),
    name: (step, of) => ({ x: at(step, of), y: 0, z: far - 1.7 }),
    tag: (step, of) => ({ x: at(step, of), y: 0, z: far + 8.7 }),
  };
}

let calls = 0;
export class ThirteenScene {
  readonly looks: Looks;
  private readonly stage: Stage;
  private readonly tell: (change: Partial<ThirteenHud>) => void;
  private readonly me: number;
  private readonly seats: number;
  private readonly root = new THREE.Group();
  private readonly furniture = new THREE.Group();
  private readonly cards = new CardSet(56);
  private readonly movers: Movers<CardPiece>;
  private readonly seeds = new Seeds(200);
  private layout = layoutFor(false);
  private view: ThirteenView | null = null;
  /** By seat and row. This player's own are known by what they are. */
  private readonly theirs = new Map<string, CardPiece>();
  private readonly own = new Map<Card, CardPiece>();
  private rows: Rows = EMPTY_ROWS;
  private picked: Card | null = null;
  private points: number[] = [];
  private tags: (Tag | null)[];
  /** What the others have turned up so far. */
  private readonly open = new Map<number, Partial<Record<Row, readonly Card[]>>>();

  constructor(stage: Stage, first: ThirteenView, tell: (change: Partial<ThirteenHud>) => void) {
    this.stage = stage;
    this.tell = tell;
    this.me = first.yourSeat;
    this.seats = first.points.length;
    this.tags = first.points.map(() => null);
    this.looks = new Looks(stage, 'thirteen', this.me);
    this.movers = new Movers(stage, () => this.cards.touch());
    this.root.add(this.cards.mesh, this.seeds.mesh, this.furniture);
    stage.scene.add(this.root);
    this.fit();
    stage.onView.add(this.fit);
    stage.frames.add(this.step);
  }
  dispose() {
    this.looks.dispose();
    this.stage.frames.delete(this.step);
    this.stage.onView.delete(this.fit);
    this.stage.scene.remove(this.root);
  }
  private readonly fit = () => {
    const { clientWidth: w, clientHeight: h } = this.stage.canvas;
    const wide = w > h * 1.15;
    if (wide === this.layout.wide && this.furniture.children.length > 0) return;
    this.layout = layoutFor(wide);
    const [tw, td, tz] = this.layout.table;
    empty(this.furniture);
    const top = this.looks.makeTable(tw, td);
    top.position.z = tz;
    const orange = makeOrange(1.5);
    orange.position.set(wide ? 34 : 13, 0, wide ? -4 : -9);
    this.furniture.add(top, orange);
    // On its side the table is wider than the lamp reaches by itself: it is told how far the table goes.
    this.stage.frame(wide ? { ...this.layout.shot, table: this.layout.table } : { ...this.layout.shot });
    if (this.view) this.arrange(true);
  };
  private readonly step = (dt: number) => {
    const moving = this.movers.step(dt);
    const seeds = this.seeds.step(dt);
    if (this.cards.step(dt) || moving || seeds) this.stage.wake();
  };
  private stepOf(seat: number): number {
    return (seat - this.me + this.seats) % this.seats;
  }

  // --- Places ---

  dress() {
    this.arrange();
  }
  private arrange(atOnce = false) {
    const { layout, cards, movers, own, theirs, seats, me, looks } = this;
    // There are not many more pieces than cards: those of the last deal go back before new ones are taken.
    for (const [card, piece] of own)
      if (!ROWS.some((row) => this.rows[row].includes(card))) {
        own.delete(card);
        movers.forget(piece);
        cards.put(piece);
      }
    for (const row of ROWS)
      this.rows[row].forEach((card, i) => {
        let piece = own.get(card);
        if (!piece) {
          own.set(card, (piece = cards.take(card)));
          movers.put(piece, { x: 0, y: 1, z: -14, rx: FLAT, s: 0.4 }, true);
        }
        const place = layout.own(row, i);
        piece.back = looks.backNo(me);
        const up = card === this.picked;
        piece.glow = up ? 0.35 : 0;
        movers.send(piece, up ? { ...place, y: place.y + 2.2, z: place.z - 0.5, s: place.s * 1.06 } : place, { atOnce });
      });
    const dealt = this.rows.back.length > 0 || this.open.size > 0;
    for (let seat = 0; seat < seats; seat++) {
      if (seat === me) continue;
      for (const row of ROWS)
        for (let i = 0; i < SIZES[row]; i++) {
          const key = `${seat}.${row}.${i}`;
          let piece = theirs.get(key);
          if (!dealt) {
            if (piece) {
              movers.forget(piece);
              cards.put(piece);
              theirs.delete(key);
            }
            continue;
          }
          if (!piece) {
            theirs.set(key, (piece = cards.take(null)));
            movers.put(piece, { x: 0, y: 1, z: -14, rx: FLAT, s: 0.3 }, true);
          }
          piece.back = looks.backNo(seat);
          piece.card = this.open.get(seat)?.[row]?.[i] ?? null;
          movers.send(piece, layout.other(this.stepOf(seat), seats - 1, row, i), { atOnce, back: piece.card === null });
        }
    }
    cards.touch();
    this.stage.wake();
  }
  names(): { name: { x: number; y: number }; tag: { x: number; y: number } }[] {
    return this.tags.map((_, seat) => {
      const step = this.stepOf(seat);
      const [name, tag] = step === 0 ? [V(0, 0, 0), V(0, 0, 0)] : [this.layout.name(step, this.seats - 1), this.layout.tag(step, this.seats - 1)].map(({ x, y, z }) => V(x, y, z));
      return { name: this.stage.toScreen(name!), tag: this.stage.toScreen(tag!) };
    });
  }
  /** Where every one of this player's cards is on the screen. */
  rects(): { card: Card; row: Row; x: number; y: number; w: number; h: number }[] {
    return ROWS.flatMap((row) =>
      this.rows[row].map((card, i) => {
        const place = this.layout.own(row, i);
        const q = turned(place);
        const spots = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([u, v]) => this.stage.toScreen(V((u! * CARD.w * place.s) / 2, (v! * CARD.h * place.s) / 2, 0).applyQuaternion(q).add(place)));
        const [xs, ys] = [spots.map(({ x }) => x), spots.map(({ y }) => y)];
        const [x, y] = [Math.min(...xs), Math.min(...ys)];
        return { card, row, x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
      }),
    );
  }

  // --- The player's hand ---

  /** The rows as the player wants them. */
  lay(rows: Rows, picked: Card | null) {
    const changed = ROWS.some((row) => rows[row].some((card, i) => this.rows[row][i] !== card));
    this.rows = rows;
    this.picked = picked;
    if (changed) sfx.card(0.5);
    else if (picked !== null) sfx.card(0.25);
    this.arrange();
  }

  // --- The table as it is ---

  stand(view: ThirteenView) {
    this.stage.halt();
    this.looks.clear();
    this.movers.release();
    this.seeds.clear();
    this.view = view;
    this.take(view);
    this.arrange(true);
    this.tell({ points: this.points, tags: this.tags, won: view.phase === 'arrange' ? {} : this.gained(view), call: null, paid: null, rows: this.rows });
  }
  private take(view: ThirteenView) {
    const { last, phase } = view;
    this.points = [...view.points];
    this.open.clear();
    if (phase === 'arrange') {
      const kept = view.hand.every((card) => ROWS.some((row) => this.rows[row].includes(card)));
      if (view.laid?.t === 'arrange') this.rows = { front: view.laid.front, middle: view.laid.middle, back: view.laid.back };
      else if (!kept || this.rows.back.length === 0) this.rows = rowsOf(view.hand);
      this.tags = view.ready.map((is) => (is ? { key: 'cards.ready' } : null));
      return;
    }
    if (!last) return;
    this.picked = null;
    last.laid.forEach((laid, seat) => {
      const rows = laid.special ? rowsOf(laid.cards) : { front: laid.rows.front.cards, middle: laid.rows.middle.cards, back: laid.rows.back.cards };
      if (seat === this.me) this.rows = { front: [...rows.front], middle: [...rows.middle], back: [...rows.back] };
      else this.open.set(seat, rows);
      this.tags = this.tags.with(seat, laid.special ? { key: `th.${laid.special}`, tone: 'good' } : { key: `hand.${laid.rows.back.rank}` });
    });
  }
  /** What each row has brought this player from all the others together. */
  private gained({ last }: ThirteenView): Partial<Record<Row, number>> {
    if (!last || last.laid[this.me]!.special) return {};
    return Object.fromEntries(ROWS.map((row) => [row, last.won.reduce((sum, win) => sum + (win.row !== row ? 0 : win.seat === this.me ? win.points : win.over === this.me ? -win.points : 0), 0)]));
  }

  // --- What happens ---

  private call(key: string, tone: Call['tone'] = 'plain', seat?: number, params?: Call['params']) {
    this.tell({ call: { id: ++calls, key, tone, seat, ...(params ? { params } : {}) } });
  }
  private tag(seat: number, tag: Tag | null) {
    this.tags = this.tags.with(seat, tag);
    this.tell({ tags: this.tags });
  }
  /** Somebody slams the table before their cards. */
  private async slam(seat: number) {
    const from = seat === this.me ? { x: 0, z: 7 } : this.layout.tag(this.stepOf(seat), this.seats - 1);
    const at = { x: from.x * 0.62, z: from.z + (seat === this.me ? 0 : 5) };
    await this.looks.slam(seat, at, (power) => this.cards.jolt(at.x, at.z, power));
  }
  async play(events: ThirteenEvent[], view: ThirteenView) {
    const slammers = this.looks.slammers(events);
    this.points = pointsBefore(events, view.points);
    this.view = view;
    this.tell({ points: this.points });
    let won: Partial<Record<Row, number>> = {};
    const pays = events.flatMap((event) => (event.type === 'pay' ? [event] : []));
    for (const event of events) {
      switch (event.type) {
        case 'deal':
          await this.deal(event.round, view);
          break;
        case 'ready':
          this.tag(event.seat, { key: 'cards.ready' });
          sfx.tick();
          break;
        case 'special': {
          const rows = rowsOf(event.cards);
          if (event.seat === this.me) this.rows = rows;
          else this.open.set(event.seat, rows);
          this.arrange();
          this.tag(event.seat, { key: `th.${event.special}`, tone: 'good' });
          this.call(`th.${event.special}`, 'good', event.seat);
          sfx.win();
          if (slammers.has(event)) await this.slam(event.seat);
          await this.stage.wait(1300);
          break;
        }
        case 'row': {
          for (const { seat, hand } of event.hands) {
            if (seat === this.me) this.rows = { ...this.rows, [event.row]: [...hand.cards] };
            else this.open.set(seat, { ...this.open.get(seat), [event.row]: hand.cards });
            this.tag(seat, { key: `hand.${hand.rank}` });
          }
          this.arrange();
          sfx.card(1);
          for (const { seat } of event.hands)
            for (let i = 0; i < SIZES[event.row]; i++) {
              const piece = this.theirs.get(`${seat}.${event.row}.${i}`);
              if (piece) void this.movers.fly(piece, 300 + i * 40, 2.6);
            }
          await this.stage.wait(480);
          if (slammers.has(event)) await this.slam(slammers.get(event)!);
          const mine = event.won.reduce((sum, { seat, over, points }) => sum + (seat === this.me ? points : over === this.me ? -points : 0), 0);
          if (event.hands.some(({ seat }) => seat === this.me)) {
            won = { ...won, [event.row]: mine };
            this.tell({ won });
          }
          sfx.count(ROWS.indexOf(event.row) * 2 + (mine > 0 ? 3 : 0));
          await this.stage.wait(1050);
          break;
        }
        case 'sweep':
          this.call('th.sweep', event.seat === this.me ? 'good' : 'bad', event.seat);
          if (slammers.has(event)) await this.slam(event.seat);
          await this.stage.wait(1000);
      }
    }
    if (pays.length > 0) {
      for (const { from, to, points } of pays) {
        const [a, b] = [from, to].map((seat) => (seat === this.me ? V(0, 2, 14) : this.layout.name(this.stepOf(seat), this.seats - 1)));
        for (let i = 0; i < clamp(points * 2, 6, 26); i++) this.seeds.fly(V(a!.x + (Math.random() - 0.5) * 3, 1, a!.z + 5), V(b!.x + (Math.random() - 0.5) * 3, 1, b!.z + 5), { time: 0.55, delay: Math.random() * 0.25, high: 6 });
        this.stage.wake();
        await this.stage.wait(140);
      }
      await this.stage.wait(420);
      sfx.seeds(24, 0.4);
      this.points = [...view.points];
      this.tell({ points: this.points, paid: { id: ++calls, changes: view.last!.changes } });
      await this.stage.wait(400);
    }
    this.take(view);
    this.arrange();
    this.tell({ points: this.points, tags: this.tags, rows: this.rows });
    if (events.some(({ type }) => type === 'over')) await this.looks.party();
  }
  private async deal(round: number, view: ThirteenView) {
    const { stage } = this;
    this.rows = EMPTY_ROWS;
    this.open.clear();
    this.picked = null;
    this.tags = this.tags.map(() => null);
    this.arrange();
    this.tell({ won: {}, tags: this.tags, rows: this.rows });
    this.call('cards.roundNo', 'plain', undefined, { n: round });
    sfx.shuffle();
    await stage.wait(420);
    this.rows = rowsOf(view.hand);
    this.arrange();
    const mine = ROWS.flatMap((row) => this.rows[row]);
    mine.forEach((card, i) => {
      void stage.wait(i * 45).then(() => sfx.card(0.35));
      void this.movers.fly(this.own.get(card)!, 260 + i * 45, 3);
    });
    await stage.wait(900);
    this.tell({ rows: this.rows });
  }
  get state() {
    return { rows: this.rows, open: [...this.open] };
  }
}
