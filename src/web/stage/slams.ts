/**
 * What comes down on the table when somebody lays out something good: see `ITEMS` in `src/shared/shop.ts`. A look only; it
 * takes as long as the game has set aside for it (`src/games/slams.ts`), and whatever goes on longer does so beside the game.
 */
import * as THREE from 'three';
import { sound } from '../sound.ts';
import { makeBrokenBowl, makeCup } from './china.ts';
import { blank, canvas, dot, texture } from './draw.ts';
import { rehearse, type At, type Effects } from './effects.ts';
import { share } from './shared.ts';
import { sfx } from './sfx.ts';
import { ease, lerp, V, type Stage } from './stage.ts';

export interface Blow {
  fx: Effects;
  at: At;
  /** All of it, or only the blow itself: for those who have seen it. */
  full: boolean;
  /** How large things are: 1 where 23 centimetres of the table fill the screen from side to side. */
  k: number;
  /** Which way things roll off the table: -1 to the left. */
  side: 1 | -1;
  /** It has come down, this hard. */
  hit(power: number): void;
}
/** Done as soon as the game may go on. */
type Slam = (blow: Blow) => Promise<void>;

const matte = (color: number, roughness = 0.7, more = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...more });

// --- A bare hand ---
/** What it leaves in the dust. Painted once, for every hand that comes down. */
let print: THREE.Texture | null = null;
const palm = () =>
  (print ??= share(texture(canvas(256, 256, (g) => {
    g.strokeStyle = g.fillStyle = '#fff3d6';
    g.lineCap = 'round';
    dot(g, 128, 164, 47, '#fff3d6');
    dot(g, 112, 184, 35, '#fff3d6');
    dot(g, 148, 182, 33, '#fff3d6');
    for (const [x, y, tx, ty, wide] of [[90, 136, 74, 66, 25], [114, 128, 108, 40, 27], [140, 128, 146, 38, 27], [164, 138, 180, 62, 24], [96, 186, 42, 146, 27]] as const) {
      g.lineWidth = wide;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(tx, ty);
      g.stroke();
    }
  }))));
const hand: Slam = async ({ fx, at, k, hit }) => {
  const { stage } = fx;
  sfx.slam();
  hit(1);
  fx.ring(at, 17 * k);
  const left = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(13 * k, 13 * k), new THREE.MeshBasicMaterial({ map: palm(), transparent: true, depthWrite: false })));
  left.rotation.set(-Math.PI / 2, 0, 0.12);
  left.position.set(at.x, 0.09, at.z);
  void stage.tween(720, (t) => (left.material.opacity = 0.6 * (1 - t)), ease.in).then(() => fx.drop(left));
  stage.shake(1.3, 420);
  await stage.wait(260);
};

// --- The coffee cups jump ---
const cups: Slam = async ({ fx, at, k, full, hit }) => {
  const { stage } = fx;
  const n = full ? 5 : 3;
  const all = Array.from({ length: n }, (_, i) => {
    const cup = fx.add(makeCup());
    cup.scale.setScalar(0.86 * k);
    const a = (i / n) * Math.PI * 2 + 0.5;
    return { cup, a, x: at.x + Math.cos(a) * 5.4 * k, z: at.z + Math.sin(a) * 4.6 * k, turn: Math.random() * 6 };
  });
  await stage.tween(
    240,
    (t) => {
      for (const { cup, x, z, turn } of all) {
        cup.position.set(x, 24 * k * (1 - t), z);
        cup.rotation.y = turn;
      }
    },
    ease.in,
  );
  sfx.slam();
  hit(1.1);
  fx.ring(at, 18 * k);
  stage.shake(1.4, 420);
  const hops = async () => {
    for (const [high, ms] of full ? ([[7, 400], [3.4, 290], [1.3, 190]] as const) : ([[4.4, 320], [1.4, 190]] as const)) {
      await stage.tween(
        ms,
        (t) => {
          for (const [i, { cup, turn }] of all.entries()) {
            const up = high * (0.75 + ((i * 3) % 4) * 0.16) * k;
            cup.position.y = Math.sin(t * Math.PI) * up;
            cup.rotation.set(Math.sin(t * Math.PI) * 0.34 * (i % 2 ? 1 : -1), turn + t * 1.3, Math.sin(t * Math.PI) * 0.26 * (i % 3 ? 1 : -1));
          }
        },
        ease.linear,
      );
      for (const one of all) {
        one.turn += 1.3;
        void stage.wait(Math.random() * 70).then(() => sfx.cup(0.3 + high * 0.08));
      }
    }
    await stage.wait(full ? 240 : 60);
    // Off they go, each its own way.
    await stage.tween(
      420,
      (t) => {
        for (const { cup, a, x, z, turn } of all) {
          cup.position.set(x + Math.cos(a) * 20 * k * t, Math.sin(t * Math.PI) * 6 * k, z + Math.sin(a) * 26 * k * t);
          cup.rotation.set(0, turn + t * 3, -Math.cos(a) * t * 1.2);
        }
      },
      ease.linear,
    );
    for (const { cup } of all) fx.drop(cup);
  };
  void hops();
  await stage.wait(360);
};

