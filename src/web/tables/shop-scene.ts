/** This player's own table, at the end of the day: cards, tiles, seeds. Whatever is tried on is on it at once. */
import * as THREE from 'three';
import { parseCards } from '../../engine/index.ts';
import { ITEMS, type Kind, type Look } from '../../shared/shop.ts';
import { backNo } from '../stage/backs.ts';
import { CardSet, type CardPiece } from '../stage/cards.ts';
import { Effects } from '../stage/effects.ts';
import { makeOrange } from '../stage/home.ts';
import { PARTIES, prepareParty } from '../stage/parties.ts';
import { sfx } from '../stage/sfx.ts';
import { discard, empty } from '../stage/shared.ts';
import { prepareSlam, SLAMS } from '../stage/slams.ts';
import { clamp, ease, type Shot, type Stage } from '../stage/stage.ts';
import { Heap, layCloth, makeTable, makeTin } from '../stage/things.ts';
import { TILE, TileSet, type TileThing } from '../stage/tiles.ts';

const FLAT = -Math.PI / 2;
const UPRIGHT: { shot: Shot; table: [w: number, d: number, z: number] } = { shot: { eye: [0, 40, 41], look: [0, 0, -2.2], width: 23.4, at: 45, minFov: 23 }, table: [46, 74, -8] };
const LYING: typeof UPRIGHT = { shot: { eye: [0, 38, 42], look: [0, 0, -1.6], width: 34, at: 44, minFov: 23 }, table: [90, 64, -6] };
/** The cards: a fan of backs, and two that show what they are. */
const FAN = [-0.62, -0.36, -0.1, 0.16, 0.42];
const OPEN = parseCards('As 2s');
const turned = (rx: number, ry = 0, rz = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));

export class ShopScene {
  private readonly stage: Stage;
  private readonly root = new THREE.Group();
  private readonly cards = new CardSet(12);
  private readonly tiles: TileSet;
  private readonly fx: Effects;
  private readonly furniture = new THREE.Group();
  private table: THREE.Mesh<THREE.Material[]> | null = null;
  private wide: boolean | null = null;
  private look: Look;
  /** Where each of them belongs. */
  private readonly backs: { piece: CardPiece; q: THREE.Quaternion; y: number }[] = [];
  private readonly standing: { tile: TileThing; q: THREE.Quaternion; y: number }[] = [];
  /** A cloth on its way over the table. */
  private sheet: THREE.Object3D | null = null;
  /** Counts what has been shown, so that the end of an old effect does not tidy up a new one. */
  private turn = 0;

