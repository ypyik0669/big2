/**
 * A table for games of a few cards each. The last card this player gets is not simply shown: it lies face down before
 * them, and a finger peels it up from the edge as slowly as they like, 眯牌.
 */
import * as THREE from 'three';
import type { Card } from '../../engine/cards.ts';
import type { GameId } from '../../games/game.ts';
import { CardSet, PeelCard, type CardPiece } from '../stage/cards.ts';
import { makeOrange } from '../stage/home.ts';
import { between } from '../stage/movers.ts';
import { sfx } from '../stage/sfx.ts';
import { discard, empty } from '../stage/shared.ts';
import { clamp, ease, lerp, V, type Stage } from '../stage/stage.ts';
import { CARD, Heap, Seeds } from '../stage/things.ts';
import { cardLayout, type CardLayout, type Spot } from './card-layout.ts';
import { pointsBefore } from './earlier.ts';
import { Looks } from './looks.ts';

/** A few words on somebody's name plate. */
export interface Tag {
  key: string;
  params?: Record<string, string | number>;
  tone?: 'good' | 'bad' | 'plain';
}
export interface Call {
  id: number;
  key: string;
  tone: 'good' | 'bad' | 'plain';
  seat?: number | undefined;
  params?: Record<string, string | number>;
}
export interface CardHud {
  points: number[];
  tags: (Tag | null)[];
  call: Call | null;
  paid: { id: number; changes: number[] } | null;
  /** A card lies face down before this player, to be turned up. */
  peeling: boolean;
  /** What lies in the middle, if the game has something like that. */
  pot: number;
}
/** What lies on the table. Null: face down. */
export interface Lying {
  hands: (Card | null)[][];
  middle: Card[];
  pot?: number;
}
/** What the scene has to know of a game. */
export interface CardGame<V, E> {
  lying(view: V): Lying;
  points(view: V): number[];
  tags(view: V): (Tag | null)[];
  /** Shows what has happened. Afterwards everything is put as `view` says. */
  play(events: readonly E[], view: V, scene: CardScene<V, E>): Promise<void>;
  /** Hands of five that are read as three and two have a gap between them. */
  gap?: number;
}

let calls = 0;
const turnOf = new THREE.Euler();
/** Left alone, a card turns up by itself after this long. */
const TURNS_BY_ITSELF_MS = 1150;
/**
 * And after this long whatever a finger does with it: the others wait, and the buttons and the clock of whoever holds it
 * only come once it has been turned.
 */
const TURNS_AT_LAST_MS = 4000;
/** Peeled this far, it is turned over for good. In widths of the card. */
const ENOUGH = 1.2;

export class CardScene<V, E> {
  readonly stage: Stage;
  readonly me: number;
  readonly seats: number;
  readonly looks: Looks;
  /** Whether the last card comes face down. */
  peels = true;
  private readonly game: CardGame<V, E>;
  private readonly tell: (change: Partial<CardHud>) => void;
  private readonly root = new THREE.Group();
  private readonly cards = new CardSet(64);
  private readonly seeds = new Seeds(260);
  private readonly heap = new Heap(140, 3, 1.5);
  private readonly furniture = new THREE.Group();
  private layout: CardLayout;
  private view: V | null = null;

  private hands: { piece: CardPiece; card: Card | null }[][];
  private middle: { piece: CardPiece; card: Card | null }[] = [];
  private readonly goals = new Map<CardPiece, { spot: Spot; q: THREE.Quaternion; up: boolean }>();
  private readonly held = new Set<CardPiece>();
  private lifted = new Set<Card>();
  private lit = new Set<number>();
  private points: number[] = [];
  private pot = 0;
  private tags: (Tag | null)[];
  private peeling: { card: PeelCard; what: Card; held: { x: number; y: number } | null; from: { x: number; y: number }; at: { x: number; y: number }; since: number; arrived: number; flying: boolean; turning: boolean; reaching: { x: number; y: number } | null; done: () => void } | null = null;
  private creaked = 0;
  /** What of all that has just happened is worth a slam, and whose. */
  private slammers = new Map<unknown, number>();

