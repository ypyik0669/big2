/** Fish, prawn and crab: a cloth with six pictures, a bowl of kitchen china, and three dice under it that nobody knows yet. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { FishPrawnView } from '../../games/fishprawn/index.ts';
import { PICTURES, type FishPrawnEvent, type Picture } from '../../games/fishprawn/fishprawn.ts';
import { calm } from '../calm.ts';
import { makeBowl } from '../stage/china.ts';
import { canvas, picture, texture } from '../stage/draw.ts';
import { makeOrange } from '../stage/home.ts';
import { sfx } from '../stage/sfx.ts';
import { empty } from '../stage/shared.ts';
import { clamp, ease, hop, lerp, noHop, settleHop, V, type Hop, type Shot, type Stage } from '../stage/stage.ts';
import { Seeds } from '../stage/things.ts';
import type { Call } from './card-scene.ts';
import { pointsBefore } from './earlier.ts';
import { Looks } from './looks.ts';

export interface FishPrawnHud {
  points: number[];
  ready: boolean[];
  /** What the last round brought everybody, once it has been seen. */
  paid: { id: number; changes: number[] } | null;
  call: Call | null;
  /** The bowl is off. */
  open: boolean;
  /** What lies on the dish, for all to see. */
  dice: Picture[] | null;
}
/** One colour for every seat. They are on the names too. */
export const MARKERS = ['#f4c542', '#e8527a', '#2b7fd0', '#f58a1f', '#7b4fa3', '#2e9d57', '#17201f', '#c9252b'] as const;

interface Layout {
  wide: boolean;
  shot: Shot;
  table: [w: number, d: number, z: number];
  cell: number;
  cloth: { x: number; z: number };
  bowl: { x: number; z: number };
}
const UPRIGHT: Layout = { wide: false, shot: { eye: [0, 48, 36], look: [0, 0, -0.6], width: 23.4, at: 46, minFov: 33 }, table: [46, 74, -8], cell: 7.2, cloth: { x: 0, z: 6.6 }, bowl: { x: 0, z: -10.4 } };
const LYING: Layout = { wide: true, shot: { eye: [0, 36, 34], look: [0, 0, 0.4], width: 46, at: 42, minFov: 30 }, table: [90, 60, -4], cell: 8, cloth: { x: 9, z: 3 }, bowl: { x: -16.5, z: 1 } };

const DIE = 3.1;
/** By picture: which way a die has to lie for it to be on top, the right way up. */
export const FACES: readonly [x: number, y: number, z: number][] = [[0, -Math.PI / 2, Math.PI / 2], [0, Math.PI / 2, -Math.PI / 2], [0, 0, 0], [Math.PI, 0, 0], [-Math.PI / 2, 0, 0], [Math.PI / 2, Math.PI, 0]];
const REST = [[-2, -1.2], [2.05, -0.9], [0.1, 2.2]] as const;

interface Marker {
  body: THREE.Mesh<THREE.MeshStandardMaterial>;
  seat: number;
  on: Picture;
  hop: Hop;
  at: THREE.Vector3;
}
let calls = 0;

export class FishPrawnScene {
  readonly looks: Looks;
  private readonly stage: Stage;
  private readonly tell: (change: Partial<FishPrawnHud>) => void;
  private readonly me: number;
  private readonly root = new THREE.Group();
  private readonly furniture = new THREE.Group();
  private readonly bowl = makeBowl();
  private readonly dish: THREE.Mesh;
  private readonly dice: THREE.Mesh<THREE.Material[]>[];
  private readonly prints: THREE.MeshStandardMaterial[];
  private readonly fields: THREE.Mesh<THREE.MeshStandardMaterial>[];
  /** A golden edge round those that have come up. */
  private readonly edges: THREE.Mesh<THREE.MeshBasicMaterial>[];
  private readonly seeds = new Seeds(220);
  private readonly shape = new RoundedBoxGeometry(1.9, 0.62, 1.9, 3, 0.28);
  private markers: Marker[] = [];
  private layout = UPRIGHT;
  private view: FishPrawnView | null = null;
  private points: number[] = [];
  private open = false;
  /** How far whoever holds the bowl has lifted it already. */
  private lift = 0;
  private liftTo = 0;