  constructor(stage: Stage, look: Look) {
    this.stage = stage;
    this.look = { ...look };
    this.fx = new Effects(stage);
    this.tiles = new TileSet(24, () => {
      this.tiles.touch();
      stage.wake();
    });
    this.root.add(this.cards.mesh, this.tiles.mesh, this.furniture);
    stage.scene.add(this.root);
    this.lay();
    this.fit();
    stage.onView.add(this.fit);
    stage.frames.add(this.step);
  }
  private gone = false;
  dispose() {
    this.gone = true;
    this.fx.dispose();
    this.stage.frames.delete(this.step);
    this.stage.onView.delete(this.fit);
    this.stage.scene.remove(this.root);
  }
  private readonly step = (dt: number) => {
    const moving = this.cards.step(dt);
    if (this.tiles.step(dt) || moving) this.stage.wake();
  };
  private readonly fit = () => {
    const { clientWidth: w, clientHeight: h } = this.stage.canvas;
    const wide = w > h * 1.6;
    if (wide === this.wide) return;
    this.wide = wide;
    const { shot, table } = wide ? LYING : UPRIGHT;
    empty(this.furniture);
    this.table = makeTable(table[0], table[1], this.look.cloth);
    this.table.position.z = table[2];
    const tin = makeTin(6.6, 3.4);
    tin.position.set(7.2, 0, -15.6);
    tin.rotation.y = -0.24;
    const seeds = new Heap(90, 2.7, 2.5);
    seeds.mesh.position.set(7.2, 0.6, -15.6);
    seeds.set(90);
    this.furniture.add(this.table, tin, seeds.mesh);
    for (const [x, z, r] of [[-8.6, -17.4, 1.7], [-5.4, -18.6, 1.55]] as const) {
      const orange = makeOrange(r);
      orange.position.set(x, 0, z);
      orange.rotation.y = x;
      this.furniture.add(orange);
    }
    this.stage.frame(wide ? { ...shot, table } : { ...shot });
  };
  private lay() {
    const { cards, tiles } = this;
    const number = backNo(this.look.back);
    FAN.forEach((turn, i) => {
      const piece = cards.take(null);
      piece.back = number;
      piece.scale = 0.92;
      piece.p.set(-4.9 + Math.sin(turn) * 10, 0.06 + i * 0.075, 2.4 - Math.cos(turn) * 10);
      const q = turned(FLAT, 0, -turn).multiply(turned(0, Math.PI));
      piece.q.copy(q);
      this.backs.push({ piece, q, y: piece.p.y });
    });
    OPEN.forEach((card, i) => {
      const piece = cards.take(card);
      piece.scale = 0.92;
      piece.p.set(5.5 + i * 3.1, 0.06 + i * 0.08, -8 + i * 1.3);
      piece.q.copy(turned(FLAT, 0, 0.1 - i * 0.24));
    });
    // A row that stands with its backs to whoever looks, and three that lie before it.
    for (let i = 0; i < 7; i++) {
      const tile = tiles.take(-1);
      tile.back = number;
      tile.scale = 1.02;
      tile.p.set((i - 3) * (TILE.w * 1.02 + 0.12), (TILE.h / 2) * 1.02, 4.6 + (i === 5 ? 0.35 : 0));
      const q = turned(0, Math.PI + (i === 5 ? 0.12 : 0));
      tile.q.copy(q);
      this.standing.push({ tile, q, y: tile.p.y });
    }
    [32, 31, 34].forEach((kind, i) => {
      const tile = tiles.take(kind);
      tile.back = number;
      tile.scale = 1.02;
      tile.p.set(-7.4 + i * 2.9, (TILE.d / 2) * 1.02, 9.6 + (i % 2) * 0.3);
      const q = turned(FLAT, 0, [0.2, -0.1, 0.28][i]!);
      tile.q.copy(q);
      this.standing.push({ tile, q, y: tile.p.y });
    });
  }