  constructor(stage: Stage, { id, seats, me }: { id: GameId; seats: number; me: number }, game: CardGame<V, E>, tell: (change: Partial<CardHud>) => void) {
    this.stage = stage;
    this.seats = seats;
    this.me = me;
    this.game = game;
    this.tell = tell;
    this.looks = new Looks(stage, id, me);
    this.hands = Array.from({ length: seats }, () => []);
    this.tags = this.hands.map(() => null);
    this.layout = cardLayout(seats, false);
    this.root.add(this.cards.mesh, this.seeds.mesh, this.heap.mesh, this.furniture);
    stage.scene.add(this.root);
    this.fit();
    stage.onView.add(this.fit);
    stage.frames.add(this.step);
  }
  dispose() {
    this.looks.dispose();
    this.peeling?.card.dispose();
    this.stage.frames.delete(this.step);
    this.stage.onView.delete(this.fit);
    this.stage.scene.remove(this.root);
  }
  private readonly fit = () => {
    const { clientWidth: w, clientHeight: h } = this.stage.canvas;
    const wide = w > h * 1.15;
    if (wide === this.layout.wide && this.furniture.children.length > 0) return;
    this.layout = cardLayout(this.seats, wide);
    const { table, shot, pack } = this.layout;
    empty(this.furniture);
    const top = this.looks.makeTable(table.w, table.d);
    top.position.z = table.z;
    const orange = makeOrange(1.6);
    orange.position.set(wide ? 33 : 13.5, 0, wide ? -20 : -28);
    this.furniture.add(top, orange);
    this.heap.mesh.position.set(0, 0, pack.z - 5.6);
    this.stage.frame(wide ? { ...shot, table: [table.w, table.d, table.z] } : { ...shot });
    if (this.view) this.arrange(true);
  };

  // --- Places ---

  private stepOf(seat: number): number {
    return (seat - this.me + this.seats) % this.seats;
  }
  private spotOf(seat: number, i: number, n: number): Spot {
    const step = this.stepOf(seat);
    const spot = step === 0 ? this.layout.own(i, n) : this.layout.other(step, i, n);
    const { gap } = this.game;
    if (!gap || n <= gap || this.hands[seat]!.some(({ card }) => card === null) || !this.apart) return spot;
    return { ...spot, x: spot.x + (i >= gap ? 1 : -1) * CARD.w * spot.s * 0.13 };
  }
  /** The hands lie as they are read, three and two. */
  private apart = false;
  /** Somewhere before this seat: where its points come from and go to. */
  private heart(seat: number): THREE.Vector3 {
    const spot = this.spotOf(seat, 0, 1);
    return V(spot.x, spot.y + 1, spot.z);
  }
  /** Where names and tags are written, by seat. This player's own have their place at the foot of the screen. */
  plates(): { name: { x: number; y: number }; tag: { x: number; y: number } }[] {
    const { layout, stage } = this;
    return this.hands.map((_, seat) => {
      const step = this.stepOf(seat);
      if (step === 0) return { name: { x: 0, y: 0 }, tag: { x: 0, y: 0 } };
      const [name, tag] = [layout.plate(step), layout.tag(step)];
      return { name: stage.toScreen(V(name.x, name.y, name.z)), tag: stage.toScreen(V(tag.x, tag.y, tag.z)) };
    });
  }
  potAt(): { x: number; y: number } {
    const { x, y, z } = this.heap.mesh.position;
    return this.stage.toScreen(V(x, y, z + 1));
  }
  /** This player's own cards on the screen, for fingers. */
  own(): { card: Card; x: number; y: number; w: number; h: number }[] {
    const mine = this.hands[this.me]!;
    return mine.flatMap(({ card }, i) => (card === null ? [] : [{ card, ...this.rect(this.spotOf(this.me, i, mine.length)) }]));
  }
  private rect(spot: Spot) {
    const corners = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([u, v]) => this.stage.toScreen(this.onCard(spot, (u! * CARD.w) / 2, (v! * CARD.h) / 2)));
    const [xs, ys] = [corners.map(({ x }) => x), corners.map(({ y }) => y)];
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  private onCard({ x, y, z, rx, s }: Spot, u: number, v: number): THREE.Vector3 {
    return V(u * s, v * s, 0).applyQuaternion(new THREE.Quaternion().setFromEuler(turnOf.set(rx, 0, 0))).add({ x, y, z });
  }

  // --- Everything in its place ---

