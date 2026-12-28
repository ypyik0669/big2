/** The things that lie on the table: cards, melon seeds, the biscuit tin, the slingshot. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { suitOf, type Card } from '../../engine/cards.ts';
import { pips } from '../../games/cards.ts';
import { PLAIN } from '../../shared/shop.ts';
import { cardBack } from './backs.ts';
import { CLOTHS } from './cloths.ts';
import { canvas, cardFace, DISPLAY, dot, picture, texture } from './draw.ts';
import { share, Shelf } from './shared.ts';
import { V } from './stage.ts';

const matte = (color: number, roughness = 0.7, more = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...more });

// --- Cards: 6.3 × 8.8 cm ---
export const CARD = { w: 6.3, h: 8.8 };
export const cardShape = (() => {
  const { w, h } = CARD;
  const r = 0.5;
  return new THREE.Shape()
    .moveTo(-w / 2 + r, -h / 2)
    .lineTo(w / 2 - r, -h / 2)
    .quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r)
    .lineTo(w / 2, h / 2 - r)
    .quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2)
    .lineTo(-w / 2 + r, h / 2)
    .quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r)
    .lineTo(-w / 2, -h / 2 + r)
    .quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
})();
const cardFront = share(new THREE.ShapeGeometry(cardShape, 6));
{
  const { position, uv } = cardFront.attributes;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, position.getX(i) / CARD.w + 0.5, position.getY(i) / CARD.h + 0.5);
}
const cardEdge = share(new THREE.ExtrudeGeometry(cardShape, { depth: 0.07, bevelEnabled: false, curveSegments: 6 }));
cardEdge.translate(0, 0, -0.035);
const edgeMaterial = share(matte(0xf3ead6));
/**
 * Fronts by card, and backs by name. Each is a megabyte of picture, so only those are kept that a table shows at one
 * time, with some to spare: the posts of a gate, the card that is shot, and what the turns before have left.
 */
const printed = new Shelf<Card | string, THREE.MeshStandardMaterial>(16, (made) => [made.map!, made], { forOneTable: true });
const print = (what: Card | string): THREE.Material =>
  printed.get(what, () => new THREE.MeshStandardMaterial({ map: texture(typeof what === 'string' ? cardBack(what) : cardFace(pips(what) - 1, suitOf(what))), roughness: 0.42 }));
/** For checks: the cards and backs whose print is kept. */
export const printsKept = (): (Card | string)[] => printed.keys();
/** A card standing on its own middle, its face towards +z. Without one it has two backs, until it is told what it is. */
export class CardThing {
  readonly body = new THREE.Group();
  private readonly front: THREE.Mesh;
  constructor(card?: Card, behind: string = PLAIN.back) {
    this.front = new THREE.Mesh(cardFront, print(card ?? behind));
    const back = new THREE.Mesh(cardFront, print(behind));
    this.front.position.z = 0.04;
    back.position.z = -0.04;
    back.rotation.y = Math.PI;
    const edge = new THREE.Mesh(cardEdge, edgeMaterial);
    edge.castShadow = true;
    this.front.receiveShadow = back.receiveShadow = true;
    this.body.add(this.front, back, edge);
  }
  show(card: Card) {
    this.front.material = print(card);
  }
}
/** Drawing a card takes a moment. Better before it has to turn in the air. */
export const prepareCards = (cards: readonly (Card | string)[]) => cards.forEach(print);

// --- Melon seeds: what is kept score with. Red and black, as in the biscuit tin every New Year. ---
const seedShape = share(new THREE.SphereGeometry(0.5, 10, 7));
seedShape.scale(0.72, 0.26, 1);
{
  const { position } = seedShape.attributes;
  for (let i = 0; i < position.count; i++) position.setX(i, position.getX(i) * (1 - Math.max(0, position.getZ(i)) * 1.1));
  seedShape.computeVertexNormals();
}
interface Seed {
  on: boolean;
  p: THREE.Vector3;
  v: THREE.Vector3;
  r: THREE.Euler;
  w: THREE.Vector3;
  /** Falling and jumping, or carried along a bow. */
  way: 'lies' | 'falls' | 'flies';
  floor: number;
  /** Swept to this place once it has come to rest. */
  home: THREE.Vector3 | null;
  wait: number;
  life: number;
  from: THREE.Vector3;
  to: THREE.Vector3;
  at: number;
  time: number;
  high: number;
}
const NOTHING = V(0, 0, 0);
const WHOLE = V(1, 1, 1);
/** How fast a seed that slides over the table loses its speed and its spin: to 0.62 and 0.4 of them in a sixtieth of a second. */
const SLIDE = -Math.log(0.62) * 60;
const SPIN = -Math.log(0.4) * 60;
export class Seeds {
  readonly mesh: THREE.InstancedMesh;
  private readonly all: Seed[];
  private next = 0;
  private readonly matrix = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private moving = true;

