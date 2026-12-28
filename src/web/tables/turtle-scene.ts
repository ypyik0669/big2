/**
 * Old Maid with a turtle. Whoever draws has the other's hand before them, all backs, and lets a finger wander over it.
 * The one it belongs to sees that finger on their own cards, and which one it is about to take.
 */
import * as THREE from 'three';
import type { Card } from '../../engine/cards.ts';
import type { TurtleView } from '../../games/turtle/index.ts';
import { TURTLE, type TurtleEvent } from '../../games/turtle/turtle.ts';
import { CardSet, type CardPiece } from '../stage/cards.ts';
import { makeOrange } from '../stage/home.ts';
import { Movers, turned, type Place } from '../stage/movers.ts';
import { sfx } from '../stage/sfx.ts';
import { empty } from '../stage/shared.ts';
import { V, type Stage } from '../stage/stage.ts';
import { CARD } from '../stage/things.ts';
import { cardLayout, type CardLayout } from './card-layout.ts';
import type { Call, Tag } from './card-scene.ts';
import { pointsBefore } from './earlier.ts';
import { Looks } from './looks.ts';

export interface TurtleHud {
  points: number[];
  counts: number[];
  tags: (Tag | null)[];
  call: Call | null;
  paid: { id: number; changes: number[] } | null;
  /** This player's cards as they are held. */
  hand: Card[];
}
interface Held {
  piece: CardPiece;
  card: Card | null;
}
const FLAT = -Math.PI / 2;
let calls = 0;

export class TurtleScene {
  readonly looks: Looks;
  private readonly stage: Stage;
  private readonly tell: (change: Partial<TurtleHud>) => void;
  private readonly me: number;
  private readonly seats: number;
  private readonly root = new THREE.Group();
  private readonly furniture = new THREE.Group();
  private readonly cards = new CardSet(56);
  private readonly movers: Movers<CardPiece>;
  private layout: CardLayout;
  private view: TurtleView | null = null;
  private hands: Held[][];
  /** Pairs that have been laid down, in the middle of the table. */
  private heap: { piece: CardPiece; place: Place }[] = [];
  private points: number[];
  private tags: (Tag | null)[];
  /** Whose hand is held out to this player, and which of its cards their finger is on. */
  private before: number | null = null;
  private over: number | null = null;
  /** The card that is pushed up as bait, and in whose hand. */
  private bait: { seat: number; at: number } | null = null;
  /** Where somebody else's finger is on this player's cards. */
  private touched: number | null = null;

  constructor(stage: Stage, first: TurtleView, tell: (change: Partial<TurtleHud>) => void) {
    this.stage = stage;
    this.tell = tell;
    this.me = first.yourSeat;
    this.seats = first.points.length;
    this.hands = first.points.map(() => []);
    this.points = [...first.points];
    this.tags = first.points.map(() => null);
    this.layout = cardLayout(this.seats, false);
    this.looks = new Looks(stage, 'turtle', this.me);
    this.movers = new Movers(stage, () => this.cards.touch());
    this.root.add(this.cards.mesh, this.furniture);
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
    this.layout = cardLayout(this.seats, wide);
    const { table, shot } = this.layout;
    empty(this.furniture);
    const top = this.looks.makeTable(table.w, table.d);
    top.position.z = table.z;
    const orange = makeOrange(1.6);
    orange.position.set(wide ? 33 : 13.5, 0, wide ? -20 : -28);
    this.furniture.add(top, orange);
    this.stage.frame(wide ? { ...shot, table: [table.w, table.d, table.z] } : { ...shot });
    if (this.view) this.arrange(true);
  };
  private readonly step = (dt: number) => {
    const moving = this.movers.step(dt);
    if (this.cards.step(dt) || moving) this.stage.wake();
  };
  private stepOf(seat: number): number {
    return (seat - this.me + this.seats) % this.seats;
  }

  // --- Places ---