  dress() {
    this.arrange();
  }
  private arrange(atOnce = false) {
    this.hands.forEach((hand, seat) => hand.forEach(({ piece }) => (piece.back = this.looks.backNo(seat))));
    this.hands.forEach((hand, seat) => hand.forEach(({ piece, card }, i) => this.goal(piece, this.raised(this.spotOf(seat, i, hand.length), seat, card), card, atOnce, this.lit.has(seat) ? 0.7 : 0)));
    this.middle.forEach(({ piece, card }, i) => this.goal(piece, this.layout.middle(i, Math.max(5, this.middle.length)), card, atOnce));
    this.cards.touch();
    this.stage.wake();
  }
  private raised(spot: Spot, seat: number, card: Card | null): Spot {
    if (seat !== this.me || card === null || !this.lifted.has(card)) return spot;
    return { ...spot, y: spot.y + 1.5, z: spot.z - 1.3 };
  }
  private goal(piece: CardPiece, spot: Spot, card: Card | null, atOnce: boolean, glow = 0) {
    // What nobody knows lies face down.
    const up = card !== null;
    const q = new THREE.Quaternion().setFromEuler(turnOf.set(spot.rx, 0, 0));
    if (!up) q.multiply(new THREE.Quaternion().setFromEuler(turnOf.set(0, Math.PI, 0)));
    piece.card = card;
    piece.glow = glow;
    this.goals.set(piece, { spot, q, up });
    if (atOnce && !this.held.has(piece)) this.put(piece, spot, q);
  }
  private put(piece: CardPiece, { x, y, z, s }: Spot, q: THREE.Quaternion) {
    piece.p.set(x, y, z);
    piece.q.copy(q);
    piece.scale = s;
  }
  private drop(piece: CardPiece) {
    this.goals.delete(piece);
    this.held.delete(piece);
    this.cards.put(piece);
  }
  private async fly(piece: CardPiece, ms: number, high = 2) {
    const { held, goals, cards } = this;
    held.add(piece);
    const from = { p: piece.p.clone(), q: piece.q.clone(), s: piece.scale };
    await this.stage.tween(
      ms,
      (t) => {
        const goal = goals.get(piece);
        if (!goal) return;
        piece.p.lerpVectors(from.p, goal.spot, t);
        piece.p.y += Math.sin(clamp(t, 0, 1) * Math.PI) * high;
        piece.q.slerpQuaternions(from.q, goal.q, t);
        piece.scale = lerp(from.s, goal.spot.s, t);
        cards.touch();
      },
      ease.out,
    );
    held.delete(piece);
  }

  private readonly step = (dt: number) => {
    const near = 1 - Math.exp(-dt * 14);
    let moving = false;
    for (const [piece, { spot, q }] of this.goals) {
      if (this.held.has(piece)) continue;
      const far = Math.abs(piece.p.x - spot.x) + Math.abs(piece.p.y - spot.y) + Math.abs(piece.p.z - spot.z) + Math.abs(piece.scale - spot.s) + between(piece.q, q);
      if (far === 0) continue;
      moving = true;
      if (far < 0.005) this.put(piece, spot, q);
      else {
        piece.p.lerp(spot as unknown as THREE.Vector3, near);
        piece.q.slerp(q, near);
        piece.scale += (spot.s - piece.scale) * near;
      }
    }
    if (moving) this.cards.touch();
    const seeds = this.seeds.step(dt);
    this.stepPeel(dt);
    if (this.cards.step(dt) || moving || seeds) this.stage.wake();
  };

  // --- The table as it is ---

