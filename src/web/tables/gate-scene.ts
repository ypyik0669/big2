/**
 * In-Between as a shot at goal. Two cards stand as the posts of the dragon gate, with every winning number laid out between
 * them, so the odds are something you see. The third card is shot with a slingshot: the further it is pulled, the more is at stake.
 */
import * as THREE from 'three';
import type { Card } from '../../engine/cards.ts';
import { pips } from '../../games/cards.ts';
import { capOf, isPair, oddsOf, STEP, type GateEvent, type GateState, type Side } from '../../games/gate/gate.ts';
import type { GateView } from '../../games/gate/index.ts';
import { PLAIN } from '../../shared/shop.ts';
import { calm } from '../calm.ts';
import { picture, RANKS } from '../stage/draw.ts';
import { Lantern, makeHome, makeOrange } from '../stage/home.ts';
import { sfx } from '../stage/sfx.ts';
import { discard } from '../stage/shared.ts';
import { clamp, ease, lerp, V, type Shot, type Stage } from '../stage/stage.ts';
import { Band, CARD, CardThing, Heap, makeSlingshot, makeTin, NumberThing, prepareCards, Seeds } from '../stage/things.ts';
import { pointsBefore, tinBefore } from './earlier.ts';
import { Looks } from './looks.ts';

export interface Shout {
  id: number;
  key: string;
  tone: 'good' | 'bad' | 'plain';
  seat?: number;
  n?: number;
  change?: number;
}
export interface GateHud {
  lap: number;
  pot: number;
  points: number[];
  /** Whose gate is standing. */
  turn: number | null;
  /** The table has stopped moving and waits for this player. */
  aiming: boolean;
  /** The card is in the air. */
  flying: boolean;
  /** What is at stake as the card is held now. 0: it has not been pulled far enough. */
  stake: number;
  pulling: boolean;
  side: Side | null;
  shout: Shout | null;
}

const GATE_Z = -9;
/** The card in the sling is drawn smaller than those in the gate, so that it never hides them. */
const SMALL = 0.74;
const SLOT = 1.42;
const PAIR_SLOT = 1.18;
const TIN = V(0, 0, -19.5);
/** Where the middle of the table lies, from front to back. */
const TABLE_Z = -14;
const HOME = V(0, 4.2, 25.6);
const FORKS = [V(-3.85, 4.9, 24.7), V(3.85, 4.9, 24.7)];
/** Where the card has got to when its fate is not known yet. */
const MIDWAY = V(0, 10.5, 6);
/** The card has to be pulled this far before anything is at stake. */
const SLACK = 0.12;
/** The whole tin is worth a shout from this much. */
const ALL_FROM = 3 * STEP;
/** The last stretch to the gate: how long it takes, how much of it at what speed, and so how much longer than it says. */
const LAST_MS = 520;
const SLOW = 0.2;
const SLOWED_MS = LAST_MS * 0.5 ** (2 / 3) * (1 / SLOW - 1);

/** Where the camera is, and where the lanterns hang. */
interface Look {
  shot(seats: number): Shot;
  table: [w: number, d: number];
  lantern(seat: number, seats: number): { x: number; y: number; z: number; r: number };
}
const UPRIGHT: Look = {
  shot: () => ({ eye: [0, 18, 54], look: [0, 2.9, -9], width: 24.5, at: 49, minFov: 36 }),
  table: [40, 96],
  // In a shallow bow, as strings of them do.
  lantern(seat, seats) {
    const apart = Math.min(8, 35 / seats);
    const along = seat - (seats - 1) / 2;
    return { x: along * apart, y: 19.4 + (along / Math.max(1, seats - 1)) ** 2 * 6, z: -24, r: Math.min(2.7, apart * 0.43) };
  },
};
/**
 * On its side a phone has no height for a row of lanterns over the gate, but room on both sides of it. From further away
 * and through a longer lens, the gate and the sling are both large enough.
 */
const LYING: Look = {
  shot: (seats) => ({ eye: [0, 25, 86], look: [0, 1.6, 0], width: 2 * (22 + (Math.ceil(seats / 2) - 1) * 10), at: 106, minFov: 20.5 }),
  table: [110, 96],
  lantern(seat, seats) {
    const left = Math.ceil(seats / 2);
    const out = seat < left ? left - 1 - seat : seat - left;
    return { x: (seat < left ? -1 : 1) * (17 + out * 10), y: 11.6 + out * 0.9, z: -20, r: 3.7 };
  },
};

let shouts = 0;

/** With no more stakes than this to choose from, the sling stops at every one of them. */
const EVERY_STEP_UP_TO = 12;
/** Round figures, in steps: 1, 2, 3, 4, 5, 6, 8, and then 10, 12, 15, 20, 25, 30, 40, 50, 60, 80 times ten, a hundred and so on. */
function* roundFigures(): Generator<number> {
  yield* [1, 2, 3, 4, 5, 6, 8];
  for (let tens = 10; ; tens *= 10) for (const times of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8]) yield times * tens;
}
/**
 * What the sling stops at when `cap` is the most that may be risked. With little in the tin that is every ten. With a
 * lot, a thumb could not tell one stake from the next over so short a pull, so it stops at round figures, and always at
 * all there is: pulled all the way is the whole tin.
 */
