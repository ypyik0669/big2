/**
 * Mahjong on a phone. The hand stands on a rack, so that every tile is big. A drawn tile arrives with its back to the player:
 * rub it with a thumb and feel the carving before you see it. The winning tile is slammed onto the table.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { MahjongView } from '../../games/mahjong/index.ts';
import type { HandResult, MahjongEvent } from '../../games/mahjong/mahjong.ts';
import type { Meld } from '../../games/mahjong/score.ts';
import { isBonus, kindOf, type Tile } from '../../games/mahjong/tiles.ts';
import { PLAIN } from '../../shared/shop.ts';
import { calm } from '../calm.ts';
import { sound } from '../sound.ts';
import { canvas, texture } from '../stage/draw.ts';
import { makeOrange } from '../stage/home.ts';
import { between } from '../stage/movers.ts';
import { sfx } from '../stage/sfx.ts';
import { empty } from '../stage/shared.ts';
import { clamp, ease, lerp, V, type Stage } from '../stage/stage.ts';
import { BLANK, edgesOf, FEEL_SIZE, TILE, TileSet, type TileThing } from '../stage/tiles.ts';
import { layoutFor, placeOf, type Layout, type Place, type Pose } from './mahjong-layout.ts';
import { pointsBefore } from './earlier.ts';
import { Looks } from './looks.ts';

export interface Call {
  id: number;
  key: string;
  tone: 'good' | 'bad' | 'plain';
  seat?: number;
}
export interface MahjongHud {
  /** Which hand is on the table, and who deals it. The game itself is one further as soon as a hand has ended. */
  hand: number;
  dealer: number;
  points: number[];
  /** Tiles that can still be drawn. */
  left: number;
  /** This player's tiles as they stand on the rack, and the one that was just drawn. */
  tiles: Tile[];
  drawn: Tile | null;
  /** The drawn tile has its back to the player still. */
  feeling: boolean;
  /** The tile that is held a little higher than the others. */
  lifted: Tile | null;
  melds: Meld[][];
  bonus: Tile[][];
  /** Whose turn everybody can see it is. */
  turn: number | null;
  call: Call | null;
  /** Points that have just changed hands, by seat. */
  paid: { id: number; changes: number[] } | null;
  /** How the hand ended, once it has been shown. */
  ended: HandResult | null;
}
/** What lies where, as shown so far. */
interface Shown {
  hand: Tile[];
  drawn: Tile | null;
  counts: number[];
  melds: Meld[][];
  bonus: Tile[][];
  pool: Tile[];
  offer: Tile | null;
  hands: Tile[][] | null;
}

let calls = 0;
/** Left alone, a drawn tile turns over by itself after this long. */
const TURNS_BY_ITSELF_MS = 1150;
const SORT = (a: Tile, b: Tile) => a - b;
const turnOf = new THREE.Euler();

export class MahjongScene {
  readonly looks: Looks;
  private readonly stage: Stage;
  private readonly tell: (change: Partial<MahjongHud>) => void;
  private readonly root = new THREE.Group();
  private readonly tiles: TileSet;
  private readonly me: number;
  private readonly seats: number;
  private readonly rules: 'my3' | 'sg4';
  private layout: Layout;
  private wide = false;
  private furniture = new THREE.Group();

  private view: MahjongView | null = null;
  private now: Shown;
  private points: number[] = [];
  private readonly known = new Map<Tile, TileThing>();
  /** Whose tile it is: in a hand, laid open, or thrown. */
  private readonly owners = new Map<Tile, number>();
  private readonly backs: TileThing[][];
  private readonly goals = new Map<TileThing, { pose: Pose; q: THREE.Quaternion }>();
  /** Moved by something else than the wish to be in their place. */
  private readonly held = new Set<TileThing>();

  /** Whether a drawn tile comes with its back to the player. */
  feels = true;
  private feeling: { tile: Tile; edges: ImageData | null; since: number; touched: boolean; turning: boolean; done: () => void } | null = null;
  private readonly rubbed: HTMLCanvasElement;
  private readonly echo: HTMLCanvasElement;
  private readonly edges: HTMLCanvasElement;
  private readonly echoTexture: THREE.Texture;
  private readonly glow: THREE.Mesh<THREE.MeshBasicMaterial>;
  private onEdge = false;
  private lifted: Tile | null = null;
  private lift = 0;
  /** Thrown by this player, and shown on the table before the server has said so. */
  private sent: Tile | null = null;
  private lit = new Set<Tile>();
  private dust: THREE.Mesh<THREE.MeshBasicMaterial>;