  /**
   * A card that is turned up slowly is drawn in a way of its own, and working that out holds up the picture for a
   * moment: better when the table is put up than when the first card comes, of all moments.
   */
  private rehearsePeel() {
    if (this.rehearsed || !this.peels) return;
    this.rehearsed = true;
    const card = new PeelCard(0 as Card, this.looks.back(this.me));
    card.bend({ x: 0, y: 0 }, { x: 0, y: 0 });
    void this.stage.prepare([card.body]).then(() => discard(card.body, { paints: false }));
  }
  private rehearsed = false;
  stand(view: V) {
    this.stage.halt();
    this.looks.clear();
    this.held.clear();
    this.endPeel();
    this.rehearsePeel();
    this.seeds.clear();
    // What a round that was broken off had lit or laid apart is not so any more.
    this.apart = false;
    this.lit.clear();
    this.view = view;
    this.lay(view, true);
    // Broken off in the middle of it, a card on its way from one hand to another belongs to nobody.
    const mine = new Set([...this.hands.flat(), ...this.middle].map(({ piece }) => piece));
    for (const piece of this.cards.all) if (piece.on && !mine.has(piece)) this.drop(piece);
    this.tell({ points: this.points, tags: this.tags, pot: this.pot, call: null, paid: null, peeling: false });
  }
  /** Puts everything as the view says. */
  private lay(view: V, atOnce: boolean) {
    const { hands, middle, pot = 0 } = this.game.lying(view);
    hands.forEach((hand, seat) => this.match(this.hands[seat]!, hand));
    this.match(this.middle, middle);
    this.points = [...this.game.points(view)];
    this.tags = this.game.tags(view);
    this.pot = pot;
    this.heap.set(pot * 0.7);
    this.arrange(atOnce);
  }
  private match(have: { piece: CardPiece; card: Card | null }[], want: readonly (Card | null)[]) {
    while (have.length > want.length) this.drop(have.pop()!.piece);
    want.forEach((card, i) => {
      if (have[i]) have[i].card = card;
      else {
        const piece = this.cards.take(card);
        this.fromPack(piece);
        have.push({ piece, card });
      }
    });
  }
  private fromPack(piece: CardPiece) {
    this.put(piece, this.layout.pack, new THREE.Quaternion().setFromEuler(turnOf.set(this.layout.pack.rx, Math.PI, 0)));
    piece.q.setFromEuler(turnOf.set(Math.PI / 2, 0, 0));
  }

  async play(events: E[], view: V) {
    // Worked out every time: the first update may come in the middle of a game, and the next session starts from nothing again.
    this.points = pointsBefore(events, this.game.points(view));
    this.tell({ points: this.points });
    this.view = view;
    this.lifted.clear();
    this.lit.clear();
    this.slammers = this.looks.slammers(events);
    this.rehearsePeel();
    await this.game.play(events, view, this);
    this.lay(view, false);
    this.tell({ points: this.points, tags: this.tags, pot: this.pot });
  }

  // --- What a game can have happen ---