export function stakesFor(cap: number): number[] {
  const all = Math.floor(cap / STEP);
  if (all <= EVERY_STEP_UP_TO) return Array.from({ length: all }, (_, i) => (i + 1) * STEP);
  const stops: number[] = [];
  for (const steps of roundFigures()) {
    if (steps >= all) break;
    stops.push(steps * STEP);
  }
  return [...stops, all * STEP];
}
/** How far the card is pulled for a stake, and the stake for how far it is pulled. Every stop has the same share of the pull. */
export function stakeAt(pull: number, cap: number): number {
  const stops = stakesFor(cap);
  if (pull < SLACK || stops.length === 0) return 0;
  return stops[clamp(Math.ceil(((pull - SLACK) / (1 - SLACK)) * stops.length), 1, stops.length) - 1]!;
}
export function pullFor(stake: number, cap: number): number {
  const stops = stakesFor(cap);
  if (stake <= 0 || stops.length === 0) return 0;
  // Somebody else may have risked what lies between two stops: then it is shown between them.
  const above = stops.findIndex((stop) => stop >= stake);
  const [low, high] = [stops[above - 1] ?? 0, stops[above] ?? stops.at(-1)!];
  const place = above < 0 ? stops.length : above + (high > low ? (stake - low) / (high - low) : 1);
  return SLACK + (1 - SLACK) * ((place - 0.5) / stops.length);
}
/** The stop above or below a stake: for those who choose with the buttons. */
export function stakeBeside(stake: number, cap: number, by: 1 | -1): number {
  const stops = stakesFor(cap);
  const next = by > 0 ? stops.find((stop) => stop > stake) : stops.findLast((stop) => stop < stake);
  return next ?? (by > 0 ? (stops.at(-1) ?? stake) : (stops[0] ?? stake));
}

export class GateScene {
  readonly looks: Looks;
  private readonly stage: Stage;
  private readonly tell: (change: Partial<GateHud>) => void;
  private readonly root = new THREE.Group();
  private readonly lanterns: Lantern[] = [];
  private look: Look | null = null;
  private table: ReturnType<Looks['makeTable']> | null = null;
  private readonly seeds = new Seeds(300);
  private readonly heap = new Heap(150, 3.9, 3.9);
  private readonly bands = [new Band(), new Band()];
  private readonly banner: THREE.Mesh<THREE.MeshStandardMaterial>;
  private readonly room = makeHome();
  private readonly pouch = HOME.clone();
  private readonly rest = HOME.clone();

  private view: GateView | null = null;
  private points: number[] = [];
  private pot = 0;
  private gate: [Card, Card] | null = null;
  private posts: CardThing[] = [];
  private numbers = new Map<number, NumberThing>();
  private ball: CardThing | null = null;
  /** Whose card it is. */
  private shooter: number | null = null;
  private side: Side | null = null;
  private pull = 0;
  /** Where the hand of whoever is on is, when it is not this player's. */
  private pullTo: number | null = null;
  private sway = 0;
  private flutter = 0;
  private hung = false;
  private phase: 'idle' | 'aim' | 'pull' | 'air' = 'idle';
  /** On its way to where its fate has to be known. */
  private aloft: Promise<void> | null = null;
  private hanging = false;
  private grip: { x: number; y: number } | null = null;