// --- A durian falls ---
const spike = new THREE.ConeGeometry(0.62, 1.5, 6);
function makeDurian(): THREE.Group {
  const durian = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(5, 32, 24), matte(0x7f8f2c, 0.75));
  body.scale.set(1, 1.18, 1);
  body.castShadow = true;
  const n = 260;
  const spikes = new THREE.InstancedMesh(spike.clone(), matte(0xa3b23c, 0.6), n);
  const [matrix, turn, whole, up] = [new THREE.Matrix4(), new THREE.Quaternion(), V(1, 1, 1), V(0, 1, 0)];
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const [a, r] = [i * 2.39996, Math.sqrt(1 - y * y)];
    const way = V(Math.cos(a) * r, y, Math.sin(a) * r);
    spikes.setMatrixAt(i, matrix.compose(V(way.x * 5.5, way.y * 6.45, way.z * 5.5), turn.setFromUnitVectors(up, way), whole));
    spikes.setColorAt(i, new THREE.Color(i % 3 ? 0xa3b23c : 0xb6bf55));
  }
  spikes.castShadow = true;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.8, 3.2, 10), matte(0x6b4a26, 0.9));
  stem.position.y = 7.4;
  stem.rotation.z = 0.15;
  stem.castShadow = true;
  durian.add(body, spikes, stem);
  return durian;
}
const durian: Slam = async ({ fx, at, k, side, full, hit }) => {
  const { stage } = fx;
  const size = (full ? 1 : 0.62) * k;
  const lies = 5.6 * size;
  const thing = fx.add(makeDurian());
  thing.scale.setScalar(size);
  await stage.tween(
    full ? 400 : 260,
    (t) => {
      thing.position.set(at.x, lerp(56 * k, lies, t), at.z);
      thing.rotation.set(t * 1.3, t * 2, 0.4);
    },
    ease.in,
  );
  sfx.durian(full ? 1 : 0.7);
  hit(full ? 1.5 : 1);
  fx.ring(at, (full ? 23 : 15) * k);
  if (full) fx.cracks(at, 24 * k);
  stage.shake(full ? 2.8 : 1.4, full ? 620 : 380);
  const rest = async () => {
    await stage.tween(
      full ? 560 : 300,
      (t) => {
        thing.position.y = lies + Math.abs(Math.sin(t * Math.PI * (full ? 2 : 1))) * 3.2 * size * (1 - t) ** 1.5;
        thing.rotation.set(1.3 + t * 0.3, 2 + t * 0.5, 0.4 + t * 0.2);
      },
      ease.linear,
    );
    await stage.wait(full ? 380 : 40);
    // Too round to stay: it rolls off the table.
    const from = thing.rotation.z;
    await stage.tween(
      full ? 760 : 480,
      (t) => {
        const far = t * 26 * k;
        thing.position.set(at.x + side * far, lies + Math.abs(Math.sin(far * 0.9)) * 0.35 * size, at.z + far * 0.16);
        thing.rotation.set(1.6, 2.5, from - (side * far) / lies);
      },
      ease.in,
    );
    fx.drop(thing);
  };
  void rest();
  await stage.wait(full ? 400 : 260);
};