  constructor(max: number) {
    this.mesh = new THREE.InstancedMesh(seedShape, new THREE.MeshStandardMaterial({ roughness: 0.3 }), max);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.all = Array.from({ length: max }, () => ({
      on: false, p: V(0, -50, 0), v: V(0, 0, 0), r: new THREE.Euler(), w: V(0, 0, 0), way: 'lies' as const, floor: 0.14, home: null, wait: 0, life: Infinity, from: V(0, 0, 0), to: V(0, 0, 0), at: 0, time: 1, high: 0,
    }));
    for (let i = 0; i < max; i++) this.mesh.setColorAt(i, new THREE.Color(i % 4 === 0 ? 0x2a2320 : i % 3 === 0 ? 0x9c1b20 : 0xb8242a));
  }
  private take(p: THREE.Vector3, spin: number): Seed {
    const seed = this.all[this.next++ % this.all.length]!;
    seed.on = true;
    seed.p.copy(p);
    seed.v.set(0, 0, 0);
    seed.r.set(0, Math.random() * 6.3, 0);
    seed.w.set((Math.random() - 0.5) * spin, (Math.random() - 0.5) * spin, (Math.random() - 0.5) * spin);
    seed.life = Infinity;
    seed.home = null;
    seed.way = 'lies';
    this.moving = true;
    return seed;
  }
  /** Thrown: it falls, jumps, comes to rest and is swept home. */
  throw(p: THREE.Vector3, v: THREE.Vector3, { life = 4, floor = 0.14, home = null as THREE.Vector3 | null } = {}) {
    const seed = this.take(p, 24);
    seed.v.copy(v);
    seed.way = 'falls';
    Object.assign(seed, { life, floor, home, wait: 0.25 + Math.random() * 0.35 });
  }
  /** Carried from one place to another in a bow, after a while. */
  fly(from: THREE.Vector3, to: THREE.Vector3, { time = 0.7, delay = 0, high = 8 } = {}) {
    const seed = this.take(from, 16);
    seed.way = 'flies';
    seed.from.copy(from);
    seed.to.copy(to);
    Object.assign(seed, { time, at: -delay, high });
  }
  /** True while any of them is under way, or lies there waiting to be swept up: whoever steps them keeps the table awake for that long. */
  step(dt: number): boolean {
    if (!this.moving) return false;
    this.moving = false;
    this.all.forEach((seed, i) => {
      if (seed.on) this.move(seed, dt);
      const seen = seed.on && !(seed.way === 'flies' && seed.at < 0);
      this.mesh.setMatrixAt(i, this.matrix.compose(seed.p, this.turn.setFromEuler(seed.r), seen ? WHOLE : NOTHING));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    return true;
  }
  private move(seed: Seed, dt: number) {
    this.moving = true;
    if (seed.way !== 'lies') {
      seed.r.x += seed.w.x * dt;
      seed.r.y += seed.w.y * dt;
      seed.r.z += seed.w.z * dt;
    }
    if (seed.way === 'flies') {
      const t = Math.min(1, Math.max(0, (seed.at += dt) / seed.time));
      seed.p.lerpVectors(seed.from, seed.to, t);
      seed.p.y += Math.sin(t * Math.PI) * seed.high;
      if (t === 1) seed.on = false;
      return;
    }
    if (seed.way === 'falls') {
      seed.v.y -= 300 * dt;
      seed.p.addScaledVector(seed.v, dt);
      if (seed.p.y < seed.floor) {
        seed.p.y = seed.floor;
        // A jump costs it part of its speed, once. Sliding costs it by the time it slides: as far on a slow phone as on a fast one.
        const jumps = seed.v.y < -30;
        const [slide, spin] = jumps ? [0.62, 0.4] : [Math.exp(-dt * SLIDE), Math.exp(-dt * SPIN)];
        if (!jumps) {
          // It has come this far while slowing down, not as far as at the speed it had.
          const less = (1 - slide) / SLIDE - dt;
          seed.p.x += seed.v.x * less;
          seed.p.z += seed.v.z * less;
        }
        seed.v.set(seed.v.x * slide, jumps ? -seed.v.y * 0.3 : 0, seed.v.z * slide);
        seed.w.multiplyScalar(spin);
        if (seed.v.y === 0) {
          seed.r.x = seed.r.z = 0;
          if (Math.hypot(seed.v.x, seed.v.z) < 4) seed.way = 'lies';
        }
      }
    } else if (seed.home && (seed.wait -= dt) < 0) {
      seed.p.lerp(seed.home, 1 - Math.exp(-dt * 7));
      if (seed.p.distanceTo(seed.home) < 2.5) seed.on = false;
    }
    if ((seed.life -= dt) < 0) seed.on = false;
  }
  clear() {
    for (const seed of this.all) seed.on = false;
    this.moving = true;
  }
}
/** Seeds that lie in a heap, and as many of them as there are to show. */
export class Heap {
  readonly mesh: THREE.InstancedMesh;
  private readonly max: number;
  constructor(max: number, radius: number, height: number) {
    this.max = max;
    this.mesh = new THREE.InstancedMesh(seedShape, new THREE.MeshStandardMaterial({ roughness: 0.3 }), max);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    for (let i = 0; i < max; i++) {
      // The ones at the bottom come first.
      const up = i / max;
      const r = Math.sqrt(Math.random()) * radius * (1 - up * 0.72);
      const a = Math.random() * 7;
      turn.setFromEuler(new THREE.Euler((Math.random() - 0.5) * 0.9, Math.random() * 6.3, (Math.random() - 0.5) * 0.9));
      this.mesh.setMatrixAt(i, matrix.compose(V(Math.cos(a) * r, 0.2 + up * height, Math.sin(a) * r), turn, WHOLE));
      this.mesh.setColorAt(i, new THREE.Color(i % 4 === 0 ? 0x2a2320 : i % 3 === 0 ? 0x9c1b20 : 0xb8242a));
    }
    this.mesh.count = 0;
  }
  set(amount: number) {
    this.mesh.count = Math.max(0, Math.min(this.max, Math.round(amount)));
  }
}

/** The square biscuit tin that ends up holding everything but biscuits. */
export function makeTin(size = 9, height = 4.8): THREE.Group {
  const tin = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({ map: picture('tin.webp'), roughness: 0.34, metalness: 0.25, clearcoat: 0.7 });
  const metal = matte(0xb9b3a6, 0.35, { metalness: 0.85 });
  for (let i = 0; i < 4; i++) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(size, height, 0.16), [metal, metal, metal, metal, paint, metal]);
    wall.position.set((Math.sin((i * Math.PI) / 2) * size) / 2, height / 2, (Math.cos((i * Math.PI) / 2) * size) / 2);
    wall.rotation.y = (i * Math.PI) / 2;
    wall.castShadow = wall.receiveShadow = true;
    tin.add(wall);
  }
  const base = new THREE.Mesh(new THREE.BoxGeometry(size, 0.2, size), metal);
  base.position.y = 0.1;
  tin.add(base);
  return tin;
}