  /** Cards held like a fan: a little turned, and the middle ones highest. */
  private fan(i: number, n: number, { x, y, z, rx, s, room, bow }: { x: number; y: number; z: number; rx: number; s: number; room: number; bow: number }): Place {
    const from = i - (n - 1) / 2;
    const apart = n < 2 ? 0 : Math.min(CARD.w * s * 0.72, (room - CARD.w * s) / (n - 1));
    const lean = n < 2 ? 0 : (from / ((n - 1) / 2)) * Math.min(0.2, n * 0.024) * bow;
    // The outer ones hang lower, but only along the fan itself: every card has to lie on the one before it, or it hides what that is.
    const [along, out] = [Math.abs(lean) * 5.4, i * 0.07];
    const [cos, sin] = [Math.cos(rx), -Math.sin(rx)];
    return { x: x + from * apart, y: y - along * cos + out * sin, z: z + along * sin + out * cos, rx, rz: -lean, s };
  }
  /** `still`: where the card would be if no finger were on it and nobody had pushed it up. */
  private placeOf(seat: number, i: number, n: number, still = false): Place {
    const { wide } = this.layout;
    if (seat === this.me) {
      const place = this.fan(i, n, { x: 0, y: 3.4, z: wide ? 15.8 : 14.2, rx: wide ? -0.76 : -0.82, s: wide ? 0.9 : 0.84, room: wide ? 34 : 22, bow: 1 });
      const up = still ? 0 : this.bait?.seat === seat && this.bait.at === i ? 1.7 : this.touched === i ? 1.1 : 0;
      return up ? { ...place, y: place.y + up * 0.85, z: place.z - up * 0.7 } : place;
    }
    if (seat === this.before) {
      const place = this.fan(i, n, { x: 0, y: 3.2, z: wide ? 2.4 : 0.4, rx: wide ? -0.86 : -0.95, s: wide ? 0.86 : 0.8, room: wide ? 34 : 22, bow: 1 });
      const up = still ? 0 : (this.bait?.seat === seat && this.bait.at === i ? 1.3 : 0) + (this.over === i ? 1.6 : 0);
      return up ? { ...place, y: place.y + up * 0.9, z: place.z - up * 0.5 } : place;
    }
    const spot = this.layout.other(this.stepOf(seat), 0, 1);
    const { x: left } = this.layout.other(this.stepOf(seat), 0, 5);
    const place = this.fan(i, n, { x: spot.x, y: 0.2, z: spot.z, rx: FLAT + 0.16, s: spot.s, room: (spot.x - left) * 2 + CARD.w * spot.s, bow: 0.8 });
    const up = this.bait?.seat === seat && this.bait.at === i ? 0.9 : 0;
    return up ? { ...place, z: place.z - up } : place;
  }
  dress() {
    this.arrange();
  }
  private arrange(atOnce = false) {
    this.hands.forEach((hand, seat) =>
      hand.forEach(({ piece, card }, i) => {
        piece.card = card;
        // A card that has changed hands has the back of its new owner, or everybody could follow it.
        piece.back = this.looks.backNo(seat);
        piece.glow = (seat === this.before && this.over === i) || (seat === this.me && this.touched === i) ? 0.8 : 0;
        this.movers.send(piece, this.placeOf(seat, i, hand.length), { atOnce, back: card === null });
      }),
    );
    for (const { piece, place } of this.heap) this.movers.send(piece, place, { atOnce });
    this.cards.touch();
    this.stage.wake();
    this.tell({ counts: this.hands.map((hand) => hand.length), hand: this.hands[this.me]!.flatMap(({ card }) => (card === null ? [] : [card])) });
  }
  names(): { name: { x: number; y: number }; tag: { x: number; y: number } }[] {
    return this.tags.map((_, seat) => {
      const step = this.stepOf(seat);
      const [name, tag] = step === 0 ? [V(0, 0, 0), V(0, 0, 0)] : [this.layout.plate(step), this.layout.tag(step)].map(({ x, y, z }) => V(x, y, z));
      return { name: this.stage.toScreen(name!), tag: this.stage.toScreen(tag!) };
    });
  }
  private rect(place: Place) {
    const q = turned(place);
    const spots = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([u, v]) => this.stage.toScreen(V((u! * CARD.w * place.s) / 2, (v! * CARD.h * place.s) / 2, 0).applyQuaternion(q).add(place)));
    const [xs, ys] = [spots.map(({ x }) => x), spots.map(({ y }) => y)];
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  /**
   * Which card of the hand before this player, or of their own, is at this point of the screen.
   * Cards rise under a finger, so what counts is where they lie when nobody touches them: otherwise they would slip away from it again.
   */
  at(x: number, y: number): { seat: number; at: number } | null {
    for (const seat of [this.before, this.me]) {
      if (seat === null) continue;
      const n = this.hands[seat]!.length;
      // The one on top is the last that covers this place.
      for (let i = n - 1; i >= 0; i--) {
        const box = this.rect(this.placeOf(seat, i, n, true));
        const raised = this.bait?.seat === seat && this.bait.at === i;
        if (x >= box.x && x <= box.x + box.w && y >= box.y - (raised ? 60 : 30) && y <= box.y + box.h + 16) return { seat, at: i };
      }
    }
    return null;
  }