// --- Grandmother's slipper ---
function makeSlipper(): { body: THREE.Group; sole: THREE.Shape } {
  const body = new THREE.Group();
  const sole = new THREE.Shape()
    .moveTo(-2.4, -8)
    .bezierCurveTo(-3.4, -10.6, 3.4, -10.6, 2.7, -7.4)
    .bezierCurveTo(2.2, -3, 3.9, 0, 4, 4.4)
    .bezierCurveTo(4.1, 9.4, 0.6, 10.4, -1.6, 9.6)
    .bezierCurveTo(-4.6, 8.4, -3.9, 3, -3.3, 0)
    .bezierCurveTo(-2.8, -3, -2, -5, -2.4, -8);
  for (const [z, depth, colour] of [[0, 0.55, 0x2b62c4], [0.75, 0.45, 0xf7f5ee]] as const) {
    const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(sole, { depth, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 2, curveSegments: 20 }), matte(colour, 0.75));
    slab.position.z = z;
    slab.castShadow = slab.receiveShadow = true;
    body.add(slab);
  }
  const strap = matte(0x2b62c4, 0.55);
  for (const side of [-1, 1]) {
    const band = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(V(-0.2, 6.2, 1.3), V(side * 1.9 + 0.1, 5.2, 4.2), V(side * 3.3 + 0.2, -0.6, 1.2)), 22, 0.42, 10), strap);
    band.castShadow = true;
    body.add(band);
  }
  return { body, sole };
}
const slipper: Slam = async ({ fx, at, k, side, full, hit }) => {
  const { stage } = fx;
  const { body, sole } = makeSlipper();
  const size = (full ? 1 : 0.8) * k;
  fx.add(body).scale.setScalar(size);
  // Swung from the shoulder: it comes over and lands flat.
  await stage.tween(
    full ? 330 : 230,
    (t) => {
      const a = lerp(2.2, 0, t);
      body.position.set(at.x + lerp(5, 0, t) * k, (0.2 + Math.sin(a) * 15) * k, at.z + (lerp(20, 0, t) + (1 - Math.cos(a)) * 5) * k);
      body.rotation.set(-Math.PI / 2 + a, 0, 0.35);
    },
    ease.in,
  );
  sfx.slipper();
  hit(1.15);
  fx.ring(at, 19 * k);
  stage.shake(full ? 1.9 : 1.3, 480);
  const print = fx.add(new THREE.Mesh(new THREE.ShapeGeometry(sole, 20), new THREE.MeshBasicMaterial({ map: blank(), color: 0x062b29, transparent: true, opacity: 0.42, depthWrite: false })));
  print.position.set(at.x, 0.07, at.z);
  print.rotation.set(-Math.PI / 2, 0, 0.35);
  print.scale.setScalar(size);
  const rest = async () => {
    await stage.wait(full ? 420 : 180);
    await stage.tween(
      full ? 420 : 300,
      (t) => {
        // Back to where it came from: grandmother is not done yet.
        body.position.set(at.x + side * 30 * t * k, (0.2 + Math.sin(t * Math.PI * 0.6) * 11) * k, at.z + t * 9 * k);
        body.rotation.set(-Math.PI / 2 + t * 1.1, side * t * 0.9, 0.35 - side * t * 2.4);
      },
      ease.in,
    );
    fx.drop(body);
    await stage.wait(full ? 700 : 100);
    await stage.tween(500, (t) => (print.material.opacity = 0.42 * (1 - t)));
    fx.drop(print);
  };
  void rest();
  await stage.wait(full ? 380 : 260);
};