  constructor(stage: Stage, first: MahjongView, tell: (change: Partial<MahjongHud>) => void) {
    this.stage = stage;
    this.tell = tell;
    this.me = first.yourSeat;
    this.seats = first.points.length;
    this.rules = first.options.rules;
    this.backs = first.points.map(() => []);
    this.looks = new Looks(stage, this.rules, this.me);
    this.now = { hand: [], drawn: null, counts: first.points.map(() => 0), melds: first.points.map(() => []), bonus: first.points.map(() => []), pool: [], offer: null, hands: null };
    this.tiles = new TileSet(172, () => {
      this.tiles.touch();
      stage.wake();
    });
    // The sheet of tiles is a large picture, and from the second table on it is there already: it goes ahead of the
    // picture that opens the table, not with it.
    stage.hand(this.tiles.picture);
    this.root.add(this.tiles.mesh, this.furniture);
    stage.scene.add(this.root);

    const [w, h] = FEEL_SIZE;
    this.rubbed = canvas(w, h, () => {});
    this.edges = canvas(w, h, () => {});
    this.echo = canvas(w, h, () => {});
    this.echoTexture = texture(this.echo);
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(TILE.w * 0.97, TILE.h * 0.97), new THREE.MeshBasicMaterial({ map: this.echoTexture, transparent: true, depthWrite: false }));
    this.glow.visible = false;
    const ring = texture(
      canvas(256, 256, (g, size) => {
        const puff = g.createRadialGradient(size / 2, size / 2, size * 0.2, size / 2, size / 2, size / 2);
        puff.addColorStop(0, 'rgb(255 240 210 / 0)');
        puff.addColorStop(0.62, 'rgb(255 240 210 / 0.85)');
        puff.addColorStop(1, 'rgb(255 240 210 / 0)');
        g.fillStyle = puff;
        g.fillRect(0, 0, size, size);
      }),
    );
    this.dust = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: ring, transparent: true, depthWrite: false }));
    this.dust.rotation.x = -Math.PI / 2;
    this.dust.visible = false;
    this.root.add(this.glow, this.dust);

    this.layout = layoutFor(this.rules, false);
    this.fit();
    stage.onView.add(this.fit);
    stage.frames.add(this.step);
    // The tiles are washed at the start of every hand: that sound is got ready now, not then.
    sfx.warm();
  }
  dispose() {
    this.looks.dispose();
    this.stage.frames.delete(this.step);
    this.stage.onView.delete(this.fit);
    this.stage.scene.remove(this.root);
  }

  /** An upright phone has a rack of two steps; one on its side has room for a single long one. */
  private readonly fit = () => {
    const { clientWidth: w, clientHeight: h } = this.stage.canvas;
    const wide = w > h * 1.15;
    if (wide === this.wide && this.furniture.children.length > 0) return;
    this.wide = wide;
    this.layout = layoutFor(this.rules, wide);
    const { table, wood, shot } = this.layout;
    empty(this.furniture);
    const top = this.looks.makeTable(table.w, table.d);
    top.position.z = table.z;
    this.furniture.add(top);
    const stain = new THREE.MeshStandardMaterial({ color: 0x8a4b2a, roughness: 0.5 });
    for (const box of wood) {
      const step = new THREE.Mesh(new RoundedBoxGeometry(box.w, box.h, box.d, 3, 0.3), stain);
      step.position.set(0, box.y, box.z);
      step.castShadow = step.receiveShadow = true;
      this.furniture.add(step);
    }
    if (this.rules === 'my3') {
      const orange = makeOrange(1.5);
      orange.position.set(0, 0, wide ? -24 : -27);
      this.furniture.add(orange);
    }
    // On its side the table is wider than the lamp reaches by itself: it is told how far the table goes.
    this.stage.frame(wide ? { ...shot, table: [table.w, table.d, table.z] } : { ...shot });
    if (this.view) this.arrange(true);
  };

  private place(seat: number): Place {
    return placeOf(seat, this.me, this.seats);
  }

  // --- Everything in its place ---

  /** The place of every tile whose front can be seen, or is this player's own. */
  private places(): Map<Tile, Pose> {
    const { layout, now, me, owners } = this;
    const out = new Map<Tile, Pose>();
    const feeling = this.feeling?.tile;
    for (const tile of [...now.hand, ...(now.drawn === null ? [] : [now.drawn])]) owners.set(tile, me);
    now.melds.forEach((melds, seat) => melds.forEach(({ tiles }) => tiles.forEach((tile) => owners.set(tile, seat))));
    now.bonus.forEach((bonus, seat) => bonus.forEach((tile) => owners.set(tile, seat)));
    now.hands?.forEach((hand, seat) => hand.forEach((tile) => owners.set(tile, seat)));
    now.hand.forEach((tile, i) => out.set(tile, this.raised(layout.hand(i, now.hand.length), tile)));
    if (now.drawn !== null) out.set(now.drawn, now.drawn === feeling ? layout.feel : this.raised(layout.drawn(now.hand.length), now.drawn));
    now.melds.forEach((melds, seat) => {
      const open = layout.open(this.place(seat), melds.map(({ tiles }) => tiles.length), now.bonus[seat]!.length);
      melds.forEach((meld, m) => inOrder(meld).forEach((tile, i) => out.set(tile, open.melds[m]![i]!)));
      now.bonus[seat]!.forEach((tile, i) => out.set(tile, open.bonus[i]!));
    });
    now.pool.forEach((tile, i) => {
      const pose = layout.pool(i, now.pool.length);
      out.set(tile, tile === now.offer ? { ...pose, y: pose.y + 1.1, s: Math.max(1.12, pose.s * 1.25), rz: pose.rz * 0.3, rx: pose.rx + 0.34 } : pose);
    });
    now.hands?.forEach((hand, seat) => {
      if (seat === me) return;
      // Pushed over, for everybody to see.
      hand.forEach((tile, i) => {
        const pose = layout.rival(this.place(seat), i, hand.length);
        out.set(tile, { ...pose, y: (TILE.d / 2) * pose.s, rx: -Math.PI / 2, ry: 0, rz: Math.abs(pose.ry) === Math.PI ? 0 : pose.ry });
      });
    });
    return out;
  }
  private raised(pose: Pose, tile: Tile): Pose {
    const up = tile === this.lifted ? 0.85 + this.lift : this.lit.has(tile) ? 0.75 : 0;
    // Up along its own front.
    return up ? { ...pose, y: pose.y + up * 0.86, z: pose.z - up * 0.42 } : pose;
  }

  dress() {
    this.arrange();
  }
  /** Tells every tile where it belongs. They go there by themselves, or are there at once. */
  private arrange(atOnce = false) {
    const { known, tiles, now, layout } = this;
    const places = this.places();
    for (const [tile, thing] of known)
      if (!places.has(tile)) {
        known.delete(tile);
        this.drop(thing);
      }
    for (const [tile, pose] of places) {
      let thing = known.get(tile);
      if (!thing) {
        thing = tiles.take(kindOf(tile));
        known.set(tile, thing);
        this.put(thing, atOnce ? pose : layout.wall);
      }
      thing.kind = kindOf(tile);
      thing.back = this.looks.backNo(this.owners.get(tile) ?? null);
      thing.glow = tile === now.offer ? 0.6 : this.lit.has(tile) ? 1 : tile === this.lifted ? 0.16 : 0;
      this.goal(thing, pose, atOnce);
    }
    this.backs.forEach((backs, seat) => {
      const wanted = seat === this.me || now.hands ? 0 : now.counts[seat]!;
      while (backs.length > wanted) this.drop(backs.pop()!);
      while (backs.length < wanted) {
        const thing = tiles.take(BLANK);
        backs.push(thing);
        this.put(thing, atOnce ? layout.rival(this.place(seat), backs.length - 1, wanted) : layout.wall);
      }
      backs.forEach((thing, i) => {
        thing.back = this.looks.backNo(seat);
        this.goal(thing, layout.rival(this.place(seat), i, wanted), atOnce);
      });
    });
    tiles.touch();
    this.stage.wake();
    this.tell({ tiles: [...now.hand], drawn: now.drawn, melds: now.melds, bonus: now.bonus });
  }
  private drop(thing: TileThing) {
    this.goals.delete(thing);
    this.held.delete(thing);
    this.tiles.put(thing);
  }
  private goal(thing: TileThing, pose: Pose, atOnce: boolean) {
    this.goals.set(thing, { pose, q: new THREE.Quaternion().setFromEuler(turnOf.set(pose.rx, pose.ry, pose.rz, 'YXZ')) });
    if (atOnce && !this.held.has(thing)) this.put(thing, pose);
  }
  private put(thing: TileThing, { x, y, z, rx, ry, rz, s }: Pose) {
    thing.p.set(x, y, z);
    thing.q.setFromEuler(turnOf.set(rx, ry, rz, 'YXZ'));
    thing.scale = s;
  }
  /** Carries a tile to its place in a bow, instead of letting it slide there. */
  private async fly(thing: TileThing, ms: number, high = 0, curve = ease.inOut) {
    const { held, goals, tiles } = this;
    held.add(thing);
    const from = { p: thing.p.clone(), q: thing.q.clone(), s: thing.scale };
    await this.stage.tween(
      ms,
      (t) => {
        const goal = goals.get(thing);
        if (!goal) return;
        const { pose, q } = goal;
        thing.p.lerpVectors(from.p, pose, t);
        thing.p.y += Math.sin(clamp(t, 0, 1) * Math.PI) * high;
        thing.q.slerpQuaternions(from.q, q, clamp(t, 0, 1));
        thing.scale = lerp(from.s, pose.s, t);
        tiles.touch();
      },
      curve,
    );
    held.delete(thing);
  }

  private readonly step = (dt: number) => {
    const near = 1 - Math.exp(-dt * 15);
    let moving = false;
    for (const [thing, { pose, q }] of this.goals) {
      if (this.held.has(thing)) continue;
      const far = Math.abs(thing.p.x - pose.x) + Math.abs(thing.p.y - pose.y) + Math.abs(thing.p.z - pose.z) + Math.abs(thing.scale - pose.s) + between(thing.q, q);
      if (far < 0.004) {
        if (far > 0) {
          this.put(thing, pose);
          moving = true;
        }
        continue;
      }
      thing.p.lerp(pose, near);
      thing.q.slerp(q, near);
      thing.scale += (pose.s - thing.scale) * near;
      moving = true;
    }
    if (moving) this.tiles.touch();
    if (this.feeling) this.feel(dt);
    if (this.tiles.step(dt) || moving) this.stage.wake();
  };

  // --- The table as it is ---

  private take(view: MahjongView): Shown {
    const drawn = view.drawn;
    for (const { seat, tile } of view.pool) this.owners.set(tile, seat);
    return {
      hand: view.yourHand.filter((tile) => tile !== drawn).sort(SORT),
      drawn,
      counts: [...view.counts],
      melds: view.melds.map((melds) => melds.map((meld) => ({ ...meld, tiles: [...meld.tiles] }))),
      bonus: view.bonus.map((bonus) => [...bonus]),
      pool: view.pool.map(({ tile }) => tile),
      offer: view.offer && !view.offer.rob ? view.offer.tile : null,
      hands: view.hands?.map((hand) => [...hand].sort(SORT)) ?? null,
    };
  }
  stand(view: MahjongView) {
    this.stage.halt();
    this.looks.clear();
    this.held.clear();
    // Whoever waits for the tile to be turned over must not go on: what they had in mind is out of date.
    if (this.feeling) this.feeling.done = () => {};
    this.endFeeling();
    this.view = view;
    this.points = [...view.points];
    this.lifted = null;
    this.lit.clear();
    this.sent = null;
    this.dust.visible = false;
    this.now = this.take(view);
    this.arrange(true);
    // Broken off in the middle of it, washing the tiles or paying would leave some of them lying about.
    const mine = new Set([...this.known.values(), ...this.backs.flat()]);
    for (const thing of this.tiles.all) if (thing.on && !mine.has(thing)) this.drop(thing);
    const { hand, dealer } = view.last ?? view;
    this.tell({ hand, dealer, points: this.points, left: view.left, turn: view.turn, feeling: false, lifted: null, call: null, paid: null, ended: view.last });
  }

  // --- What happens ---

  async play(events: MahjongEvent[], view: MahjongView) {
    this.points = pointsBefore(events, view.points);
    this.tell({ points: this.points });
    this.view = view;
    this.unlight();
    for (const [i, event] of events.entries()) await this.one(event, events[i + 1], view);
    const { offer } = this.now;
    this.now = this.take(view);
    this.points = [...view.points];
    if (offer !== null && this.now.offer !== offer) this.tiles.touch();
    this.sent = null;
    this.arrange();
    this.tell({ points: this.points, left: view.left, turn: view.turn });
  }
  private one(event: MahjongEvent, next: MahjongEvent | undefined, view: MahjongView): Promise<void> | void {
    switch (event.type) {
      case 'deal':
        return this.deal(view);
      case 'bonus':
        return this.layBonus(event.seat, event.tile);
      case 'draw':
        return this.draw(event.seat, next, view);
      case 'discard':
        return this.discard(event.seat, event.tile, view);
      case 'meld':
        return this.meld(event.seat, event.meld);
      case 'swap':
        return this.swap(event.seat, event.meld, event.tile, view);
      case 'pay':
        return this.pay(event.changes);
      case 'end':
        return this.end(event.result, view);
    }
  }
  private call(key: string, tone: Call['tone'], seat?: number) {
    this.tell({ call: { id: ++calls, key, tone, ...(seat === undefined ? {} : { seat }) } });
  }

  /** Everybody's hands go round over the tiles, and then each has thirteen. */
  private async deal(view: MahjongView) {
    const { stage, tiles, layout } = this;
    this.endFeeling();
    this.lifted = null;
    this.tell({ hand: view.hand, dealer: view.dealer, ended: null, turn: null, feeling: false, lifted: null });
    this.known.clear();
    for (const backs of this.backs) backs.length = 0;
    this.goals.clear();
    this.held.clear();
    this.owners.clear();
    tiles.clear();
    const { x: half, from, to } = layout.middle;
    const mixed = Array.from({ length: 46 }, (_, i) => {
      const thing = tiles.take(BLANK);
      // Everybody has brought some.
      thing.back = this.looks.backNo(i % this.seats);
      const [a, r] = [Math.random() * 7, Math.sqrt(Math.random())];
      const tilt = Math.random() * 7;
      this.put(thing, { x: 0, y: TILE.d * 0.4, z: 0, rx: Math.PI / 2, ry: 0, rz: tilt, s: 0.8 });
      return { thing, a, r, way: Math.random() < 0.5 ? 1 : -1, tilt };
    });
    sfx.wash(0.95);
    this.call(view.hand === view.options.hands ? 'mj.lastHand' : 'mj.hand', 'plain');
    await stage.tween(
      950,
      (t) => {
        for (const { thing, a, r, way, tilt } of mixed) {
          // Two pairs of hands, each going round its own way.
          const turn = a + way * t * 4.4;
          const [cx, cz] = [way * half * 0.32, (from + to) / 2];
          thing.p.set(cx + Math.cos(turn) * r * half * 0.62, TILE.d * 0.4 + Math.abs(Math.sin(turn * 3 + tilt)) * 0.25, cz + Math.sin(turn) * r * (to - from) * 0.4);
          thing.q.setFromEuler(turnOf.set(Math.PI / 2, 0, tilt + turn * 1.5, 'YXZ'));
        }
        tiles.touch();
      },
      ease.linear,
    );
    for (const { thing } of mixed) tiles.put(thing);
    // The flowers that some were dealt are laid open in a moment, one after the other.
    const mine = view.yourHand.filter((tile) => tile !== view.drawn).sort(SORT);
    this.now = { hand: mine, drawn: null, counts: view.points.map(() => 13), melds: view.points.map(() => []), bonus: view.points.map(() => []), pool: [], offer: null, hands: null };
    this.arrange();
    [...this.known.values()].forEach((thing, i) => {
      this.put(thing, { ...layout.wall, x: (i - 6) * 1.4, y: 2, z: layout.middle.from + 4 });
      void stage.wait(i * 26).then(() => sfx.clack(0.32, 0.4));
      void this.fly(thing, 260 + i * 26, 4, ease.out);
    });
    await stage.wait(620);
  }
  private async layBonus(seat: number, tile: Tile) {
    const { now } = this;
    const mine = seat === this.me;
    let thing = this.known.get(tile);
    if (!thing) {
      thing = mine ? this.tiles.take(kindOf(tile)) : (this.backs[seat]!.pop() ?? this.tiles.take(BLANK));
      if (mine) this.put(thing, { ...this.layout.drawn(now.hand.length) });
      thing.kind = kindOf(tile);
      this.known.set(tile, thing);
    }
    // A fei that is given up leaves the hand, and a flower was never part of it.
    now.hand = now.hand.filter((other) => other !== tile);
    if (now.drawn === tile) now.drawn = null;
    if (!mine) now.counts[seat] = Math.max(0, now.counts[seat]! - 1);
    now.bonus[seat] = [...now.bonus[seat]!, tile];
    this.arrange();
    thing.glow = 0.7;
    sfx.count(now.bonus[seat]!.length);
    await this.fly(thing, 330, 3.5, ease.out);
    sfx.clack(0.5);
    if (!isBonus(kindOf(tile))) this.call('mj.layFei', 'plain', seat);
    // Another tile takes its place, except in the thirteen that are dealt, where it is there already.
    if (!mine && this.dealing) now.counts[seat] = 13;
  }
  /** Before the first tile of a hand has been drawn. */
  private get dealing(): boolean {
    return this.now.pool.length === 0 && this.now.drawn === null && this.now.melds.every((melds) => melds.length === 0) && this.view !== null && this.now.counts.every((n) => n <= 13);
  }
  private async draw(seat: number, next: MahjongEvent | undefined, view: MahjongView) {
    const { now, layout } = this;
    now.offer = null;
    this.tell({ turn: seat, left: view.left });
    if (seat !== this.me) {
      now.counts[seat] = now.counts[seat]! + 1;
      this.arrange();
      const thing = this.backs[seat]!.at(-1)!;
      this.put(thing, layout.wall);
      sfx.clack(0.18, 0);
      await this.fly(thing, 240, 2, ease.out);
      return;
    }
    // A flower is laid open at once: that is the next thing to happen.
    const flower = next?.type === 'bonus' && next.seat === seat ? next.tile : null;
    const tile = flower ?? view.drawn;
    if (tile === null) return;
    now.drawn = tile;
    const felt = this.feels && flower === null && view.can !== null && !calm();
    if (felt) this.beginFeeling(tile);
    this.arrange();
    const thing = this.known.get(tile)!;
    sfx.clack(0.5);
    await this.fly(thing, felt ? 340 : 260, 2.5, ease.out);
    if (felt) await new Promise<void>((done) => (this.feeling ? (this.feeling.done = done) : done()));
  }
  private async discard(seat: number, tile: Tile, view: MahjongView) {
    const { now, me } = this;
    if (seat === me && this.sent === tile) {
      now.offer = view.offer?.tile === tile ? tile : null;
      return this.arrange();
    }
    await this.toPool(seat, tile);
    now.offer = view.offer?.tile === tile ? tile : null;
    this.arrange();
  }
  /** Out of a hand and onto the table. */
  private async toPool(seat: number, tile: Tile) {
    const { now, me, backs } = this;
    this.owners.set(tile, seat);
    let thing = this.known.get(tile);
    if (seat === me) {
      now.hand = [...now.hand, ...(now.drawn === null ? [] : [now.drawn])].filter((other) => other !== tile).sort(SORT);
      now.drawn = null;
    } else {
      const from = backs[seat]!;
      thing = from.splice(Math.floor(Math.random() * from.length), 1)[0] ?? this.tiles.take(BLANK);
      thing.kind = kindOf(tile);
      this.known.set(tile, thing);
      now.counts[seat] = Math.max(0, now.counts[seat]! - 1);
    }
    now.pool = [...now.pool, tile];
    now.offer = tile;
    this.lifted = null;
    this.tell({ lifted: null });
    this.arrange();
    thing = this.known.get(tile)!;
    await this.fly(thing, 300, seat === me ? 3 : 4.5, ease.linear);
    sfx.clack(1);
    this.tiles.jolt(thing.p.x, thing.p.z, 0.1, thing);
  }
  private async meld(seat: number, meld: Meld) {
    const { now, me } = this;
    const before = now.melds[seat]!.findIndex((other) => other.kind === meld.kind && other.type === 'pong' && meld.type === 'kong');
    const known = new Set(now.pool);
    const things = meld.tiles.map((tile) => {
      let thing = this.known.get(tile);
      if (!thing) {
        thing = this.backs[seat]!.pop() ?? this.tiles.take(BLANK);
        thing.kind = kindOf(tile);
        this.known.set(tile, thing);
        now.counts[seat] = Math.max(0, now.counts[seat]! - 1);
      }
      return thing;
    });
    now.pool = now.pool.filter((tile) => !meld.tiles.includes(tile));
    now.offer = null;
    if (seat === me) {
      now.hand = [...now.hand, ...(now.drawn === null ? [] : [now.drawn])].filter((tile) => !meld.tiles.includes(tile)).sort(SORT);
      now.drawn = null;
    }
    now.melds[seat] = before >= 0 ? now.melds[seat]!.map((other, i) => (i === before ? meld : other)) : [...now.melds[seat]!, meld];
    this.tell({ turn: seat });
    this.call(`mj.${meld.type}`, 'good', seat);
    sound.say(`mj.${meld.type}`, seat);
    this.arrange();
    const taken = meld.tiles.find((tile) => known.has(tile));
    things.forEach((thing, i) => {
      thing.glow = meld.tiles[i] === taken ? 0.7 : 0.35;
      void this.fly(thing, 300 + i * 40, 4, ease.inOut);
    });
    await this.stage.wait(420);
    sfx.clack(1);
    sfx.clack(0.7);
    this.tiles.jolt(things[0]!.p.x, things[0]!.p.z, 0.16);
    await this.stage.wait(260);
  }
  /** The real tile goes into the set, and its fei back into the hand. */
  private async swap(seat: number, index: number, tile: Tile, view: MahjongView) {
    const { now, me } = this;
    const old = now.melds[seat]![index]!;
    const after = view.melds[seat]![index]!;
    const fei = old.tiles.find((other) => !after.tiles.includes(other))!;
    if (!this.known.has(tile)) {
      const thing = this.backs[seat]!.pop() ?? this.tiles.take(BLANK);
      thing.kind = kindOf(tile);
      this.known.set(tile, thing);
    }
    now.melds[seat] = now.melds[seat]!.map((meld, i) => (i === index ? { ...after, tiles: [...after.tiles] } : meld));
    if (seat === me) {
      now.hand = [...now.hand, ...(now.drawn === null ? [] : [now.drawn])].filter((other) => other !== tile);
      now.drawn = fei;
    }
    this.call('mj.swapFei', 'plain', seat);
    this.arrange();
    sfx.count(3);
    void this.fly(this.known.get(tile)!, 340, 4);
    await this.stage.wait(420);
    sfx.clack(0.8);
  }
  private async pay(changes: number[]) {
    this.points = this.points.map((held, seat) => held + changes[seat]!);
    this.tell({ points: this.points, paid: { id: ++calls, changes } });
    sfx.count(6);
    await this.stage.wait(360);
  }

  // --- The end of a hand ---

  /** The session is over, and everybody has seen the last hand. */
  over(): Promise<void> {
    return this.looks.party();
  }
  /** The tile comes down, and the whole table knows. With a slam of their own, that follows at once. */
  private async slam(winner: number, thing: TileThing, at: { x: number; z: number }) {
    const { stage, tiles, held, dust } = this;
    held.add(thing);
    const from = thing.p.clone();
    const q = thing.q.clone();
    const size = thing.scale;
    const down = new THREE.Quaternion().setFromEuler(turnOf.set(-Math.PI / 2, 0, 0.12, 'YXZ'));
    const high = V(lerp(from.x, at.x, 0.7), Math.max(from.y, 9) + 5, lerp(from.z, at.z, 0.6));
    await stage.tween(
      260,
      (t) => {
        thing.p.lerpVectors(from, high, t);
        thing.scale = lerp(size, 1.9, t);
        thing.q.slerpQuaternions(q, down, t * 0.4);
        tiles.touch();
      },
      ease.out,
    );
    const top = thing.p.clone();
    const q1 = thing.q.clone();
    await stage.tween(
      115,
      (t) => {
        thing.p.lerpVectors(top, V(at.x, TILE.d * 0.75, at.z), t);
        thing.scale = lerp(1.9, 1.5, t);
        thing.q.slerpQuaternions(q1, down, t);
        tiles.touch();
      },
      ease.in,
    );
    if (this.looks.slamOf(winner) !== PLAIN.slam) {
      sfx.clack(1);
      tiles.jolt(at.x, at.z, 0.3, thing);
      await this.looks.slam(winner, { x: at.x, z: at.z + 1 }, (power) => tiles.jolt(at.x, at.z, power * 0.85, thing));
      held.delete(thing);
      return;
    }
    sfx.slam();
    stage.shake(1.9, 620);
    tiles.jolt(at.x, at.z, 1, thing);
    dust.visible = true;
    dust.position.set(at.x, 0.12, at.z);
    await stage.tween(
      430,
      (t) => {
        dust.scale.setScalar(4 + t * 34);
        dust.material.opacity = 0.75 * (1 - t);
      },
      ease.out,
    );
    dust.visible = false;
    await stage.wait(320);
    held.delete(thing);
  }
  private async end(result: HandResult, view: MahjongView) {
    const { now, me, stage } = this;
    const { winner, by, tile } = result;
    this.endFeeling();
    if (winner === null) {
      this.call('mj.nobody', 'plain');
      sfx.wide();
      await stage.wait(900);
    } else {
      const drawn = by === 'draw';
      this.call(drawn ? 'mj.selfDraw' : 'mj.win', winner === me ? 'good' : 'bad', winner);
      sound.say(drawn ? 'mj.selfDraw' : 'mj.win', winner);
      let thing = tile === null ? undefined : this.known.get(tile);
      if (!thing && tile !== null) {
        thing = this.backs[winner]!.pop() ?? this.tiles.take(BLANK);
        thing.kind = kindOf(tile);
        this.known.set(tile, thing);
      }
      if (thing) await this.slam(winner, thing, { x: 0, z: (this.layout.middle.from + this.layout.middle.to) / 2 });
      sfx.win();
    }
    now.offer = null;
    // Everybody pushes their tiles over.
    const { hands } = view;
    if (hands) {
      this.now = this.take(view);
      hands.forEach((hand, seat) => {
        if (seat === me) return;
        const backs = this.backs[seat]!;
        for (const id of [...hand].sort(SORT)) {
          if (this.known.has(id)) continue;
          const thing = backs.shift() ?? this.tiles.take(BLANK);
          thing.kind = kindOf(id);
          this.known.set(id, thing);
        }
      });
      this.arrange();
      for (let i = 0; i < 6; i++) void stage.wait(i * 45).then(() => sfx.clack(0.4, 0.3));
    }
    this.points = [...view.points];
    this.tell({ points: this.points, turn: null });
    await stage.wait(750);
    this.tell({ ended: result });
  }

  // --- Feeling a tile ---

  private beginFeeling(tile: Tile) {
    this.endFeeling();
    const { sheet } = this.tiles;
    this.feeling = { tile, edges: sheet ? edgesOf(sheet, kindOf(tile)) : null, since: 0, touched: false, turning: false, done: () => {} };
    const [w, h] = FEEL_SIZE;
    this.rubbed.getContext('2d')!.clearRect(0, 0, w, h);
    if (this.feeling.edges) this.edges.getContext('2d')!.putImageData(this.feeling.edges, 0, 0);
    this.tell({ feeling: true });
  }
  private endFeeling() {
    const { feeling } = this;
    this.feeling = null;
    this.glow.visible = false;
    this.stage.dimTo = 0;
    if (!feeling) return;
    this.tell({ feeling: false });
    feeling.done();
  }
  /** The echo under the thumb fades again, and a tile that nobody touches turns over by itself. */
  private feel(dt: number) {
    const { feeling, glow, stage } = this;
    const thing = this.known.get(feeling!.tile);
    if (!thing) return;
    const [w, h] = FEEL_SIZE;
    const g = this.rubbed.getContext('2d')!;
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = `rgb(0 0 0 / ${Math.min(1, dt * 2.4)})`;
    g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'source-over';
    const e = this.echo.getContext('2d')!;
    e.globalCompositeOperation = 'copy';
    e.drawImage(this.edges, 0, 0);
    e.globalCompositeOperation = 'destination-in';
    e.drawImage(this.rubbed, 0, 0);
    this.echoTexture.needsUpdate = true;
    glow.visible = true;
    glow.position.copy(V(0, 0, -TILE.d / 2 - 0.03).multiplyScalar(thing.scale).applyQuaternion(thing.q).add(thing.p));
    glow.quaternion.copy(thing.q).multiply(new THREE.Quaternion().setFromEuler(turnOf.set(0, Math.PI, 0)));
    glow.scale.setScalar(thing.scale);
    stage.wake();
    if (this.held.has(thing) || this.finger || feeling!.turning) return;
    feeling!.since += dt * 1000;
    if (feeling!.since > (feeling!.touched ? 700 : TURNS_BY_ITSELF_MS)) void this.turnOver();
  }
  private finger = false;
  /** A thumb on the back of the tile, from 0 to 1 across and down. */
  rub(u: number, v: number) {
    const { feeling } = this;
    if (!feeling || feeling.turning) return;
    this.finger = true;
    feeling.touched = true;
    feeling.since = 0;
    this.stage.dimTo = 0.82;
    if (u < -0.08 || u > 1.08 || v < -0.08 || v > 1.08) return void (this.onEdge = false);
    const [w, h] = FEEL_SIZE;
    const g = this.rubbed.getContext('2d')!;
    const spot = g.createRadialGradient(u * w, v * h, 3, u * w, v * h, 52);
    spot.addColorStop(0, 'rgb(255 255 255 / 0.95)');
    spot.addColorStop(0.55, 'rgb(255 255 255 / 0.5)');
    spot.addColorStop(1, 'rgb(255 255 255 / 0)');
    g.fillStyle = spot;
    g.fillRect(0, 0, w, h);
    const { edges } = feeling;
    const at = (clamp(Math.round(v * h), 0, h - 1) * w + clamp(Math.round(u * w), 0, w - 1)) * 4 + 3;
    const on = (edges?.data[at] ?? 0) > 90;
    if (on && !this.onEdge) sfx.feel();
    this.onEdge = on;
  }
  letGo() {
    this.finger = false;
    this.stage.dimTo = 0;
  }
  /** Shows the front of the drawn tile, and puts it beside the others. */
  async turnOver() {
    const { feeling, stage, tiles, held } = this;
    // Two taps in a row turn it over once.
    if (!feeling || feeling.turning) return;
    const { tile } = feeling;
    feeling.turning = true;
    const thing = this.known.get(tile);
    this.finger = false;
    stage.dimTo = 0;
    if (thing) {
      held.add(thing);
      sfx.clack(0.8, 0.3);
      const q = thing.q.clone();
      // Round its own length: from behind, over its edge, to the front.
      const face = new THREE.Quaternion().setFromEuler(turnOf.set(-this.layout.feel.rx, 0, 0));
      const half = face.clone().multiply(new THREE.Quaternion().setFromEuler(turnOf.set(0, Math.PI / 2, 0)));
      const y = thing.p.y;
      await stage.tween(230, (t) => {
        if (t < 0.5) thing.q.slerpQuaternions(q, half, t * 2);
        else thing.q.slerpQuaternions(half, face, t * 2 - 1);
        thing.p.y = y + Math.sin(t * Math.PI) * 1.4;
        if (t > 0.5) this.glow.visible = false;
        tiles.touch();
      });
      await stage.wait(130);
      held.delete(thing);
    }
    // Something else may have happened meanwhile.
    if (this.feeling !== feeling) return;
    // Asked only now: it may have been turned over before the table began to wait for it.
    const { done } = feeling;
    feeling.done = () => {};
    this.endFeeling();
    this.arrange();
    done();
  }

  // --- The player's hand ---

  /** Where every tile of the hand is on the screen, in pixels: across, down, width, height. */
  rects(): { tile: Tile; x: number; y: number; w: number; h: number }[] {
    const { now, layout } = this;
    const places: [Tile, Pose][] = now.hand.map((tile, i) => [tile, layout.hand(i, now.hand.length)]);
    if (now.drawn !== null) places.push([now.drawn, this.feeling?.tile === now.drawn ? layout.feel : layout.drawn(now.hand.length)]);
    return places.map(([tile, pose]) => ({ tile, ...this.rect(pose) }));
  }
  private rect({ x, y, z, rx, ry, rz, s }: Pose) {
    const q = new THREE.Quaternion().setFromEuler(turnOf.set(rx, ry, rz, 'YXZ'));
    const front = ry === Math.PI ? -1 : 1;
    const spots = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([u, v]) => this.stage.toScreen(V((u! * TILE.w) / 2, (v! * TILE.h) / 2, (front * TILE.d) / 2).multiplyScalar(s).applyQuaternion(q).add({ x, y, z })));
    const [xs, ys] = [spots.map((spot) => spot.x), spots.map((spot) => spot.y)];
    const [left, top] = [Math.min(...xs), Math.min(...ys)];
    return { x: left, y: top, w: Math.max(...xs) - left, h: Math.max(...ys) - top };
  }
  /** Holds one tile higher than the others, `more` centimetres above that while a finger pulls it. */
  hold(tile: Tile | null, more = 0) {
    if (tile !== this.lifted) {
      if (tile !== null) sfx.clack(0.22, 0);
      this.tell({ lifted: tile });
    }
    this.lifted = tile;
    this.lift = more;
    this.arrange();
  }
  /** Throws a tile without waiting for the server, which has been asked. */
  async throw(tile: Tile) {
    if (!this.known.has(tile)) return;
    this.sent = tile;
    this.lift = 0;
    await this.toPool(this.me, tile);
  }
  /** Lights the tiles that something could be done with. */
  light(tiles: readonly Tile[]) {
    this.lit = new Set(tiles);
    this.arrange();
  }
  private unlight() {
    if (this.lit.size === 0) return;
    this.lit.clear();
  }
  /** The server would not have it: everything goes back. */
  takeBack() {
    if (!this.view) return;
    this.sent = null;
    this.now = this.take(this.view);
    this.arrange();
  }
  /** The game has gone on: no more time to feel anything. */
  hurry() {
    if (this.feeling) void this.turnOver();
  }
  /** For checks: where everything is. */
  get state() {
    return { ...this.now, known: this.known.size, feeling: this.feeling?.tile ?? null };
  }
}

/** The tiles of a set as they are read: a run from low to high, with a fei where the tile it stands for would be. */
export function inOrder({ type, kind, tiles }: Meld): Tile[] {
  if (type !== 'chow') return [...tiles].sort((a, b) => a - b);
  const real = tiles.filter((tile) => kindOf(tile) >= kind && kindOf(tile) <= kind + 2);
  const rest = tiles.filter((tile) => !real.includes(tile));
  return [0, 1, 2].map((step) => real.find((tile) => kindOf(tile) === kind + step) ?? rest.shift()!);
}