  // --- Fingers ---

  /** Holds this hand out to the player, or none. */
  offer(seat: number | null) {
    if (seat === this.before) return;
    this.before = seat;
    this.over = null;
    if (seat !== null) sfx.card(0.6);
    this.arrange();
  }
  /** The finger is on this card of the hand before the player. */
  reach(at: number | null) {
    if (at === this.over) return;
    this.over = at;
    if (at !== null) sfx.tick();
    this.arrange();
  }
  /** Somebody else's finger, from 0 to 1 along this player's cards. */
  feel(at: number | null) {
    const n = this.hands[this.me]!.length;
    const i = at === null ? null : Math.min(n - 1, Math.floor(at * n));
    if (i === this.touched) return;
    this.touched = i;
    if (i !== null) sfx.tick();
    this.arrange();
  }
  /** This player's cards in another order, and one of them pushed up. */
  hold(order: readonly Card[], up: number | null) {
    const mine = this.hands[this.me]!;
    const changed = order.some((card, i) => mine[i]?.card !== card);
    this.hands[this.me] = order.map((card) => mine.find((held) => held.card === card)!);
    this.bait = up === null ? null : { seat: this.me, at: up };
    sfx.card(changed ? 0.7 : 0.3);
    this.arrange();
  }

  // --- The table as it is ---

  stand(view: TurtleView) {
    this.stage.halt();
    this.looks.clear();
    this.movers.release();
    this.view = view;
    this.settle(view, true);
    this.tell({ points: this.points, tags: this.tags, call: null, paid: null });
  }
  private settle(view: TurtleView, atOnce: boolean) {
    const { counts, yourHand, points, pairs, last, turn, phase, out } = view;
    this.points = [...points];
    const wanted = counts.map((n, seat): (Card | null)[] => (seat === this.me ? yourHand : new Array<null>(n).fill(null)));
    // There are not many more pieces than cards: whatever has no place here any more goes back first. A phone that was
    // asleep may have missed a whole round.
    this.hands = this.hands.map((hand, seat) => {
      const want = wanted[seat]!;
      const keep = hand.filter(({ card }, i) => (seat === this.me ? card !== null && want.includes(card) : i < want.length));
      for (const { piece } of hand.filter((held) => !keep.includes(held))) this.drop(piece);
      return keep;
    });
    const laid = pairs.flat(2);
    if (this.heap.length !== laid.length) {
      for (const { piece } of this.heap) this.drop(piece);
      this.heap = [];
      for (const card of laid) this.lay(this.fresh(card), card);
    }
    // One's own cards keep their piece of paper, whatever place they have now.
    this.hands = wanted.map((want, seat) =>
      want.map((card, i): Held => {
        const known = card === null ? this.hands[seat]![i] : this.hands[seat]!.find((held) => held.card === card);
        return { piece: known?.piece ?? this.fresh(card), card };
      }),
    );
    if (last) {
      const turtle = this.hands[last.turtle]![0];
      if (turtle) turtle.card = TURTLE;
    }
    this.bait = view.up === null || view.from === null ? null : { seat: view.from, at: view.up };
    this.touched = null;
    this.before = phase === 'draw' && turn === this.me ? view.from : null;
    this.over = null;
    this.tags = points.map((_, seat) => (last?.turtle === seat ? { key: 'tt.turtle', tone: 'bad' } : out.includes(seat) ? { key: 'tt.place', params: { n: out.indexOf(seat) + 1 }, tone: 'good' } : null));
    this.arrange(atOnce);
  }
  private fresh(card: Card | null): CardPiece {
    const piece = this.cards.take(card);
    this.movers.put(piece, { ...this.layout.pack, x: 0 }, true);
    return piece;
  }
  private drop(piece: CardPiece) {
    this.movers.forget(piece);
    this.cards.put(piece);
  }
  /** Onto the heap of pairs, anyhow. */
  private lay(piece: CardPiece, card: Card) {
    piece.card = card;
    piece.glow = 0;
    const { pack, wide } = this.layout;
    const [a, r] = [Math.random() * 7, Math.sqrt(Math.random())];
    this.heap.push({ piece, place: { x: Math.cos(a) * r * (wide ? 7 : 3.6), y: 0.05 + this.heap.length * 0.035, z: pack.z - 2 + Math.sin(a) * r * 2.4, rx: FLAT, rz: (Math.random() - 0.5) * 2.4, s: wide ? 0.5 : 0.42 } });
  }