/** A lastik: the forked slingshot of every kampung childhood. */
export function makeSlingshot(): THREE.Group {
  const wood = matte(0x7d4526, 0.62);
  const limb = (points: [number, number, number][], r: number) => {
    const made = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => V(...p))), 24, r, 12), wood);
    made.castShadow = true;
    return made;
  };
  const all = new THREE.Group();
  all.add(limb([[0, -9, 0], [0.15, -4, 0], [0, -0.4, 0]], 0.95));
  const wrap = matte(0xe8527a, 0.55);
  for (const side of [-1, 1]) {
    all.add(limb([[0, -1.6, 0], [side * 1.6, 0.7, 0], [side * 3.5, 3, 0], [side * 3.9, 6.2, 0]], 0.72));
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.82, 0.9, 16), wrap);
    band.position.set(side * 3.85, 5.2, 0);
    band.castShadow = true;
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.74, 14, 10), wood);
    top.position.set(side * 3.85, 6.2, 0);
    all.add(band, top);
  }
  return all;
}
const stretch = share(new THREE.CylinderGeometry(1, 1, 1, 8));
stretch.translate(0, 0.5, 0);
const UP = V(0, 1, 0);
/** A rubber band between two points. */
export class Band {
  readonly body = new THREE.Mesh(stretch, matte(0xd9a441, 0.5));
  constructor() {
    this.body.castShadow = true;
  }
  between(a: THREE.Vector3, b: THREE.Vector3, r: number) {
    const along = b.clone().sub(a);
    this.body.position.copy(a);
    this.body.scale.set(r, along.length(), r);
    this.body.quaternion.setFromUnitVectors(UP, along.normalize());
  }
}