  constructor(stage: Stage, first: FishPrawnView, tell: (change: Partial<FishPrawnHud>) => void) {
    this.stage = stage;
    this.tell = tell;
    this.me = first.yourSeat;
    this.looks = new Looks(stage, 'fishprawn', this.me);
    this.prints = PICTURES.map(() => new THREE.MeshStandardMaterial({ color: 0xfdf6e4, roughness: 0.5, envMapIntensity: 0.6 }));
    this.fields = PICTURES.map((_, i) => {
      const field = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, envMapIntensity: 0.4 }));
      field.rotation.x = -Math.PI / 2;
      field.receiveShadow = true;
      this.root.add(field);
      return field;
    });
    this.edges = PICTURES.map(() => {
      const edge = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffcf4a }));
      edge.rotation.x = -Math.PI / 2;
      edge.visible = false;
      this.root.add(edge);
      return edge;
    });
    // One picture for all: the six are cut out of it when it arrives.
    picture('six.webp', (image) => {
      PICTURES.forEach((_, i) => {
        const cut = texture(canvas(320, 320, (g) => g.drawImage(image, (i % 3) * 320, Math.floor(i / 3) * 320, 320, 320, 0, 0, 320, 320)));
        for (const material of [this.prints[i]!, this.fields[i]!.material]) {
          material.map = cut;
          material.color.set(0xffffff);
          material.needsUpdate = true;
        }
      });
      stage.wake();
    });
    this.dice = REST.map(() => {
      const die = new THREE.Mesh(new RoundedBoxGeometry(DIE, DIE, DIE, 3, 0.32), this.prints as THREE.Material[]);
      die.castShadow = die.receiveShadow = true;
      die.visible = false;
      this.root.add(die);
      return die;
    });
    this.dish = new THREE.Mesh(new THREE.CylinderGeometry(6.6, 5.8, 0.55, 48), new THREE.MeshPhysicalMaterial({ color: 0xfffbf0, roughness: 0.2, clearcoat: 0.8 }));
    this.dish.position.y = 0.28;
    this.dish.castShadow = this.dish.receiveShadow = true;
    this.root.add(this.furniture, this.dish, this.bowl, this.seeds.mesh);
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
    this.layout = wide ? LYING : UPRIGHT;
    const { table, cell, bowl, shot } = this.layout;
    empty(this.furniture);
    const top = this.looks.makeTable(table[0], table[1]);
    top.position.z = table[2];
    // The oilcloth, with a red hem.
    const cloth = new THREE.Mesh(new RoundedBoxGeometry(cell * 3 + 1.3, 0.14, cell * 2 + 1.3, 2, 0.06), new THREE.MeshStandardMaterial({ color: 0xc9252b, roughness: 0.6 }));
    cloth.position.set(this.layout.cloth.x, 0.02, this.layout.cloth.z);
    cloth.receiveShadow = true;
    const orange = makeOrange(1.7);
    orange.position.set(wide ? -30 : 11.6, 0, wide ? -10 : -12);
    this.furniture.add(top, cloth, orange);
    this.fields.forEach((field, i) => {
      const { x, z } = this.middle(PICTURES[i]!);
      field.scale.set(cell - 0.35, cell - 0.35, 1);
      field.position.set(x, 0.1, z);
      this.edges[i]!.scale.set(cell + 0.45, cell + 0.45, 1);
      this.edges[i]!.position.set(x, 0.095, z);
    });
    this.dish.position.set(bowl.x, 0.28, bowl.z);
    this.stage.frame(wide ? { ...shot, table } : { ...shot });
    this.placeBowl();
    this.placeDice();
    this.settleMarkers(true);
  };
  /** Only the cloth under it all is anybody's. */
  dress() {}
  private middle(on: Picture): { x: number; z: number } {
    const i = PICTURES.indexOf(on);
    const { cloth, cell } = this.layout;
    return { x: cloth.x + ((i % 3) - 1) * cell, z: cloth.z + (Math.floor(i / 3) - 0.5) * cell };
  }

  private readonly step = (dt: number) => {
    let moving = this.seeds.step(dt);
    if (Math.abs(this.lift - this.liftTo) > 0.002 && !this.open) {
      this.lift += (this.liftTo - this.lift) * (1 - Math.exp(-dt * 12));
      this.placeBowl();
      moving = true;
    }
    for (const { body, at, hop: jump } of this.markers) {
      const far = Math.hypot(body.position.x - at.x, body.position.z - at.z) + Math.abs(body.position.y - at.y - jump.y);
      const jumping = settleHop(jump, dt);
      if (far < 0.004 && !jumping) continue;
      moving = true;
      const near = 1 - Math.exp(-dt * 13);
      body.position.x += (at.x - body.position.x) * near;
      body.position.z += (at.z - body.position.z) * near;
      body.position.y = Math.max(at.y, body.position.y + (at.y - body.position.y) * near) + (jumping ? jump.y : 0) * near;
      body.rotation.set(jump.rx, body.rotation.y, jump.rz);
    }
    if (moving) this.stage.wake();
  };
  private placeBowl() {
    const { x, z } = this.layout.bowl;
    if (this.open) return;
    this.bowl.visible = true;
    this.bowl.position.set(x, 0.55 + this.lift * 1.3, z - this.lift * 0.4);
    this.bowl.rotation.set(-this.lift * 0.09, this.bowl.rotation.y, 0);
  }
  private placeDice() {
    const dice = this.view?.last?.dice;
    this.dice.forEach((die, i) => {
      die.visible = this.open && !!dice;
      if (!dice) return;
      const { x, z } = this.layout.bowl;
      const [dx, dz] = REST[i]!;
      const [rx, ry, rz] = FACES[PICTURES.indexOf(dice[i]!)]!;
      die.position.set(x + dx, 0.55 + DIE / 2, z + dz);
      die.quaternion.setFromEuler(new THREE.Euler(0, ry + (i - 1) * 0.34, 0)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz)));
    });
  }

  // --- Markers ---

  /** Where a marker lies on its picture: everybody has a corner of their own, and two on the same picture lie on each other. */
  private spotFor(seat: number, on: Picture, nth: number): THREE.Vector3 {
    const { x, z } = this.middle(on);
    const { cell } = this.layout;
    if (seat === this.me) return V(x + cell * 0.27, 0.42 + nth * 0.64, z + cell * 0.27);
    const step = (seat - this.me + 8) % 8;
    const [col, row] = [(step - 1) % 4, Math.floor((step - 1) / 4)];
    return V(x + (col - 1.5) * cell * 0.24, 0.42 + nth * 0.64, z - cell * 0.25 + row * cell * 0.26);
  }
  private settleMarkers(atOnce = false) {
    const nth = new Map<string, number>();
    for (const marker of this.markers) {
      const key = `${marker.seat}.${marker.on}`;
      const n = nth.get(key) ?? 0;
      nth.set(key, n + 1);
      marker.at.copy(this.spotFor(marker.seat, marker.on, n));
      if (atOnce) marker.body.position.copy(marker.at);
    }
    this.stage.wake();
  }
  private put(seat: number, on: Picture, from: THREE.Vector3) {
    const body = new THREE.Mesh(this.shape, new THREE.MeshStandardMaterial({ color: MARKERS[seat % MARKERS.length]!, roughness: 0.38 }));
    body.castShadow = true;
    body.position.copy(from);
    body.rotation.y = (Math.random() - 0.5) * 0.5;
    if (seat !== this.me) body.scale.setScalar(0.76);
    this.root.add(body);
    this.markers.push({ body, seat, on, hop: noHop(), at: V(0, 0, 0) });
  }
  private clearMarkers(seat: number | null = null) {
    for (const marker of this.markers) if (seat === null || marker.seat === seat) this.root.remove(marker.body);
    this.markers = seat === null ? [] : this.markers.filter((marker) => marker.seat !== seat);
  }
  /** This player's markers, wherever they want them now. */
  mark(on: readonly Picture[]) {
    const mine = this.markers.filter(({ seat }) => seat === this.me).map(({ on }) => on);
    if (mine.join() === on.join()) return;
    if (on.length > mine.length && mine.every((one, i) => one === on[i])) {
      for (const one of on.slice(mine.length)) this.put(this.me, one, V(0, 6, 22));
      sfx.clack(0.5);
    } else {
      this.clearMarkers(this.me);
      for (const one of on) this.put(this.me, one, V(0, 6, 22));
      sfx.card(0.4);
    }
    this.settleMarkers();
  }

  /** Where the pictures are on the screen, and the bowl. */
  rects(): { on: Picture; x: number; y: number; w: number; h: number }[] {
    const half = this.layout.cell / 2;
    return PICTURES.map((on) => {
      const { x, z } = this.middle(on);
      const spots = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([u, v]) => this.stage.toScreen(V(x + u! * half, 0, z + v! * half)));
      const [xs, ys] = [spots.map((spot) => spot.x), spots.map((spot) => spot.y)];
      const [left, top] = [Math.min(...xs), Math.min(...ys)];
      return { on, x: left, y: top, w: Math.max(...xs) - left, h: Math.max(...ys) - top };
    });
  }
  bowlAt(): { x: number; y: number; w: number; h: number } {
    const { x, z } = this.layout.bowl;
    const [left, right, top, foot] = [V(x - 6, 0.5, z), V(x + 6, 0.5, z), V(x, 6, z - 3), V(x, 0, z + 6)].map((spot) => this.stage.toScreen(spot)) as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
    return { x: left.x, y: top.y, w: right.x - left.x, h: foot.y - top.y };
  }
  /** Somebody has a hand on the bowl. From 0 to 1, and never far enough to look under it. */
  raise(at: number) {
    this.liftTo = clamp(at, 0, 1);
    this.stage.wake();
  }

  // --- The table as it is ---

  stand(view: FishPrawnView) {
    this.stage.halt();
    this.looks.clear();
    this.seeds.clear();
    this.view = view;
    this.points = [...view.points];
    this.open = view.last !== null;
    this.lift = this.liftTo = 0;
    this.bowl.visible = !this.open;
    // Broken off in the middle of it, the dish was still being shaken, or everybody was bending over it.
    this.stage.frame({ ...this.layout.shot });
    this.dish.position.set(this.layout.bowl.x, 0.28, this.layout.bowl.z);
    this.placeBowl();
    this.placeDice();
    this.clearMarkers();
    const all = view.last?.markers ?? view.markers;
    if (all) all.forEach((on, seat) => on.forEach((one) => this.put(seat, one, V(0, 0, 0))));
    else for (const one of view.yourMarkers ?? []) this.put(this.me, one, V(0, 0, 0));
    this.settleMarkers(true);
    this.light(view.last?.dice ?? null);
    this.tell({ points: this.points, ready: view.ready, open: this.open, dice: view.last?.dice ?? null, call: null, paid: null });
  }
  /** The pictures that have come up are bright, and the others step back. */
  private light(dice: readonly Picture[] | null) {
    this.fields.forEach(({ material }, i) => {
      const hit = dice?.includes(PICTURES[i]!) ?? false;
      material.color.setScalar(dice === null || hit ? 1 : 0.34);
      this.edges[i]!.visible = hit;
    });
    this.stage.wake();
  }
  private call(key: string, tone: Call['tone'] = 'plain', seat?: number, params?: Call['params']) {
    this.tell({ call: { id: ++calls, key, tone, seat, ...(params ? { params } : {}) } });
  }

  async play(events: FishPrawnEvent[], view: FishPrawnView) {
    const slammers = this.looks.slammers(events);
    this.points = pointsBefore(events, view.points);
    this.view = view;
    this.tell({ points: this.points });
    for (const event of events) {
      switch (event.type) {
        case 'shake':
          await this.shake(event);
          break;
        case 'ready':
          this.tell({ ready: view.ready });
          if (event.seat !== this.me) sfx.tick();
          break;
        case 'markers':
          this.tell({ ready: view.ready });
          await this.showMarkers(event.markers);
          break;
        case 'lift':
          await this.lifted(event.dice);
          break;
        case 'points':
          await this.count(event);
          if (slammers.has(event)) await this.slam(slammers.get(event)!, event.worth);
          break;
        case 'over':
          await this.looks.party();
      }
    }
  }
  /** On the picture that brought them the most. */
  private async slam(seat: number, worth: readonly (readonly number[])[]) {
    const theirs = this.markers.filter((marker) => marker.seat === seat);
    const most = Math.max(...worth[seat]!);
    const at = theirs[worth[seat]!.indexOf(most)]?.at ?? V(0, 0, this.layout.cloth.z);
    await this.looks.slam(seat, { x: at.x * 0.8, z: at.z }, (power) => {
      for (const marker of this.markers) hop(marker.hop, (40 * power) / (1 + Math.hypot(marker.at.x - at.x, marker.at.z - at.z) * 0.06));
      this.stage.wake();
    });
  }
  private async shake({ round, times }: Extract<FishPrawnEvent, { type: 'shake' }>) {
    const { stage, bowl, dish } = this;
    this.clearMarkers();
    this.light(null);
    this.lift = this.liftTo = 0;
    const from = this.open ? bowl.position.clone() : null;
    this.dice.forEach((die) => (die.visible = this.open));
    this.tell({ open: false, dice: null, ready: this.points.map(() => false) });
    this.call(times > 1 ? 'fp.double' : 'cards.roundNo', times > 1 ? 'good' : 'plain', undefined, { n: round });
    const { x, z } = this.layout.bowl;
    bowl.visible = true;
    if (from) {
      await stage.tween(260, (t) => {
        bowl.position.lerpVectors(from, V(x, 0.55, z), t);
        bowl.rotation.x = lerp(bowl.rotation.x, 0, t);
      });
      this.dice.forEach((die) => (die.visible = false));
    }
    this.open = false;
    sfx.rattle(0.8);
    await stage.tween(
      820,
      (t, ms) => {
        const wild = Math.sin(t * Math.PI);
        const [dx, dy, dz] = [Math.sin(ms * 0.046) * 1.5 * wild, Math.abs(Math.sin(ms * 0.031)) * 2.6 * wild, Math.cos(ms * 0.039) * 0.8 * wild];
        for (const thing of [bowl, dish]) thing.position.set(x + dx, (thing === bowl ? 0.55 : 0.28) + dy, z + dz);
        bowl.rotation.set(0, bowl.rotation.y + 0.02 * wild, Math.sin(ms * 0.046) * 0.12 * wild);
      },
      ease.linear,
    );
    sfx.china();
    dish.position.set(x, 0.28, z);
    this.placeBowl();
    stage.shake(0.35, 160);
  }
  private async showMarkers(markers: readonly Picture[][]) {
    markers.forEach((on, seat) => {
      if (seat === this.me) {
        // One's own lie there already, unless the clock put them down.
        this.mark(on);
        return;
      }
      for (const one of on) this.put(seat, one, V((seat - 3.5) * 5, 7, -24));
    });
    this.settleMarkers();
    for (let i = 0; i < 6; i++) void this.stage.wait(120 + i * 60).then(() => sfx.clack(0.35));
    await this.stage.wait(900);
  }
  private async lifted(dice: readonly Picture[]) {
    const { stage, bowl } = this;
    const { x, z } = this.layout.bowl;
    this.open = true;
    this.placeDice();
    const from = bowl.position.clone();
    sfx.hold();
    // Slowly at first, so that everybody leans in, and then away with it.
    await stage.tween(620, (t) => bowl.position.set(from.x, lerp(from.y, from.y + 1.6, t), from.z), ease.linear);
    sfx.china();
    await stage.tween(
      380,
      (t) => {
        bowl.position.set(lerp(x, x - 13, t), from.y + 1.6 + Math.sin(t * Math.PI * 0.6) * 9, lerp(z, z - 9, t));
        bowl.rotation.set(-t * 0.9, bowl.rotation.y, t * 1.2);
      },
      ease.in,
    );
    bowl.visible = false;
    // Everybody bends over the dish.
    const [eye, look] = [stage.eye.clone(), stage.look.clone()];
    const [near, at] = [V(x, 25, z + 13), V(x, 1, z + 0.4)];
    sfx.goal();
    this.tell({ dice: [...dice] });
    const lean = (from: number, to: number, ms: number) =>
      stage.tween(ms, (t) => {
        const k = lerp(from, to, t);
        stage.eye.lerpVectors(eye, near, k);
        stage.look.lerpVectors(look, at, k);
      });
    // Whoever has asked for less movement keeps their seat, and looks for as long.
    if (calm()) await stage.wait(340 + 620 + 320);
    else {
      await lean(0, 1, 340);
      await stage.wait(620);
      await lean(1, 0, 320);
    }
    this.light(dice);
    this.tell({ open: true });
    await stage.wait(160);
  }
  private async count({ worth, changes }: Extract<FishPrawnEvent, { type: 'points' }>) {
    const nth = this.points.map(() => 0);
    for (const marker of this.markers) {
      const value = worth[marker.seat]?.[nth[marker.seat]!++] ?? 0;
      if (value > 0) {
        hop(marker.hop, 46);
        if (marker.seat === this.me)
          for (let i = 0; i < 6 + value * 3; i++) this.seeds.fly(V(marker.at.x + (Math.random() - 0.5) * 2, 1, marker.at.z), V((Math.random() - 0.5) * 6, 1, 22), { time: 0.6, delay: 0.1 + Math.random() * 0.3, high: 7 });
      } else marker.body.material.color.multiplyScalar(0.55);
    }
    this.stage.wake();
    const mine = changes[this.me]!;
    if (mine > 0) sfx.seeds(20, 0.6);
    else sfx.wide();
    this.points = this.points.map((held, seat) => held + changes[seat]!);
    this.tell({ points: this.points, paid: { id: ++calls, changes } });
    await this.stage.wait(850);
  }
  get state() {
    return { open: this.open, markers: this.markers.map(({ seat, on }) => ({ seat, on })) };
  }
}