  private prepared: Partial<Record<Kind, true>> = {};
  /**
   * This shelf is being looked at. What stands on it is made ready one after the other, with time for fingers in between.
   * Not the cloths: each is ten megabytes of picture, and is painted when somebody wants to see it. They are all drawn
   * in the same way as the one on the table, so there is nothing else to get ready for them.
   */
  async prepare(kind: Kind) {
    if (this.prepared[kind] || kind === 'back' || kind === 'cloth') return;
    this.prepared[kind] = true;
    for (const { id } of ITEMS.filter((item) => item.kind === kind)) {
      await new Promise((done) => setTimeout(done, 40));
      if (this.gone) return;
      await (kind === 'slam' ? prepareSlam : prepareParty)(this.stage, id);
    }
  }
  private readonly hit = (x: number, z: number) => (power: number) => {
    this.cards.jolt(x, z, power);
    this.tiles.jolt(x, z, power);
  };
  /** Puts something on, and shows it. */
  async show(kind: Kind, id: string): Promise<void> {
    const mine = ++this.turn;
    this.stage.halt();
    this.fx.clear();
    this.still();
    this.stage.wake();
    const before = this.look[kind];
    this.look = { ...this.look, [kind]: id };
    if (kind === 'back') return this.turnOver(id);
    if (kind === 'cloth') return before === id ? undefined : this.spread(id);
    const k = clamp((this.stage.width ?? 23) / 23, 0.9, 1.4);
    if (kind === 'slam') await SLAMS[id]!({ fx: this.fx, at: { x: 0, z: -1.6 }, k, full: true, side: 1, hit: this.hit(0, -1.6) });
    else {
      await PARTIES[id]!({ fx: this.fx, k, full: true });
      await this.stage.wait(1500);
      if (mine === this.turn) await this.tidy();
    }
  }
  /** Everything exactly where it belongs, whatever was under way. */
  private still() {
    const number = backNo(this.look.back);
    for (const { piece, q, y } of this.backs) {
      piece.q.copy(q);
      piece.p.y = y;
      piece.back = number;
    }
    for (const { tile, q, y } of this.standing) {
      tile.q.copy(q);
      tile.p.y = y;
      tile.back = number;
    }
    this.takeSheet();
    this.fx.body.scale.setScalar(1);
    if (this.table) this.dressTable(this.look.cloth);
    this.cards.touch();
    this.tiles.touch();
  }
  /** The cloth that was on its way is taken away, and the shape it was thrown in. */
  private takeSheet() {
    if (!this.sheet) return;
    this.root.remove(this.sheet);
    discard(this.sheet);
    this.sheet = null;
  }
  private dressTable(id: string) {
    const { table } = this.wide ? LYING : UPRIGHT;
    layCloth(this.table!, id, table[0], table[1]);
  }
  /** What lies about after a celebration goes again. */
  private async tidy() {
    const { fx, stage } = this;
    await stage.tween(420, (t) => fx.body.scale.setScalar(Math.max(0.001, 1 - t)), ease.in);
    fx.clear();
    fx.body.scale.setScalar(1);
  }
  /** One after the other they jump, turn over once, and come down with the new back. */
  private async turnOver(id: string) {
    const { stage, cards, tiles } = this;
    const number = backNo(id);
    const flip = async (i: number, set: { touch(): void }, thing: CardPiece | TileThing, { q, y }: { q: THREE.Quaternion; y: number }, round: (a: number) => THREE.Quaternion, high: number, land: () => void) => {
      await stage.wait(i * 46);
      let done = false;
      await stage.tween(
        360,
        (t) => {
          thing.p.y = y + Math.sin(t * Math.PI) * high;
          thing.q.copy(q).multiply(round(t * Math.PI * 2));
          if (!done && t > 0.5) {
            done = true;
            thing.back = number;
          }
          set.touch();
        },
        ease.inOut,
      );
      thing.p.y = y;
      thing.q.copy(q);
      thing.back = number;
      set.touch();
      land();
    };
    await Promise.all([
      ...this.backs.map((one, i) => flip(i, cards, one.piece, one, (a) => turned(0, a), 5, () => sfx.card(0.5))),
      ...this.standing.map((one, i) => flip(i + 2, tiles, one.tile, one, (a) => turned(a), 4.6, () => sfx.clack(0.5, 0.6))),
    ]);
  }
  /** The new cloth is thrown over the table from the far side. */
  private async spread(id: string) {
    const { stage } = this;
    const [w, d, z] = (this.wide ? LYING : UPRIGHT).table;
    const sheet = (this.sheet = makeTable(w, d, id));
    this.root.add(sheet);
    sheet.scale.set(1, 0.02, 1);
    const edge = z - d / 2;
    sfx.cloth();
    await stage.tween(
      430,
      (t) => {
        sheet.scale.z = Math.max(0.001, t);
        sheet.position.set(0, 0.1 + Math.sin(t * Math.PI) * 0.5, edge + (d / 2) * t);
      },
      ease.out,
    );
    if (this.sheet === sheet) this.takeSheet();
    this.dressTable(id);
    this.hit(0, -4)(0.5);
    sfx.card(0.9);
    await stage.wait(60);
  }
}