  wait(ms: number): Promise<void> {
    return this.stage.wait(ms);
  }
  call(key: string, tone: Call['tone'] = 'plain', seat?: number, params?: Call['params']) {
    this.tell({ call: { id: ++calls, key, tone, seat, ...(params ? { params } : {}) } });
  }
  tag(seat: number, tag: Tag | null) {
    this.tags = this.tags.map((now, i) => (i === seat ? tag : now));
    this.tell({ tags: this.tags });
  }
  /** `then` happens now, and if this is worth a slam, at the moment it comes down. */
  async slammed(event: unknown, then: () => unknown = () => {}) {
    const seat = this.slammers.get(event);
    let done: unknown = null;
    let came = false;
    const come = () => {
      if (!came) done = then();
      came = true;
    };
    if (seat !== undefined) {
      // Between whoever it was and the middle, so that nothing hides their cards.
      const from = this.heart(seat);
      const at = { x: from.x * 0.3, z: lerp(from.z, this.layout.pack.z, 0.7) };
      await this.looks.slam(seat, at, (power) => {
        this.cards.jolt(at.x, at.z, power);
        come();
      });
    }
    come();
    await done;
  }
  /** The session is over. */
  over(): Promise<void> {
    return this.looks.party();
  }
  /** Clears the table for the next round. */
  async sweep() {
    const { pack } = this.layout;
    const pieces = [...this.hands.flat(), ...this.middle].map(({ piece }) => piece);
    this.apart = false;
    this.lifted.clear();
    this.lit.clear();
    this.tags = this.tags.map(() => null);
    this.tell({ tags: this.tags });
    if (pieces.length > 0) {
      sfx.card(0.5);
      const from = pieces.map((piece) => ({ p: piece.p.clone(), s: piece.scale }));
      for (const piece of pieces) this.held.add(piece);
      await this.stage.tween(
        230,
        (t) => {
          pieces.forEach((piece, i) => {
            piece.p.lerpVectors(from[i]!.p, V(pack.x, pack.y, pack.z), t);
            // Smaller as they go, most of it at the end. By how far they have come, not by how many pictures have been drawn.
            piece.scale = lerp(from[i]!.s, 0.3, 1 - Math.exp(-1.87 * t ** (4 / 3)));
          });
          this.cards.touch();
        },
        ease.in,
      );
    }
    for (const piece of pieces) this.drop(piece);
    this.hands = this.hands.map(() => []);
    this.middle = [];
  }
  /** Deals so many cards to each of these seats. `faces`: what this player can see of them. */
  async deal(order: readonly number[], each: number, faces: (seat: number) => readonly (Card | null)[], { peelLast = false } = {}) {
    sfx.shuffle();
    await this.wait(260);
    const gap = Math.min(85, 900 / (order.length * each));
    const peel = peelLast && this.peels && order.includes(this.me);
    let last: Promise<void> = Promise.resolve();
    for (let round = 0; round < each; round++)
      for (const seat of order) {
        if (peel && seat === this.me && round === each - 1) continue;
        last = this.give(seat, faces(seat)[round] ?? null);
        await this.wait(gap);
      }
    await last;
    if (peel) await this.peel(faces(this.me)[each - 1]!);
  }
  /** One more card for a seat, or for the middle. */
  give(seat: number | 'middle', card: Card | null): Promise<void> {
    const hand = seat === 'middle' ? this.middle : this.hands[seat]!;
    const piece = this.cards.take(card);
    this.fromPack(piece);
    hand.push({ piece, card });
    this.arrange();
    sfx.card(0.45);
    return this.fly(piece, 270, 2.4);
  }
  /** Turns somebody's cards up, in this order. */
  async show(seat: number, cards: readonly Card[], { apart = false } = {}) {
    const hand = this.hands[seat]!;
    const before = hand.map(({ card }) => card);
    if (apart) this.apart = true;
    if (cards.every((card, i) => before[i] === card)) return this.arrange();
    // Those that were open already keep their piece of paper, wherever they come to lie now.
    const pieces = cards.map((card) => hand.find((one) => one.card === card)?.piece);
    const rest = hand.filter(({ piece }) => !pieces.includes(piece)).map(({ piece }) => piece);
    this.hands[seat] = cards.map((card, i) => ({ card, piece: pieces[i] ?? rest.shift() ?? this.cards.take(card) }));
    this.arrange();
    sfx.card(0.8);
    await Promise.all(this.hands[seat]!.map(({ piece }, i) => (pieces[i] ? undefined : this.fly(piece, 300 + i * 40, 3.2))));
  }
  /** Points go from one to the other. Null: from nobody. */
  async pay(from: number | 'pot' | null, to: number | 'pot', points: number, { quick = false } = {}) {
    if (points <= 0) return;
    const changes = this.points.map((_, seat) => (seat === to ? points : 0) - (seat === from ? points : 0));
    const [a, b] = [from, to].map((place) => (place === 'pot' ? V(this.heap.mesh.position.x, 1.5, this.heap.mesh.position.z) : place === null ? V(0, 12, -20) : this.heart(place)));
    const count = clamp(Math.round(points * (quick ? 0.4 : 0.8)) + 4, 5, 34);
    for (let i = 0; i < count; i++) this.seeds.fly(a!.clone().add(V((Math.random() - 0.5) * 2, 0, (Math.random() - 0.5) * 2)), b!.clone().add(V((Math.random() - 0.5) * 2, 0, (Math.random() - 0.5) * 2)), { time: 0.45 + Math.random() * 0.2, delay: Math.random() * 0.2, high: 6 });
    this.stage.wake();
    await this.wait(quick ? 160 : 380);
    sfx.seeds(count, 0.35);
    this.points = this.points.map((held, seat) => held + changes[seat]!);
    if (from === 'pot') this.pot -= points;
    if (to === 'pot') this.pot += points;
    this.heap.set(this.pot * 0.7);
    this.tell({ points: this.points, pot: this.pot, ...(quick || from === 'pot' || to === 'pot' ? {} : { paid: { id: ++calls, changes } }) });
  }
  /** Says what a whole round has changed for everybody. */
  sum(changes: readonly number[]) {
    this.tell({ paid: { id: ++calls, changes: [...changes] } });
  }
  setPoints(points: readonly number[]) {
    this.points = [...points];
    this.tell({ points: this.points });
  }

  // --- This player's own cards ---

  /** Holds these cards a little higher. */
  lift(cards: readonly Card[]) {
    this.lifted = new Set(cards);
    this.arrange();
  }
  /** Lights the cards of these seats: something can be done with them. */
  light(seats: readonly number[]) {
    this.lit = new Set(seats);
    this.arrange();
  }

  // --- Peeling a card up ---