  constructor(stage: Stage, { seats, me }: { seats: number; me: number }, tell: (change: Partial<GateHud>) => void) {
    this.stage = stage;
    this.tell = tell;
    this.looks = new Looks(stage, 'gate', me);
    this.looks.home = this.room;
    const { root } = this;
    stage.scene.add(root);
    const tin = makeTin(9.4, 4.6);
    tin.position.copy(TIN);
    this.heap.mesh.position.copy(TIN);
    const sling = makeSlingshot();
    sling.position.set(0, -0.6, 25);
    sling.rotation.x = -0.1;
    root.add(this.room.body, tin, sling, this.seeds.mesh, this.heap.mesh, ...this.bands.map((band) => band.body));
    for (const [x, z, r, turn] of [[-12.4, -15, 2.5, 0.4], [-14.6, -10.8, 2.2, 2.2], [13.6, -16, 2.5, 4]] as const) {
      const orange = makeOrange(r);
      orange.position.set(x, 0, z);
      orange.rotation.y = turn;
      root.add(orange);
    }
    for (let seat = 0; seat < seats; seat++) {
      const lantern = new Lantern(1);
      this.lanterns.push(lantern);
      root.add(lantern.body);
    }

    // The red cloth between the posts: the lintel of the gate.
    this.banner = new THREE.Mesh(new THREE.PlaneGeometry(1, 2.5, 24, 1), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.6, map: picture('banner.webp', () => stage.wake()) }));
    this.banner.castShadow = true;
    this.banner.visible = false;
    root.add(this.banner);
    prepareCards([PLAIN.back]);
    stage.frames.add(this.step);
    this.fit();
    stage.onView.add(this.fit);
    this.place();
  }
  /** Upright or on its side: another camera, and the lanterns hang elsewhere. */
  private readonly fit = () => {
    const { clientWidth: w, clientHeight: h } = this.stage.canvas;
    const look = w > h * 1.15 ? LYING : UPRIGHT;
    if (look === this.look) return;
    this.look = look;
    if (this.table) {
      this.root.remove(this.table);
      discard(this.table);
    }
    this.table = this.looks.makeTable(...look.table);
    this.table.position.z = TABLE_Z;
    this.root.add(this.table);
    this.lanterns.forEach(({ body }, seat) => {
      const { x, y, z, r } = look.lantern(seat, this.lanterns.length);
      body.position.set(x, y, z);
      body.scale.setScalar(r);
    });
    this.stage.frame(this.shotNow);
  };
  private get shotNow(): Shot {
    const look = this.look!;
    const shot = look.shot(this.lanterns.length);
    // On its side the table is wider than the lamp reaches by itself: it is told how far the table goes.
    return look === LYING ? { ...shot, table: [...look.table, TABLE_Z] } : shot;
  }
  dispose() {
    this.looks.dispose();
    this.stage.frames.delete(this.step);
    this.stage.onView.delete(this.fit);
    this.stage.scene.remove(this.root);
  }

  /** The middle of every lantern, a place over the gate, and one between the forks: names and numbers are written there. */
  spots(): { lanterns: { x: number; y: number }[]; tin: { x: number; y: number }; sling: { x: number; y: number } } {
    const { stage } = this;
    return {
      lanterns: this.lanterns.map(({ body }) => stage.toScreen(body.position)),
      tin: stage.toScreen(V(0, 13.7, GATE_Z)),
      sling: stage.toScreen(V(0, 5.6, 24.7)),
    };
  }

  // --- The table as it is ---

  /** Puts everything in its place, with nothing moving. */
  stand(view: GateView) {
    this.stage.halt();
    this.looks.clear();
    this.clear();
    this.seeds.clear();
    this.home();
    this.view = view;
    this.points = [...view.points];
    this.pot = view.pot;
    this.heap.set(view.pot * 0.75);
    this.gate = view.gate;
    this.shooter = view.turn;
    if (view.gate) {
      this.raise(view.gate, view);
      this.load();
    }
    this.tell({ lap: view.lap, points: this.points, pot: view.pot, turn: view.gate ? view.turn : null, aiming: false, flying: false, stake: 0, pulling: false, side: this.side, shout: null });
    this.light(view.gate ? view.turn : null);
    this.room.evening((view.lap - 1) / Math.max(1, view.laps - 1));
    this.place();
    this.stage.wake();
  }
  private home() {
    this.stage.eye.set(...this.shotNow.eye);
    this.stage.look.set(...this.shotNow.look);
    this.stage.speed = 1;
  }
  private light(turn: number | null) {
    this.lanterns.forEach((lantern, seat) => (lantern.glowTo = turn === null ? 0.55 : seat === turn ? 1 : 0.16));
  }
  private clear() {
    for (const { body } of [...this.posts, ...(this.ball ? [this.ball] : [])]) this.root.remove(body);
    this.posts = [];
    this.takeNumbers();
    this.ball = null;
    this.gate = null;
    this.side = null;
    this.aloft = null;
    this.hanging = false;
    this.phase = 'idle';
    this.pull = 0;
    this.pullTo = null;
    this.sway = 0;
    this.flutter = 0;
    this.hung = false;
    this.banner.visible = false;
    this.banner.rotation.set(0, 0, 0);
    this.rest.copy(HOME);
  }

  /** The numbers go, and the sheets they were written on. The cards are printed for the whole evening; these are not. */
  private takeNumbers() {
    for (const { body } of this.numbers.values()) {
      this.root.remove(body);
      discard(body);
    }
    this.numbers.clear();
  }

  private get pair(): boolean {
    return this.gate !== null && isPair(this.gate);
  }
  /** Where a number has its place: between the posts, or beside them if they are the same. */
  private xOf(rank: number): number {
    const [low, high] = this.gate!.map(pips) as [number, number];
    if (low === high) {
      // Lower ones to the left and higher ones to the right, and all of it in the middle of the table.
      const beside = CARD.w + 0.75;
      const shift = ((low - 1 - (13 - low)) * PAIR_SLOT) / 2;
      return shift + (rank < low ? -beside + (rank - low + 1) * PAIR_SLOT : beside + (rank - low - 1) * PAIR_SLOT);
    }
    return (rank - (low + high) / 2) * SLOT;
  }
  private postX(side: -1 | 1): number {
    const [low, high] = this.gate!.map(pips) as [number, number];
    if (low === high) return ((low - 1 - (13 - low)) * PAIR_SLOT) / 2 + side * (CARD.w / 2 + 0.12);
    return side * (((high - low - 1) / 2) * SLOT + CARD.w / 2 + 0.3);
  }
  /** Stands the two cards up, with the numbers that would go in. */
  private raise(gate: [Card, Card], { used }: Pick<GateView, 'used'>) {
    this.gate = gate;
    gate.forEach((card, i) => {
      const post = new CardThing(card);
      post.body.position.set(this.postX(i ? 1 : -1), CARD.h / 2 + 0.05, GATE_Z);
      this.posts.push(post);
      this.root.add(post.body);
    });
    const [low, high] = gate.map(pips) as [number, number];
    const seen = [...used, ...gate];
    for (let rank = 1; rank <= 13; rank++) {
      if (low === high ? rank === low : rank <= low || rank >= high) continue;
      const number = new NumberThing(RANKS[rank - 1]!, 4 - seen.filter((card) => pips(card) === rank).length, low === high ? 2.35 : 2.8);
      number.body.position.x = this.xOf(rank);
      number.body.position.z = GATE_Z + 2.8;
      this.numbers.set(rank, number);
      this.root.add(number.body);
    }
    this.banner.visible = true;
    this.hung = true;
    this.hang(0);
  }
  private hang(lift: number) {
    const [a, b] = this.posts.map(({ body }) => body.position) as [THREE.Vector3, THREE.Vector3];
    this.banner.position.set((a.x + b.x) / 2, CARD.h + 1.1 + lift, GATE_Z + 0.3);
    this.banner.scale.x = Math.max(this.pair ? 10 : 3.2, b.x - a.x - 1.2);
    const { position } = this.banner.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const u = position.getX(i) * 2;
      position.setZ(i, Math.sin(this.stage.time * 0.004 + u * 5) * (0.12 + this.flutter));
      position.setY(i, (i < position.count / 2 ? 1.25 : -1.25) - (1 - u * u) * 0.5);
    }
    position.needsUpdate = true;
  }
  dress() {
    if (!this.ball || this.phase === 'air') return;
    this.root.remove(this.ball.body);
    this.takeBall();
    this.place();
    this.stage.wake();
  }
  private takeBall() {
    this.ball = new CardThing(undefined, this.looks.back(this.shooter));
    this.ball.body.scale.setScalar(SMALL);
    this.root.add(this.ball.body);
  }
  /** Puts the next card into the sling, face down. */
  private load() {
    this.takeBall();
    if (this.pair && this.view) {
      const state = this.view as unknown as GateState;
      this.side = oddsOf(state, 'high').goal >= oddsOf(state, 'low').goal ? 'high' : 'low';
    }
    this.point();
    this.place();
  }
  /** Of two sides, the one that has been called is lit. */
  private point() {
    const low = this.gate ? pips(this.gate[0]) : 0;
    for (const [rank, { body }] of this.numbers) body.material.opacity = !this.side || rank > low === (this.side === 'high') ? 1 : 0.22;
    this.stage.wake();
  }
  /** The card in the pouch follows the finger; the bands follow the card. */
  private place() {
    this.pouch.set(HOME.x + this.sway, HOME.y - this.pull * 2.4, HOME.z + this.pull * 9.5);
    if (this.ball && this.phase !== 'air') {
      this.ball.body.position.copy(this.pouch);
      this.ball.body.rotation.set(-0.42 - this.pull * 0.3, Math.PI, 0);
    }
    const hold = this.phase === 'air' ? this.rest : this.pouch;
    this.bands.forEach((band, i) => band.between(FORKS[i]!, V(hold.x + (i ? 1 : -1) * 2.2, hold.y - 0.3, hold.z + 0.1), 0.26 - this.pull * 0.09));
  }

  private readonly step = (dt: number) => {
    let moving = this.seeds.step(dt);
    if (this.room.step(dt)) moving = true;
    for (const lantern of this.lanterns) if (lantern.step(this.stage.time, dt)) moving = true;
    if (moving) this.stage.wake();
    // The lanterns never hang quite still, and the banner over a gate stirs in the air: slowly, and nothing else needs to be drawn for it.
    this.stage.sway();
    if (this.hung) this.hang(0);
    if (this.hanging && this.ball) {
      this.ball.body.position.z -= dt * 1.4;
      this.ball.body.rotation.y += dt * 3;
      this.stage.wake();
    }
    if (this.pullTo !== null && this.phase !== 'air') {
      this.pull += (this.pullTo - this.pull) * (1 - Math.exp(-dt * 14));
      this.place();
      if (Math.abs(this.pullTo - this.pull) > 0.002) this.stage.wake();
    }
  };

  private shout(key: string, tone: Shout['tone'], more: Partial<Shout> = {}) {
    this.tell({ shout: { id: ++shouts, key, tone, ...more } });
  }

  // --- What happens ---

  /** What of all that has just happened is worth a slam, and whose. */
  private slammers = new Map<unknown, number>();
  async play(events: GateEvent[], view: GateView) {
    if (!this.view) this.stand({ ...view, gate: null, points: pointsBefore(events, view.points), pot: 0 });
    this.points = pointsBefore(events, view.points);
    this.pot = tinBefore(events, view.pot, view.points.length);
    this.view = view;
    this.tell({ aiming: false, points: this.points, pot: this.pot });
    this.slammers = this.looks.slammers(events);
    for (const event of events) await this.one(event, view);
    // The server knows best.
    this.points = [...view.points];
    this.pot = view.pot;
    this.heap.set(view.pot * 0.75);
    this.tell({ points: this.points, pot: view.pot, lap: view.lap });
  }
  private one(event: GateEvent, view: GateView): Promise<void> | void {
    switch (event.type) {
      case 'lap':
        return this.newLap(event.lap, view);
      case 'fill':
        return this.fill();
      case 'gate':
        return this.open(event.seat, event.gate, view);
      case 'shut':
        return this.shut(event.seat, event.gate);
      case 'pass':
        return this.goBy(event.seat);
      case 'shot':
        return this.shot(event);
      case 'over':
        return this.over();
    }
  }
  private async newLap(lap: number, { laps }: GateView) {
    this.clear();
    this.place();
    this.light(null);
    this.tell({ lap, turn: null });
    this.room.evening((lap - 1) / Math.max(1, laps - 1));
    sfx.shuffle();
    this.shout(lap === laps ? 'gate.lastLap' : 'gate.lap', 'plain', { n: lap });
    await this.stage.wait(850);
  }
  /** Everybody puts ten into the tin. */
  private async fill() {
    this.points = this.points.map((held) => held - STEP);
    this.pot += STEP * this.points.length;
    this.lanterns.forEach((lantern, i) => {
      lantern.push(0.5);
      for (let n = 0; n < 4; n++) this.seeds.fly(lantern.body.position, V((Math.random() - 0.5) * 5, 5, TIN.z + (Math.random() - 0.5) * 5), { time: 0.55, delay: i * 0.05 + n * 0.05, high: 5 });
    });
    this.tell({ points: this.points });
    this.shout('gate.fill', 'plain', { n: STEP });
    await this.stage.wait(420);
    sfx.seeds(24, 0.4);
    this.heap.set(this.pot * 0.75);
    this.tell({ pot: this.pot });
    await this.stage.wait(330);
  }
  private async open(seat: number, gate: [Card, Card], view: GateView) {
    this.clear();
    this.shooter = seat;
    this.tell({ turn: seat, side: null, stake: 0, flying: false });
    this.light(seat);
    this.raise(gate, view);
    this.hung = false;
    await this.standUp();
    this.load();
    this.phase = 'aim';
    this.tell({ side: this.side });
  }
  private async standUp() {
    const { stage } = this;
    for (const { body } of this.numbers.values()) body.material.opacity = 0;
    this.hang(9);
    sfx.card();
    const rise = this.posts.map(({ body }, i) =>
      stage.tween(
        380 + i * 140,
        (t) => {
          const lie = (1 - t) * (Math.PI / 2);
          body.rotation.x = -lie;
          body.position.y = (Math.cos(lie) * CARD.h) / 2 + 0.05;
          body.position.z = GATE_Z + Math.sin(lie) * 3;
        },
        ease.back,
      ),
    );
    void stage.wait(150).then(() => sfx.card(0.8));
    await Promise.all(rise);
    await stage.tween(
      240,
      (t) => {
        this.hang(9 * (1 - t));
        for (const { body } of this.numbers.values()) body.material.opacity = clamp(t, 0, 1);
      },
      ease.back,
    );
    this.hung = true;
  }
  /** Two cards that leave nothing between them. */
  private async shut(seat: number, gate: [Card, Card]) {
    this.clear();
    this.tell({ turn: seat, side: null });
    this.light(seat);
    this.raise(gate, { used: [] });
    this.hung = false;
    this.takeNumbers();
    await this.standUp();
    sfx.shut();
    this.stage.shake(0.6, 260);
    this.shout('gate.shut', 'plain', { seat });
    await this.stage.wait(850);
    await this.layDown();
  }
  private async layDown() {
    const { posts, banner, numbers } = this;
    this.hung = false;
    const from = posts.map(({ body }) => body.rotation.x);
    await this.stage.tween(
      240,
      (t) => {
        posts.forEach(({ body }, i) => {
          body.rotation.x = lerp(from[i]!, -Math.PI / 2, t);
          body.position.y = Math.max(0.08, (Math.cos(body.rotation.x) * CARD.h) / 2);
        });
        banner.position.y = lerp(CARD.h + 1.1, 24, t);
        for (const { body } of numbers.values()) body.material.opacity = Math.min(body.material.opacity, 1 - t);
      },
      ease.in,
    );
    this.clear();
    this.place();
  }
  private async goBy(seat: number) {
    this.shout('gate.pass', 'plain', { seat });
    sfx.card(0.5);
    this.pullTo = null;
    const pulled = this.pull;
    await this.stage.tween(200, (t) => {
      this.pull = pulled * (1 - t);
      this.place();
    });
    await this.stage.wait(180);
    await this.layDown();
  }

  // --- A shot ---

  /** Lets go. The card is on its way before anybody knows where to. */
  private launch() {
    const { stage } = this;
    const ball = this.ball!.body;
    this.phase = 'air';
    this.pullTo = null;
    this.grip = null;
    this.tell({ aiming: false, pulling: false, flying: true });
    sfx.snap();
    stage.shake(0.35, 180);
    const from = ball.position.clone();
    const start = this.pouch.clone();
    const pulled = this.pull;
    this.rest.copy(start);
    // The bands spring back and shiver.
    void stage.tween(
      520,
      (t, ms) => {
        this.rest.lerpVectors(HOME, start, Math.exp(-ms / 110) * Math.cos(ms * 0.055) * 0.8);
        this.pull = pulled * Math.max(0, 1 - t * 4);
        this.place();
      },
      ease.linear,
    );
    this.aloft = stage
      .tween(
        300,
        (t) => {
          ball.position.lerpVectors(from, MIDWAY, t);
          ball.position.y += Math.sin(t * Math.PI) * 2.2;
          ball.rotation.set(-0.42 * (1 - t), Math.PI * (1 + t), 0);
        },
        ease.linear,
      )
      .then(() => void (this.hanging = true));
  }
  private async shot(event: Extract<GateEvent, { type: 'shot' }>) {
    const { stage } = this;
    if (!this.ball || !this.gate) return;
    prepareCards([event.card]);
    // Everything that is in the tin, on one card: the whole table is told. Not for the last ten or twenty that somebody has left in it.
    if (event.stake >= ALL_FROM && event.stake >= this.pot) this.shout('gate.all', 'plain', { seat: event.seat, n: event.stake });
    if (this.phase !== 'air') {
      // Somebody else: their hand pulls the rest of the way.
      this.phase = 'pull';
      this.pullTo = null;
      const [now, to] = [this.pull, pullFor(event.stake, Math.max(event.stake, capOf(this.beforeShot(event))))];
      await stage.tween(220 + Math.abs(to - now) * 260, (t) => {
        this.pull = lerp(now, to, t);
        this.place();
      });
      this.tell({ stake: event.stake });
      await stage.wait(140);
      this.launch();
    }
    await this.aloft;
    this.hanging = false;
    await this.land(event);
  }
  private beforeShot({ change }: { change: number }): GateState {
    return { ...(this.view as unknown as GateState), pot: this.view!.pot + change, lap: this.view!.lap };
  }
  private async land(shot: Extract<GateEvent, { type: 'shot' }>) {
    const { seat, card, outcome, change } = shot;
    const { stage } = this;
    const thing = this.ball!;
    const ball = thing.body;
    const rank = pips(card);
    const [low, high] = this.gate!.map(pips) as [number, number];
    const hits = outcome === 'post' ? [rank === low ? 0 : 1] : outcome === 'third' ? [0, 1] : [];
    let x: number;
    if (outcome === 'third') x = (this.postX(-1) + this.postX(1)) / 2;
    else if (hits.length > 0) x = this.posts[hits[0]!]!.body.position.x;
    else if (outcome === 'goal' || this.pair) x = this.xOf(rank);
    else x = rank < low ? this.postX(-1) - 5.2 - (low - rank) * 0.4 : this.postX(1) + 5.2 + (rank - high) * 0.4;
    const at = V(x, hits.length > 0 ? 5 : 4.4, GATE_Z);

    // Quick at first; then time slows as the card comes to the gate and turns its face.
    const from = ball.position.clone();
    const turn0 = ball.rotation.y;
    const turn1 = Math.ceil((turn0 + Math.PI * 1.5) / (Math.PI * 2)) * Math.PI * 2;
    const [eye0, look0] = [stage.eye.clone(), stage.look.clone()];
    // As near as the whole gate allows.
    const wide = Math.max(Math.abs(this.postX(-1)), Math.abs(this.postX(1)), Math.abs(x)) + CARD.w * 0.55;
    const close = clamp(1 - (wide - 6) / 14, 0.25, 1);
    let shown = false;
    let held = false;
    // Whoever has asked for less movement keeps their seat, and time does not slow down for them.
    const still = calm();
    await stage.tween(
      LAST_MS,
      (t) => {
        ball.position.lerpVectors(from, at, t);
        ball.position.y = lerp(from.y, at.y, t) + Math.sin(t * Math.PI) * 1.2;
        ball.rotation.set(0, lerp(turn0, turn1, t), Math.sin(t * 9) * 0.16 * (1 - t));
        ball.scale.setScalar(lerp(SMALL, 0.72, t));
        // It stays a secret until the last quarter turn, right in the gate.
        if (!shown && turn1 - ball.rotation.y < Math.PI / 2) {
          shown = true;
          thing.show(card);
        }
        if (t > 0.5 && !held) {
          held = true;
          if (!still) stage.speed = SLOW;
          sfx.hold();
        }
        if (still) return;
        const near = ease.inOut(clamp((t - 0.1) / 0.9, 0, 1));
        stage.eye.lerpVectors(eye0, V(x * 0.4, 9, 17), near * 0.6 * close);
        stage.look.lerpVectors(look0, V(x * 0.7 * close, 7.2, GATE_Z), near * 0.85 * close);
      },
      (t) => 1 - (1 - t) ** 1.5,
    );
    stage.speed = 1;
    thing.show(card);
    // But the game takes as long for them as for everybody else.
    if (still) await stage.wait(SLOWED_MS);

    const mine = seat === this.view!.yourSeat;
    const key = `gate.${outcome}`;
    let slam: Promise<void> | null = null;
    if (outcome === 'goal') {
      sfx.goal();
      this.flutter = 0.7;
      void stage.tween(900, (t) => (this.flutter = 0.7 * (1 - t)), ease.out);
      this.numbers.get(rank)?.body.scale.setScalar(1.5);
      const into = V(TIN.x, 4.2, TIN.z);
      await stage.wait(300);
      this.shout(key, 'good', { seat, change });
      await stage.tween(
        300,
        (t) => {
          // Tips over flat, slips under the banner and drops into the tin.
          ball.position.lerpVectors(at, into, t);
          ball.position.y = lerp(at.y, into.y, t) + Math.sin(t * Math.PI) * 2.4;
          ball.rotation.set(-Math.min(1, t * 1.8) * 1.45, 0, 0);
          ball.scale.setScalar(lerp(0.72, 0.6, t));
        },
        ease.linear,
      );
      this.root.remove(ball);
      stage.shake(0.5, 260);
      this.settle(seat, change);
      if (change >= 40) {
        this.room.celebrate(3);
        sfx.rockets(3);
      }
      sfx.seeds(20 + change, 0.9);
      this.pour(seat, change, mine);
      // Between the gate and whoever has shot. The whole house hears it. Only for a goal that a lot was risked for:
      // a small one comes every other turn (`src/games/slams.ts`), and the server allows time for those it counts.
      if (this.slammers.has(shot)) slam = this.looks.slam(seat, { x: 0, z: 1 }, (power) => this.lanterns.forEach((lantern) => lantern.push(power * 0.4)));
    } else if (hits.length > 0) {
      sfx.post();
      stage.shake(2.1, 620);
      this.shout(key, 'bad', { seat, change });
      this.knockOver(hits);
      const away = hits[0] ? 1 : -1;
      await stage.tween(
        540,
        (t) => {
          ball.position.set(lerp(at.x, at.x + away * 5, t), Math.max(0.1, at.y + Math.sin(t * Math.PI) * 2 - t * t * 5), lerp(at.z, at.z + 9, t));
          ball.rotation.set(t * 4.7, t * 3, away * t * 2);
        },
        ease.linear,
      );
      ball.rotation.set(-Math.PI / 2, 0, away * 0.5);
      ball.position.y = 0.1;
      this.settle(seat, change);
      this.payIn(seat, -change, mine);
    } else {
      sfx.wide();
      this.shout(key, 'bad', { seat, change });
      const away = x < (this.postX(-1) + this.postX(1)) / 2 ? -1 : 1;
      await stage.tween(
        400,
        (t) => {
          ball.position.set(at.x + away * 2 * t, lerp(at.y, 0.1, t * t), at.z - 7 * t);
          ball.rotation.set(-t * (Math.PI / 2), 0, away * t * 0.6);
        },
        ease.linear,
      );
      sfx.card(0.6);
      this.settle(seat, change);
      this.payIn(seat, -change, mine);
    }
    await Promise.all([slam, stage.wait(820)]);
    const [eye1, look1] = [stage.eye.clone(), stage.look.clone()];
    await stage.tween(260, (t) => {
      stage.eye.lerpVectors(eye1, V(...this.shotNow.eye), t);
      stage.look.lerpVectors(look1, V(...this.shotNow.look), t);
    });
    this.clear();
    this.place();
    this.tell({ flying: false, stake: 0 });
  }
  private settle(seat: number, change: number) {
    this.points = this.points.map((held, i) => (i === seat ? held + change : held));
    this.pot -= change;
    this.heap.set(this.pot * 0.75);
    this.lanterns[seat]?.push(change > 0 ? 0.9 : 0.5);
    this.tell({ points: this.points, pot: this.pot });
  }
  /** The posts go over backwards and take the banner with them. */
  private knockOver(hits: number[]) {
    const { banner, posts } = this;
    this.hung = false;
    const width = banner.position.x;
    void this.stage.tween(
      600,
      (t) => {
        const fallen = t < 0.62 ? (t / 0.62) ** 2 : 1 - Math.sin(((t - 0.62) / 0.38) * Math.PI) * 0.07;
        for (const i of hits) {
          const { body } = posts[i]!;
          body.rotation.x = -fallen * (Math.PI / 2) * 0.98;
          body.rotation.z = (i ? -0.25 : 0.25) * fallen;
          body.position.y = (Math.cos(fallen * 1.54) * CARD.h) / 2 + 0.08;
          body.position.z = GATE_Z - Math.sin(fallen * 1.54) * 4.6;
        }
        banner.position.set(width, lerp(CARD.h + 1.1, 0.3, fallen), GATE_Z + 0.3 + fallen * 2.5);
        banner.rotation.set(-fallen * 1.4, 0, (hits[0] ? -0.5 : 0.5) * fallen);
      },
      ease.linear,
    );
  }
  /** Seeds out of the tin: over the table to this player, or up to somebody's lantern. */
  private pour(seat: number, amount: number, mine: boolean) {
    const count = Math.min(90, 14 + amount);
    for (let i = 0; i < count; i++) {
      if (mine) {
        const v = V((Math.random() - 0.5) * 24, 74 + Math.random() * 40, 26 + Math.random() * 38);
        this.seeds.throw(V((Math.random() - 0.5) * 5, 5.2, TIN.z), v, { home: V(0, 0, 34) });
      } else {
        const from = V((Math.random() - 0.5) * 5, 5, TIN.z + (Math.random() - 0.5) * 5);
        this.seeds.fly(from, this.lanterns[seat]!.body.position, { time: 0.6 + Math.random() * 0.3, delay: Math.random() * 0.4, high: 5 });
      }
    }
  }
  private payIn(seat: number, amount: number, mine: boolean) {
    sfx.seeds(12 + amount, 0.7);
    const count = Math.min(80, 8 + amount);
    for (let i = 0; i < count; i++) {
      const to = V((Math.random() - 0.5) * 6, 5, TIN.z + (Math.random() - 0.5) * 6);
      const from = mine ? V((Math.random() - 0.5) * 8, 3, 21 + Math.random() * 3) : this.lanterns[seat]!.body.position;
      this.seeds.fly(from, to, { time: 0.55 + Math.random() * 0.2, delay: Math.random() * 0.25, high: mine ? 14 : 4 });
    }
  }
  private async over() {
    this.light(null);
    this.tell({ turn: null });
    this.clear();
    this.place();
    await this.looks.party();
  }

  // --- The player's hand ---

  /** From now on this player may shoot. */
  ready() {
    if (this.phase !== 'aim' && this.phase !== 'pull') this.phase = this.ball ? 'aim' : this.phase;
    this.pullTo = null;
    this.tell({ aiming: this.phase === 'aim' });
  }
  /** Somebody else's hand. */
  watch(at: number) {
    if (this.phase === 'air' || !this.ball) return;
    this.pullTo = at;
    this.stage.wake();
  }
  call(side: Side) {
    if (!this.pair || this.phase === 'air') return;
    this.side = side;
    this.point();
    sfx.tick();
    this.tell({ side });
  }
  get cap(): number {
    return this.view?.cap ?? 0;
  }
  /** Shows what a stake looks like in the sling, for those who choose it with the buttons. */
  set(stake: number) {
    if (this.phase === 'air' || !this.ball) return;
    this.pullTo = pullFor(stake, this.cap);
    this.tell({ stake });
    sfx.creak(this.pullTo);
    this.stage.wake();
  }
  down(x: number, y: number) {
    if (this.phase !== 'aim') return;
    this.phase = 'pull';
    this.pullTo = null;
    this.grip = { x, y: y - this.pull * this.reach };
    this.tell({ pulling: true });
  }
  private get reach(): number {
    return Math.min(210, this.stage.canvas.clientHeight * 0.25);
  }
  /** Returns how far it is pulled, for the others to see. */
  move(x: number, y: number): number | null {
    if (this.phase !== 'pull' || !this.grip) return null;
    const before = stakeAt(this.pull, this.cap);
    this.pull = clamp((y - this.grip.y) / this.reach, 0, 1);
    this.sway = clamp((x - this.grip.x) * 0.02, -2, 2);
    this.place();
    this.stage.wake();
    const stake = stakeAt(this.pull, this.cap);
    if (stake !== before) {
      if (stake) sfx.creak(this.pull);
      this.tell({ stake });
    }
    return this.pull;
  }
  /** Lets go. Returns what is at stake: 0 if the card has gone back into the sling. */
  up(): number {
    if (this.phase !== 'pull') return 0;
    const stake = stakeAt(this.pull, this.cap);
    if (stake) {
      this.launch();
      return stake;
    }
    this.phase = 'aim';
    this.grip = null;
    this.pullTo = 0;
    this.sway = 0;
    this.tell({ pulling: false, stake: 0 });
    return 0;
  }
  /** Shoots with the stake that has been set. */
  fire(stake: number) {
    if (this.phase === 'air' || !this.ball) return;
    this.pull = pullFor(stake, this.cap);
    this.place();
    this.launch();
  }
  /** The server would not have it. */
  takeBack() {
    if (this.phase === 'air' && this.view) this.stand(this.view);
    this.phase = this.ball ? 'aim' : 'idle';
  }
}
