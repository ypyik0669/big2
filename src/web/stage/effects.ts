/** What slams and celebrations are made of. All of it lies in one group, so that it can be taken away at any moment. */
import * as THREE from 'three';
import { calm } from '../calm.ts';
import { sound } from '../sound.ts';
import { blank, canvas, texture } from './draw.ts';
import { discard, share } from './shared.ts';
import { clamp, ease, V, type Stage } from './stage.ts';

export interface At {
  x: number;
  z: number;
}
const RED_PAPER = [0xc9252b, 0xe0383d, 0xf4c542] as const;


/** The cracks of a blow. Painted once: every blow turns them another way. */
const CRACKS: Record<'dark' | 'gold', THREE.Texture | null> = { dark: null, gold: null };
function cracked(kind: 'dark' | 'gold'): THREE.Texture {
  // The same cracks in both colours; the gold lies a little wider over the dark.
  const [colour, wider] = kind === 'dark' ? ['rgb(5 14 14 / 0.88)', 0] : ['#ffd45e', 3];
  let at = 20260101;
  const random = () => (at = (at * 48271) % 2147483647) / 2147483647;
  return (CRACKS[kind] ??= share(
    texture(
      canvas(512, 512, (g) => {
        g.strokeStyle = colour;
        g.lineCap = 'round';
        const run = (x: number, y: number, a: number, w: number, n: number) => {
          g.beginPath();
          g.moveTo(x, y);
          for (let i = 0; i < n; i++) {
            a += (random() - 0.5) * 0.9;
            const step = 13 + random() * 16;
            x += Math.cos(a) * step;
            y += Math.sin(a) * step;
            g.lineTo(x, y);
            if (w > 2 && random() < 0.26) {
              g.lineWidth = w + wider;
              g.stroke();
              run(x, y, a + (random() < 0.5 ? 0.8 : -0.8), w * 0.5, n - i - 2);
              g.beginPath();
              g.moveTo(x, y);
            }
          }
          g.lineWidth = w + wider;
          g.stroke();
        };
        for (let i = 0; i < 9; i++) run(256, 256, (i / 9) * 6.28 + random() * 0.4, 5, 9);
      }),
    ),
  ));
}

export class Effects {
  readonly body = new THREE.Group();
  readonly stage: Stage;
  private readonly moving = new Set<(dt: number) => boolean | void>();

  constructor(stage: Stage) {
    this.stage = stage;
    stage.scene.add(this.body);
    stage.frames.add(this.step);
  }
  dispose() {
    this.clear();
    this.stage.frames.delete(this.step);
    this.stage.scene.remove(this.body);
  }
  add<T extends THREE.Object3D>(thing: T): T {
    this.body.add(thing);
    this.stage.wake();
    return thing;
  }
  /** Takes it away for good, and what it was drawn with. */
  drop(thing: THREE.Object3D) {
    this.body.remove(thing);
    discard(thing);
  }
  /** Called on every frame, with the seconds that have passed, until it says false. */
  run(step: (dt: number) => boolean | void) {
    this.moving.add(step);
    this.stage.wake();
  }
  private readonly step = (dt: number) => {
    if (this.moving.size === 0) return;
    this.stage.wake();
    for (const each of [...this.moving]) if (each(dt) === false) this.moving.delete(each);
  };
  /** Whatever is under way is over: nothing is left of it. */
  clear() {
    this.moving.clear();
    for (const thing of [...this.body.children]) this.drop(thing);
  }

  // --- Small parts ---