  /** A new card for this player. It lies face down until they have turned it up, or not touched it for a while. */
  async peel(what: Card) {
    if (!this.peels) return void (await this.give(this.me, what));
    const { stage, layout } = this;
    const card = new PeelCard(what, this.looks.back(this.me));
    card.bend({ x: 0, y: 0 }, { x: 0, y: 0 });
    this.root.add(card.body);
    const { body } = card;
    const { pack, peel } = layout;
    let done = () => {};
    const turned = new Promise<void>((resolve) => (done = resolve));
    this.peeling = { card, what, held: null, from: { x: 0, y: 0 }, at: { x: 0, y: 0 }, since: 0, arrived: 0, flying: true, turning: false, reaching: null, done };
    this.creaked = 0;
    body.visible = true;
    sfx.card(0.5);
    await stage.tween(
      330,
      (t) => {
        body.position.lerpVectors(pack, peel, t);
        body.position.y += Math.sin(t * Math.PI) * 3;
        body.rotation.x = lerp(pack.rx, peel.rx, t);
        body.scale.setScalar(lerp(pack.s, peel.s, t));
      },
      ease.out,
    );
    const now = this.peeling;
    if (now?.card === card) {
      now.flying = false;
      now.arrived = performance.now();
      this.tell({ peeling: true });
      // A finger may have been waiting for it.
      if (now.reaching) this.down(now.reaching.x, now.reaching.y);
    }
    await turned;
  }
  /** The card that lies face down before this player already is what they turn up now. */
  async peelLast(what: Card) {
    if (!this.peels) return void (await this.show(this.me, [...this.hands[this.me]!.flatMap(({ card }) => (card === null ? [] : [card])), what]));
    const hidden = this.hands[this.me]!.pop();
    if (hidden) this.drop(hidden.piece);
    this.arrange();
    await this.peel(what);
  }
  /** Lays somebody's cards away. */
  async fold(seat: number) {
    const hand = this.hands[seat]!;
    this.hands[seat] = [];
    const { pack } = this.layout;
    for (const { piece } of hand) this.goal(piece, { ...pack, s: 0.3 }, null, false);
    await Promise.all(hand.map(({ piece }) => this.fly(piece, 260, 1.4)));
    for (const { piece } of hand) this.drop(piece);
    this.cards.touch();
  }
  private stepPeel(dt: number) {
    const now = this.peeling;
    if (!now || now.flying || now.turning) return;
    this.stage.wake();
    // By the clock on the wall: a phone that was put away for a while has had its time.
    if (performance.now() - now.arrived > TURNS_AT_LAST_MS) return void this.turnUp();
    if (now.held) return;
    // Let go: it falls flat again.
    if (Math.hypot(now.at.x - now.from.x, now.at.y - now.from.y) > 0.02) {
      const back = 1 - Math.exp(-dt * 11);
      now.at = { x: lerp(now.at.x, now.from.x, back), y: lerp(now.at.y, now.from.y, back) };
      now.card.bend(now.from, now.at);
    }
    now.since += dt * 1000;
    if (now.since > TURNS_BY_ITSELF_MS) void this.turnUp();
  }
  /** Where on the card, in centimetres from its middle, a point of the screen is. */
  private onPeel(x: number, y: number): { x: number; y: number } {
    const { peel } = this.layout;
    const [a, b, c] = [[-1, 1], [1, 1], [-1, -1]].map(([u, v]) => this.stage.toScreen(this.onCard(peel, (u! * CARD.w) / 2, (v! * CARD.h) / 2))) as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
    const [ux, uy, vx, vy] = [b.x - a.x, b.y - a.y, c.x - a.x, c.y - a.y];
    const det = ux * vy - uy * vx;
    const [dx, dy] = [x - a.x, y - a.y];
    return { x: ((dx * vy - dy * vx) / det - 0.5) * CARD.w, y: (0.5 - (ux * dy - uy * dx) / det) * CARD.h };
  }
  /** A finger takes hold of the edge that is nearest to it. */
  down(x: number, y: number): boolean {
    const now = this.peeling;
    if (!now || now.turning) return false;
    if (now.flying) {
      now.reaching = { x, y };
      return true;
    }
    const at = this.onPeel(x, y);
    const [w, h] = [CARD.w / 2, CARD.h / 2];
    if (Math.abs(at.x) > w * 1.9 || Math.abs(at.y) > h * 1.6) return false;
    const [u, v] = [clamp(at.x / w, -1, 1), clamp(at.y / h, -1, 1)];
    // Near a corner it is the corner, and otherwise the middle of the nearer side.
    const corner = Math.abs(u) > 0.45 && Math.abs(v) > 0.45;
    const side = Math.abs(u) >= Math.abs(v);
    now.from = { x: corner || side ? Math.sign(u || 1) * w : u * w, y: corner || !side ? Math.sign(v || -1) * h : v * h };
    now.held = at;
    now.at = { ...now.from };
    now.since = 0;
    return true;
  }
  move(x: number, y: number) {
    const now = this.peeling;
    if (now?.flying) now.reaching = { x, y };
    if (!now?.held || now.turning) return;
    const at = this.onPeel(x, y);
    // Only inwards: pulled away from the card, paper does not bend.
    // A little ahead of the finger, or it would have to go farther than the card is wide.
    let [dx, dy] = [(at.x - now.held.x) * 1.3, (at.y - now.held.y) * 1.3];
    if (now.from.x > 0 ? dx > 0 : dx < 0) dx = 0;
    if (Math.abs(now.from.y) > CARD.h * 0.49) {
      if (now.from.y > 0 ? dy > 0 : dy < 0) dy = 0;
    } else dy *= 0.35;
    now.at = { x: now.from.x + dx, y: now.from.y + dy };
    now.card.bend(now.from, now.at);
    const far = Math.hypot(dx, dy) / CARD.w;
    if (Math.abs(far - this.creaked) > 0.09) {
      this.creaked = far;
      sfx.peel(far);
    }
    if (far > ENOUGH) void this.turnUp();
    this.stage.wake();
  }
  up(tapped: boolean) {
    const now = this.peeling;
    if (now) now.reaching = null;
    if (!now?.held) return;
    now.held = null;
    now.since = 250;
    const far = Math.hypot(now.at.x - now.from.x, now.at.y - now.from.y) / CARD.w;
    if (tapped || far > ENOUGH * 0.7) void this.turnUp();
  }
  /** Over it goes, and beside the others. */
  async turnUp() {
    const now = this.peeling;
    if (!now || now.turning) return;
    now.turning = true;
    now.held = null;
    this.tell({ peeling: false });
    const { stage } = this;
    const { card, what } = now;
    const far = Math.hypot(now.at.x - now.from.x, now.at.y - now.from.y);
    // From where it is, or from the right-hand side if nobody has touched it.
    if (far < 0.05) now.from = { x: CARD.w / 2, y: 0 };
    const start = far < 0.05 ? { ...now.from } : { ...now.at };
    const [dx, dy] = far < 0.05 ? [-1, 0] : [(now.at.x - now.from.x) / far, (now.at.y - now.from.y) / far];
    const reach = 2 * (Math.abs(dx) * CARD.w + Math.abs(dy) * CARD.h) + 3;
    const end = { x: now.from.x + dx * reach, y: now.from.y + dy * reach };
    card.print(what);
    sfx.card(0.7);
    const { peel } = this.layout;
    const base = { ...now.from };
    await stage.tween(
      280,
      (t) => {
        const at = { x: lerp(start.x, end.x, t), y: lerp(start.y, end.y, t) };
        card.bend(base, at);
        // It goes over where it lies, instead of beside it.
        const { x, y } = card.middle(base, at);
        card.body.position.copy(this.onCard(peel, -x * t, -y * t));
      },
      ease.out,
    );
    if (this.peeling !== now) return;
    this.root.remove(card.body);
    card.dispose();
    const piece = this.cards.take(what);
    piece.back = this.looks.backNo(this.me);
    this.put(piece, { ...peel, y: peel.y + 0.3 }, new THREE.Quaternion().setFromEuler(turnOf.set(peel.rx, 0, 0)));
    this.hands[this.me]!.push({ piece, card: what });
    this.arrange();
    const { done } = now;
    this.peeling = null;
    await stage.wait(120);
    done();
  }
  private endPeel() {
    const now = this.peeling;
    if (!now) return;
    this.peeling = null;
    this.root.remove(now.card.body);
    now.card.dispose();
    this.tell({ peeling: false });
  }
  /** The game has gone on: no more time to look. */
  hurry() {
    if (this.peeling && !this.peeling.flying) void this.turnUp();
  }
  /** For checks: what is on the table. */
  get state() {
    return { hands: this.hands.map((hand) => hand.map(({ card }) => card)), middle: this.middle.map(({ card }) => card), peeling: this.peeling?.what ?? null };
  }
}