  // --- What happens ---

  private call(key: string, tone: Call['tone'] = 'plain', seat?: number, params?: Call['params']) {
    this.tell({ call: { id: ++calls, key, tone, seat, ...(params ? { params } : {}) } });
  }
  private change(seat: number, change: number) {
    this.points = this.points.with(seat, this.points[seat]! + change);
    this.tell({ points: this.points, paid: { id: ++calls, changes: this.points.map((_, other) => (other === seat ? change : 0)) } });
  }
  async play(events: TurtleEvent[], view: TurtleView) {
    const slammers = this.looks.slammers(events);
    this.points = pointsBefore(events, view.points);
    this.view = view;
    this.tell({ points: this.points });
    for (const event of events) {
      switch (event.type) {
        case 'deal':
          await this.deal(event, view);
          break;
        case 'hold':
          await this.heldOut(event);
          break;
        case 'draw':
          await this.draw(event, view);
          break;
        case 'pair':
          await this.pair(event.seat, event.cards);
          break;
        case 'out':
          this.tags = this.tags.with(event.seat, { key: 'tt.place', params: { n: event.place + 1 }, tone: 'good' });
          this.tell({ tags: this.tags });
          this.call(event.seat === this.me ? 'tt.youOut' : 'tt.out', 'good', event.seat);
          this.change(event.seat, event.change);
          sfx.win();
          if (slammers.has(event)) {
            const from = event.seat === this.me ? { x: 0, z: 11 } : this.layout.other(this.stepOf(event.seat), 0, 1);
            const at = { x: from.x * 0.3, z: from.z + (this.layout.pack.z - from.z) * 0.7 };
            await this.looks.slam(event.seat, at, (power) => this.cards.jolt(at.x, at.z, power));
          }
          await this.stage.wait(700);
          break;
        case 'turtle':
          await this.caught(event.seat, event.change);
          break;
      }
    }
    this.settle(view, false);
    this.tell({ points: this.points, tags: this.tags });
    if (events.some(({ type }) => type === 'over')) await this.looks.party();
  }
  private async deal({ round, counts, pairs }: Extract<TurtleEvent, { type: 'deal' }>, view: TurtleView) {
    const { stage, cards, movers, me } = this;
    for (const { piece } of [...this.hands.flat(), ...this.heap]) this.drop(piece);
    movers.clear();
    cards.clear();
    this.heap = [];
    this.bait = this.before = this.over = this.touched = null;
    this.tags = this.tags.map(() => null);
    this.tell({ tags: this.tags });
    this.call('cards.roundNo', 'plain', undefined, { n: round });
    sfx.shuffle();
    const mine = [...view.yourHand, ...pairs[me]!.flat()].sort(() => Math.random() - 0.5);
    this.hands = counts.map((n, seat) => Array.from({ length: n }, (_, i) => ({ piece: this.fresh(null), card: seat === me ? mine[i]! : null })));
    this.arrange();
    const all = this.hands.flat();
    all.forEach(({ piece }, i) => void movers.fly(piece, 320 + i * 9, 3));
    for (let i = 0; i < 9; i++) void stage.wait(i * 70).then(() => sfx.card(0.35));
    await stage.wait(1000);
    // Everybody lays their pairs down.
    for (let seat = 0; seat < this.seats; seat++) {
      for (const pair of pairs[seat]!) {
        for (const card of pair) {
          const hand = this.hands[seat]!;
          const at = seat === me ? hand.findIndex((held) => held.card === card) : hand.length - 1;
          const [held] = hand.splice(at, 1);
          if (held) this.lay(held.piece, card);
        }
      }
    }
    this.arrange();
    for (const { piece } of this.heap) void movers.fly(piece, 380 + Math.random() * 260, 3.4);
    sfx.card(0.8);
    this.call('tt.pairsDown', 'plain');
    await stage.wait(900);
  }
  private async heldOut({ seat, mixed, up }: Extract<TurtleEvent, { type: 'hold' }>) {
    if (seat !== this.me && mixed) {
      const hand = this.hands[seat]!;
      this.hands[seat] = [...hand].sort(() => Math.random() - 0.5);
      sfx.card(0.5);
    }
    this.bait = up === null ? null : { seat, at: up };
    this.arrange();
    await this.stage.wait(160);
  }
  private async draw({ seat, from, at }: Extract<TurtleEvent, { type: 'draw' }>, view: TurtleView) {
    const { stage, movers, me } = this;
    const [held] = this.hands[from]!.splice(at, 1);
    this.bait = this.touched = this.over = null;
    this.before = null;
    if (!held) return;
    const card = seat === me || from === me ? view.drawn : null;
    if (seat === me && card !== null) {
      // Held up before the eyes first.
      held.card = card;
      held.piece.card = card;
      this.hands[me]!.push(held);
      this.arrange();
      const show: Place = { x: 0, y: 7.5, z: 6, rx: -0.86, s: 1.15 };
      movers.send(held.piece, show);
      await movers.fly(held.piece, 380, 1.5);
      if (card === TURTLE) {
        this.call('tt.gotTurtle', 'bad', me);
        sfx.post();
        stage.shake(1.2, 420);
        await stage.wait(750);
      } else await stage.wait(230);
      this.arrange();
      await movers.fly(held.piece, 240, 1);
      return;
    }
    if (from === me && card === TURTLE) {
      this.call('tt.turtleGone', 'good');
      sfx.goal();
    }
    this.hands[seat]!.push({ piece: held.piece, card: null });
    sfx.card(0.6);
    this.arrange();
    await movers.fly(held.piece, 420, 3.2);
  }
  private async pair(seat: number, cards: readonly Card[]) {
    const hand = this.hands[seat]!;
    const laid: CardPiece[] = [];
    for (const card of cards) {
      const known = hand.findIndex((held) => held.card === card);
      const [held] = hand.splice(known >= 0 ? known : hand.length - 1, 1);
      if (!held) continue;
      this.lay(held.piece, card);
      laid.push(held.piece);
    }
    this.arrange();
    sfx.count(seat === this.me ? 6 : 2);
    await Promise.all(laid.map((piece) => this.movers.fly(piece, 360, 3.4)));
    sfx.card(0.8);
    await this.stage.wait(120);
  }
  private async caught(seat: number, change: number) {
    const [held] = this.hands[seat]!;
    if (held) {
      held.card = TURTLE;
      this.arrange();
      this.movers.send(held.piece, { x: 0, y: 7, z: 3, rx: -0.86, s: 1.5 });
      await this.movers.fly(held.piece, 520, 4);
    }
    this.call(seat === this.me ? 'tt.youTurtle' : 'tt.hasTurtle', seat === this.me ? 'bad' : 'good', seat);
    sfx.post();
    this.stage.shake(1.6, 520);
    this.tags = this.tags.with(seat, { key: 'tt.turtle', tone: 'bad' });
    this.tell({ tags: this.tags });
    this.change(seat, change);
    await this.stage.wait(1500);
  }
  get state() {
    return { hands: this.hands.map((hand) => hand.map(({ card }) => card)), before: this.before };
  }
}