  /** A ring of dust running out over the table. */
  ring({ x, z }: At, size = 17, colour = 0xfff3d6) {
    const ring = this.add(new THREE.Mesh(new THREE.RingGeometry(0.84, 1, 64), new THREE.MeshBasicMaterial({ map: blank(), color: colour, transparent: true, depthWrite: false })));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.12, z);
    void this.stage
      .tween(
        520,
        (t) => {
          ring.scale.setScalar(1 + t * size);
          ring.material.opacity = 0.7 * (1 - t);
        },
        ease.out,
      )
      .then(() => this.drop(ring));
  }

  /** Cracks that run out from the blow, and heal again. With `gold` they are mended the way a treasured bowl is. */
  cracks({ x, z }: At, size = 24, gold = false) {
    const turn = Math.random() * Math.PI * 2;
    const layer = (kind: 'dark' | 'gold', y: number) => {
      const made = this.add(new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: cracked(kind), transparent: true, depthWrite: false })));
      made.rotation.set(-Math.PI / 2, 0, turn);
      made.position.set(x, y, z);
      return made;
    };
    const { stage } = this;
    const fade = async (made: ReturnType<typeof layer>, after: number, ms: number) => {
      await stage.wait(after);
      await stage.tween(ms, (t) => (made.material.opacity = 1 - t));
      this.drop(made);
    };
    const dark = layer('dark', 0.05);
    void stage.tween(110, (t) => dark.scale.setScalar(0.3 + 0.7 * t), ease.out);
    if (!gold) return void fade(dark, 1500, 700);
    const seam = layer('gold', 0.07);
    seam.material.opacity = 0;
    void stage.wait(620).then(() => stage.tween(420, (t) => (seam.material.opacity = t)));
    void fade(dark, 1100, 200);
    void fade(seam, 2300, 900);
  }

  /** Scraps of paper that burst out, flutter down, and lie there for a while. */
  scraps(from: THREE.Vector3, { n = 90, colours = RED_PAPER as readonly number[], up = 60, out = 34, size = [0.75, 0.55] as readonly [number, number], stay = 2.4 } = {}) {
    const count = calm() ? Math.ceil(n / 6) : n;
    const mesh = this.add(new THREE.InstancedMesh(new THREE.BoxGeometry(size[0], size[1], 0.02), new THREE.MeshStandardMaterial({ roughness: 0.8 }), count));
    mesh.frustumCulled = false;
    const all = Array.from({ length: count }, (_, i) => {
      mesh.setColorAt(i, new THREE.Color(colours[i % colours.length]!));
      const a = Math.random() * 6.28;
      const s = Math.random() ** 0.6 * out;
      return {
        p: from.clone().add(V((Math.random() - 0.5) * 3, 0.6, (Math.random() - 0.5) * 3)),
        v: V(Math.cos(a) * s, up * (0.4 + Math.random()), Math.sin(a) * s),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0),
        w: 6 + Math.random() * 14,
        f: Math.random() * 6,
        lies: false,
      };
    });
    const [matrix, turn, whole] = [new THREE.Matrix4(), new THREE.Quaternion(), V(1, 1, 1)];
    let age = 0;
    let left = count;
    this.run((dt) => {
      age += dt;
      const gone = clamp((age - stay) / 0.7, 0, 1);
      if (left > 0 || gone > 0) {
        whole.setScalar(1 - gone);
        all.forEach((one, i) => {
          if (!one.lies) {
            const { p, v, r } = one;
            v.y -= (v.y > 0 ? 170 : 40) * dt;
            if (v.y < -13) v.y = -13;
            v.x *= 1 - 1.6 * dt;
            v.z *= 1 - 1.6 * dt;
            p.addScaledVector(v, dt);
            p.x += Math.sin(age * 5 + one.f) * 4 * dt;
            r.x += one.w * dt;
            r.y += one.w * 0.6 * dt;
            if (p.y <= 0.1 && v.y < 0) {
              p.y = 0.08 + (i % 7) * 0.012;
              r.set(-Math.PI / 2, 0, one.f);
              one.lies = true;
              left--;
            }
          }
          mesh.setMatrixAt(i, matrix.compose(one.p, turn.setFromEuler(one.r), whole));
        });
        mesh.instanceMatrix.needsUpdate = true;
      }
      if (gone < 1) return true;
      this.drop(mesh);
      return false;
    });
  }

  /** A small warm light that is gone at once. */
  flash(at: THREE.Vector3, size = 2) {
    if (calm()) return;
    const light = this.add(new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ map: blank(), color: 0xffd98a, transparent: true })));
    light.position.copy(at);
    void this.stage
      .tween(
        110,
        (t) => {
          light.scale.setScalar(0.4 + t * size);
          light.material.opacity = 0.9 * (1 - t);
        },
        ease.out,
      )
      .then(() => this.drop(light));
  }
}

/**
 * Goes through an effect in no time, unseen and unheard, and gets everything ready that it is drawn with. Otherwise the
 * picture would stand still for a moment when the thing comes down for the first time, of all moments.
 */
export async function rehearse(stage: Stage, effect: (fx: Effects) => Promise<void>): Promise<void> {
  const props: THREE.Object3D[] = [];
  const nowhere = Object.create(stage, {
    scene: { value: new THREE.Group() },
    frames: { value: new Set() },
    tween: {
      value: async (ms: number, step: (t: number, at: number) => void) => {
        step(0, 0);
        step(1, ms);
      },
    },
    wait: { value: async () => {} },
    shake: { value: () => {} },
    wake: { value: () => {} },
  }) as Stage;
  const fx = new Effects(nowhere);
  fx.add = (thing) => {
    fx.body.add(thing);
    props.push(thing);
    return thing;
  };
  // What is thrown away takes what it was drawn with along: not yet.
  fx.drop = (thing) => fx.body.remove(thing);
  sound.hush = true;
  try {
    await effect(fx);
    // What goes on beside the game is over soon after.
    for (let i = 0; i < 60; i++) await null;
  } finally {
    sound.hush = false;
  }
  for (const prop of props) prop.parent?.remove(prop);
  await stage.prepare(props);
  // The paints stay: with them the table remembers how such things are drawn. Shapes and pictures of their own go.
  for (const prop of props) discard(prop, { paints: false });
}