/**
 * A painted cloth is some ten megabytes. The one on the table, the one before it and one more are kept, also for the
 * next table; the rest is painted again when it is wanted.
 */
const tops = new Shelf<string, [top: THREE.MeshStandardMaterial, rim: THREE.Material]>(3, ([top, rim]) => [top.map!, top, rim]);
/** The same cloth on a table of the same size is painted once. */
const topOf = (id: string, w: number, d: number): [top: THREE.Material, rim: THREE.Material] =>
  tops.get(`${id}.${w}.${d}`, () => {
    const { paint, rim, rough, tone } = CLOTHS[id]!;
    return [new THREE.MeshStandardMaterial({ map: texture(paint(w, d)), color: new THREE.Color().setScalar(tone), roughness: rough }), matte(rim, 0.5)];
  });
/** For checks: the cloths that are kept, the one asked for last at the end. */
export const clothsKept = (): string[] => tops.keys();
/** Another cloth on a table that stands there already. */
export function layCloth(table: THREE.Mesh<THREE.Material[]>, id: string, w: number, d: number) {
  const [top, rim] = topOf(id, w, d);
  table.material = [rim, rim, top, rim, rim, rim];
}
export function makeTable(w: number, d: number, cloth: string = PLAIN.cloth): THREE.Mesh<THREE.Material[]> {
  const table = new THREE.Mesh<THREE.Material[]>(new RoundedBoxGeometry(w, 2.4, d, 3, 0.9), []);
  layCloth(table, cloth, w, d);
  table.position.y = -1.2;
  table.receiveShadow = true;
  return table;
}

/** The numbers of this gate and the one before it, with the dots under them. */
const numbers = new Shelf<string, THREE.Texture>(26, (map) => [map], { forOneTable: true });
/** A number that leans up from the table, and under it a dot for each of these cards that has not been seen yet. */
export class NumberThing {
  readonly body: THREE.Mesh<THREE.MeshBasicMaterial>;
  constructor(text: string, left: number, size: number) {
    const map = numbers.get(`${text}.${left}`, () =>
      texture(
        canvas(256, 352, (g) => {
          g.shadowColor = 'rgb(0 40 36 / 0.7)';
          g.shadowBlur = 14;
          g.save();
          g.font = `700 214px ${DISPLAY}`;
          g.fillStyle = '#ffd45e';
          // Not every cloth is dark.
          g.strokeStyle = '#063b39';
          g.lineWidth = 17;
          g.lineJoin = 'round';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.translate(128, 128);
          if (text.length > 1) g.scale(0.72, 1);
          g.strokeText(text, 0, 0);
          g.shadowColor = 'transparent';
          g.fillText(text, 0, 0);
          g.restore();
          for (let i = 0; i < 4; i++) {
            const [x, y] = [128 + (i % 2 ? 21 : -21), i < 2 ? 268 : 310];
            dot(g, x, y, 19.5, i < left ? '#063b39' : 'rgb(4 44 42 / 0.55)');
            if (i < left) dot(g, x, y, 14.5, '#ffd45e');
          }
        }),
      ),
    );
    this.body = new THREE.Mesh(new THREE.PlaneGeometry(size, size * 1.375), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
    this.body.rotation.x = -0.72;
    this.body.position.y = size * 0.44;
  }
}