// --- Fire crackers, until the table is red with paper ---
const PAPER = [0xc3202a, 0xd8303a, 0xb51a24, 0xe04a48, 0xc3202a, 0xf4c542];
const crackers: Slam = async ({ fx, at, k, full, hit }) => {
  const { stage } = fx;
  const string = fx.add(new THREE.Group());
  const [red, gold] = [matte(0xd3262c, 0.55), matte(0xf4c542, 0.4, { metalness: 0.3 })];
  const n = full ? 20 : 8;
  const sticks = Array.from({ length: n }, (_, i) => {
    const stick = new THREE.Group();
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 3.1, 12), red);
    tube.castShadow = true;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.64, 0.4, 12), gold);
    cap.position.y = 1.4;
    stick.add(tube, cap);
    const side = i % 2 ? 1 : -1;
    stick.position.set(side * 1.15, i * 1.02 + 1.4, (i % 3) * 0.35 - 0.3);
    stick.rotation.z = side * 0.62;
    string.add(stick);
    return stick;
  });
  string.scale.setScalar(0.9 * k);
  await stage.tween(260, (t) => string.position.set(at.x, lerp(46, 1.2, t) * k, at.z), ease.in);
  sfx.crackers(full ? 1.1 : 0.5);
  stage.shake(full ? 1.1 : 0.7, full ? 1200 : 500);
  hit(0.8);
  const burn = async () => {
    for (const [i, stick] of sticks.entries()) {
      const where = stick.getWorldPosition(V(0, 0, 0));
      stick.visible = false;
      fx.flash(where, (1.6 + Math.random() * 1.6) * k);
      if (i % 3 === 0) {
        fx.scraps(where, { n: full ? 64 : 40, colours: PAPER, up: 30, out: 46 * k, stay: full ? 2.4 : 1.3 });
        if (i > 0) hit(0.35 + Math.random() * 0.25);
      }
      string.position.y -= 0.92 * k;
      await stage.wait(48);
    }
    fx.drop(string);
  };
  void burn();
  await stage.wait(full ? 560 : 300);
};

// --- A bowl breaks, which brings peace: 碎碎平安. It is mended with gold, and so is the table. ---
const SHARDS = 7;
const mend: Slam = async ({ fx, at, k, full, hit }) => {
  const { stage } = fx;
  const { body, shards, gold } = makeBrokenBowl(SHARDS);
  fx.add(body).scale.setScalar(0.92 * k);
  await stage.tween(
    full ? 340 : 240,
    (t) => {
      body.position.set(at.x, 40 * k * (1 - t), at.z);
      body.rotation.y = t * 1.6;
    },
    ease.in,
  );
  sfx.shatter();
  hit(1.2);
  fx.cracks(at, (full ? 32 : 22) * k, true);
  fx.ring(at, 21 * k);
  stage.shake(2.1, 520);
  const lies = shards.map(({ home }, i) => {
    const a = Math.atan2(home.x, home.z);
    const far = 7 + ((i * 5) % 4) * 1.5;
    return { p: V(Math.sin(a) * far, 0.7, Math.cos(a) * far), r: new THREE.Euler(1.2 + (i % 3) * 0.7, a + 0.6, (i % 2 ? 1 : -1) * 1.1) };
  });
  /** 0: whole. 1: all over the table. */
  const apart = (t: number, high: number) =>
    shards.forEach(({ piece, home }, i) => {
      const { p, r } = lies[i]!;
      piece.position.lerpVectors(home, p, t);
      piece.position.y += Math.sin(t * Math.PI) * high;
      piece.rotation.set(r.x * t, r.y * t, r.z * t);
    });
  const rest = async () => {
    await stage.tween(full ? 420 : 340, (t) => apart(t, 4.5), ease.out);
    if (!full) {
      await stage.wait(200);
      await stage.tween(260, (t) => body.scale.setScalar(0.92 * k * (1 - t)), ease.in);
      return fx.drop(body);
    }
    await stage.wait(160);
    sfx.mend();
    sound.say('slam.mend', 0);
    await stage.tween(520, (t) => apart(1 - t, 5.5), ease.inOut);
    await stage.tween(260, (t) => (gold.opacity = t));
    // Better than before.
    await stage.tween(
      620,
      (t) => {
        body.rotation.y = 1.6 + t * 2.2;
        body.position.y = Math.sin(t * Math.PI) * 2.4 * k;
      },
      ease.inOut,
    );
    await stage.tween(420, (t) => (body.position.y = t * 52 * k), ease.in);
    fx.drop(body);
  };
  void rest();
  await stage.wait(full ? 420 : 280);
};

export const SLAMS: Record<string, Slam> = { hand, cups, durian, slipper, crackers, mend };
export function prepareSlam(stage: Stage, id: string): Promise<void> {
  // Whatever comes down, things jump and rattle: that sound is got ready too.
  sfx.warm();
  return rehearse(stage, (fx) => SLAMS[id]!({ fx, at: { x: 0, z: 0 }, k: 1, full: true, side: 1, hit() {} }));
}
