/** How a session ends, for whoever has won it: see `ITEMS` in `src/shared/shop.ts`. The whole table sees it, and then the result. */
import * as THREE from 'three';
import { calm } from '../calm.ts';
import { sound } from '../sound.ts';
import { canvas, dot, nyonya, texture } from './draw.ts';
import { share } from './shared.ts';
import { makeLion, Scroll } from './lion.ts';
import { rehearse, type Effects } from './effects.ts';
import { makeOrange, type Home } from './home.ts';
import { sfx } from './sfx.ts';
import { clamp, ease, lerp, V, type Stage } from './stage.ts';

export interface Party {
  fx: Effects;
  /** How large things are: 1 where 23 centimetres of the table fill the screen from side to side. */
  k: number;
  /** All of it, or a short one. */
  full: boolean;
  /** The room, at a table from which one can see the window. */
  home?: Home | undefined;
}
/** Done when the result may be shown. What lies about then stays until the table is cleared. */
type Celebration = (party: Party) => Promise<void>;

const matte = (color: number, roughness = 0.7, more = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...more });
/** The part of the table that can be seen: its middle, its far and near edge there, and how wide it is. */
function inSight({ fx: { stage }, k }: Party) {
  const middle = stage.ground(0.5, 0.5) ?? V(0, 0, 0);
  const far = stage.ground(0.5, 0.04)?.z ?? -Infinity;
  const near = stage.ground(0.5, 0.97)?.z ?? Infinity;
  return { x: middle.x, z: clamp(middle.z, -6, 6), far: Math.max(far, middle.z - 26 * k), near: Math.min(near, middle.z + 20 * k), half: 11.4 * k };
}

// --- Rockets behind the window. Where no window is in sight, their light falls on the table. ---
let bursts: THREE.Texture[] | null = null;
const PAIRS = [['#ffd45e', '#e8527a'], ['#ff7a5c', '#ffe9b0'], ['#7fe0d2', '#ffd45e'], ['#f4a0ff', '#fff4d8']] as const;
const makeBursts = () =>
  PAIRS.map(([one, two]) =>
    share(texture(
      canvas(256, 256, (g) => {
        g.translate(128, 128);
        const glow = g.createRadialGradient(0, 0, 0, 0, 0, 126);
        glow.addColorStop(0, `${one}66`);
        glow.addColorStop(1, `${one}00`);
        g.fillStyle = glow;
        g.fillRect(-128, -128, 256, 256);
        for (let i = 0; i < 26; i++) {
          const a = i * 2.39996;
          const far = 74 + ((i * 7) % 5) * 11;
          for (let s = 0; s < 9; s++) dot(g, Math.cos(a) * far * (0.25 + s * 0.09), Math.sin(a) * far * (0.25 + s * 0.09) + s * s * 0.14, 0.7 + s * 0.3, i % 3 ? one : two);
        }
      }),
    )),
  );
const rockets: Celebration = async (party) => {
  const { fx, full, home, k } = party;
  const { stage } = fx;
  const n = full ? 7 : 3;
  sfx.win();
  sfx.rockets(n);
  if (home) {
    home.celebrate(n);
    return stage.wait(full ? 1100 : 500);
  }
  bursts ??= makeBursts();
  const { x, z, half, far, near } = inSight(party);
  for (let i = 0; i < (calm() ? 2 : n); i++)
    void stage.wait(i * 260).then(async () => {
      const light = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: bursts![i % bursts!.length]!, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
      light.rotation.x = -Math.PI / 2;
      // Over everything that lies there.
      light.position.set(x + (((i * 5) % 7) / 6 - 0.5) * half * 1.5, 5, lerp(far * 0.7, near * 0.5, ((i * 3) % 7) / 6) || z);
      light.renderOrder = 5;
      const size = (15 + ((i * 3) % 4) * 3) * k;
      await stage.tween(
        1150,
        (t) => {
          light.scale.setScalar(size * (0.25 + 0.75 * (1 - (1 - t) ** 3)));
          light.material.opacity = Math.min(1, t * 7) * (1 - t) ** 1.2;
        },
        ease.linear,
      );
      fx.drop(light);
    });
  await stage.wait(full ? 1100 : 500);
};

// --- Oranges, enough for everybody ---
const oranges: Celebration = async (party) => {
  const { fx, full, k } = party;
  const { stage } = fx;
  const { x, far, near, half } = inSight(party);
  const n = calm() ? 6 : full ? 26 : 12;
  sfx.win();
  const all = Array.from({ length: n }, (_, i) => {
    const r = (1.5 + ((i * 7) % 5) * 0.14) * k;
    const body = fx.add(makeOrange(r));
    // The fruit turns round its own middle.
    for (const part of body.children) part.position.y -= r * 0.86;
    const across = ((i * 0.618) % 1) * 2 - 1;
    body.position.set(x + across * half * 0.8, (7 + Math.random() * 9) * k, far - (3 + Math.random() * 5) * k);
    body.visible = false;
    return { body, r: r * 0.9, v: V((Math.random() - 0.5) * 12 * k, -Math.random() * 20, (30 + Math.random() * 44) * k), wait: i * 0.05 + Math.random() * 0.08, still: false };
  });
  const [turn, axis] = [new THREE.Quaternion(), V(0, 0, 0)];
  let landed = 0;
  fx.run((dt) => {
    let moving = false;
    for (const one of all) {
      if ((one.wait -= dt) > 0) {
        moving = true;
        continue;
      }
      one.body.visible = true;
      const { body, v, r } = one;
      if (one.still) continue;
      moving = true;
      v.y -= 240 * dt;
      body.position.addScaledVector(v, dt);
      if (body.position.y < r) {
        body.position.y = r;
        if (v.y < -30 && landed++ < 40) sfx.fruit(clamp(-v.y / 130, 0.2, 0.9));
        v.y = v.y < -22 ? -v.y * 0.36 : 0;
      }
      if (body.position.y <= r + 0.01) {
        const slow = Math.exp(-dt * 1.15);
        v.x *= slow;
        v.z *= slow;
      }
      // Nobody lets one fall off the table.
      if (Math.abs(body.position.x - x) > half * 0.92 && Math.sign(v.x) === Math.sign(body.position.x - x)) v.x *= -0.5;
      if (body.position.z > near - r * 1.4 && v.z > 0) v.z *= -0.4;
      const speed = Math.hypot(v.x, v.z);
      if (speed > 0.01) body.quaternion.premultiply(turn.setFromAxisAngle(axis.set(v.z / speed, 0, -v.x / speed), (speed * dt) / r));
      if (speed < 0.7 && v.y === 0) one.still = true;
    }
    // They push each other aside.
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const [a, b] = [all[i]!, all[j]!];
        if (a.wait > 0 || b.wait > 0) continue;
        const [dx, dz] = [b.body.position.x - a.body.position.x, b.body.position.z - a.body.position.z];
        const [far, want] = [Math.hypot(dx, dz) || 0.01, a.r + b.r];
        // Two that touch are not in each other's way: or they would nudge each other for ever, and the table never come to rest.
        if (far >= want - 0.01 || Math.abs(a.body.position.y - b.body.position.y) > want) continue;
        const push = (want - far) / 2 / far;
        for (const [one, way] of [[a, -1], [b, 1]] as const) {
          one.body.position.x += dx * push * way;
          one.body.position.z += dz * push * way;
          one.v.x += dx * push * way * 6;
          one.v.z += dz * push * way * 6;
          one.still = false;
        }
        moving = true;
      }
    return moving;
  });
  await stage.wait(full ? 2300 : 1100);
};

// --- Lo hei: everybody stands round the dish and tosses it, as high as they can ---
const SHREDS = [0xf07a2a, 0xf7f1e2, 0x4f9d4a, 0xf08aa6, 0xf4c542, 0xf7f1e2, 0x8a4b9c, 0xf07a2a, 0xe8604c] as const;
let paint: THREE.Texture | null = null;
const makeDish = () => {
  paint ??= share(texture(
    canvas(1024, 256, (g, w, h) => {
      g.fillStyle = '#fbf4e6';
      g.fillRect(0, 0, w, h);
      nyonya(g, 0, h * 0.62, w, h * 0.3, h * 0.3, '#17706c');
      g.fillStyle = '#f4c542';
      g.fillRect(0, h * 0.93, w, h * 0.07);
      g.fillRect(0, h * 0.58, w, h * 0.03);
    }),
  ));
  const outline = [[0, 0.5], [5.4, 0.5], [7.6, 0.95], [8.8, 1.7], [8.9, 1.55], [7.4, 0.55], [5.2, 0.05], [0, 0.05]].map(([x, y]) => new THREE.Vector2(x!, y!));
  const { uv, ...rest } = new THREE.LatheGeometry(outline, 56).attributes;
  const shape = new THREE.LatheGeometry(outline, 56);
  // The painting goes from the middle of the dish to its rim, and over it.
  for (let i = 0; i < uv.count; i++) {
    const [x, z] = [rest.position.getX(i), rest.position.getZ(i)];
    shape.attributes.uv.setY(i, clamp(Math.hypot(x, z) / 9, 0, 1) * -1 + 1);
  }
  const dish = new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ map: paint, roughness: 0.16, side: THREE.DoubleSide }));
  dish.castShadow = dish.receiveShadow = true;
  return dish;
};
const lohei: Celebration = async (party) => {
  const { fx, full, k } = party;
  const { stage } = fx;
  const { x, z } = inSight(party);
  const still = calm();
  const set = fx.add(new THREE.Group());
  set.scale.setScalar(k);
  set.position.set(x, 0, z);
  const dish = makeDish();
  set.add(dish);
  const n = still ? 160 : full ? 330 : 180;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.16, 3), matte(0xffffff, 0.62), n);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  set.add(mesh);
  const all = Array.from({ length: n }, (_, i) => {
    // Each kind has its own heap round the dish; the crackers lie on top of all.
    const cracker = i % 8 === 7;
    const kind = i % SHREDS.length;
    const a = ((kind + Math.random() * 0.9) / SHREDS.length) * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * 6.2;
    mesh.setColorAt(i, new THREE.Color(cracker ? 0xe2a23a : SHREDS[kind]!));
    return {
      p: V(Math.cos(a) * r, 0.75 + (1 - r / 7) * 1.9 * Math.random() + (cracker ? 0.5 : 0), Math.sin(a) * r),
      v: V(0, 0, 0),
      r: new THREE.Euler((Math.random() - 0.5) * 0.7, Math.random() * 6.3, (Math.random() - 0.5) * 0.7),
      w: V(0, 0, 0),
      size: cracker ? V(2.5, 1, 0.28) : V(1, 1, 0.75 + Math.random() * 0.5),
      flies: false,
    };
  });
  const [matrix, turn] = [new THREE.Matrix4(), new THREE.Quaternion()];
  const place = () => {
    all.forEach(({ p, r, size }, i) => mesh.setMatrixAt(i, matrix.compose(p, turn.setFromEuler(r), size)));
    mesh.instanceMatrix.needsUpdate = true;
  };
  place();
  /** Nobody will toss it again. */
  let tossed = false;
  fx.run((dt) => {
    let moving = false;
    for (const one of all) {
      if (!one.flies) continue;
      moving = true;
      const { p, v, r, w } = one;
      v.y -= 150 * dt;
      p.addScaledVector(v, dt);
      r.x += w.x * dt;
      r.y += w.y * dt;
      r.z += w.z * dt;
      const inside = Math.hypot(p.x, p.z) < 7;
      const floor = inside ? 0.8 + Math.random() * 0.8 : 0.1;
      if (p.y > floor || v.y > 0) continue;
      p.y = floor;
      r.set((Math.random() - 0.5) * (inside ? 0.6 : 0.1), r.y, (Math.random() - 0.5) * (inside ? 0.6 : 0.1));
      one.flies = false;
    }
    if (moving) place();
    // Once the last shred has come down there is nothing left to do here.
    return set.parent !== null && (moving || !tossed);
  });

  // Four pairs of chopsticks, from all sides of the table.
  const [lacquer, tip] = [matte(0xb3202a, 0.35), matte(0xf4c542, 0.35, { metalness: 0.4 })];
  const pairs = [0.5, 2.3, 3.7, 5.4].map((a) => {
    const pair = new THREE.Group();
    for (const side of [-1, 1]) {
      const stick = new THREE.Group();
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.15, 21, 10), lacquer);
      rod.position.y = 10.5;
      const end = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.27, 3, 10), tip);
      end.position.y = 19.8;
      rod.castShadow = end.castShadow = true;
      stick.add(rod, end);
      stick.rotation.z = side * 0.06;
      stick.position.x = side * 0.55;
      pair.add(stick);
    }
    const arm = new THREE.Group();
    arm.rotation.y = a;
    pair.rotation.x = 0.72;
    arm.add(pair);
    set.add(arm);
    return pair;
  });
  /** `far`: from the middle of the dish. `up`: how high the tips are. */
  const reach = (far: number, up: number) => pairs.forEach((pair, i) => pair.position.set(0, up + (i % 2) * 0.5, far + (i % 3) * 0.4));
  await stage.tween(
    320,
    (t) => {
      set.position.y = lerp(26, 0, ease.in(clamp(t * 1.6, 0, 1))) * k;
      reach(lerp(26, 3.2, t), lerp(9, 1.6, t));
    },
    ease.out,
  );
  sfx.china();
  stage.shake(0.5, 200);
  const times = full ? 3 : 1;
  if (still) {
    // Nobody tosses it for those who have asked for less movement. They look at it for as long as the tossing takes.
    tossed = true;
    return stage.wait((times - 1) * (110 + 170 + 330 + 60) + 110 + 170 + 420 + (full ? 700 : 400));
  }
  for (let nth = 0; nth < times; nth++) {
    const last = nth === times - 1;
    sfx.toss(full ? nth : 2);
    sound.say(last ? 'party.huat' : 'party.lohei', nth);
    await stage.tween(110, (t) => reach(3.2, lerp(1.6, 0.9, t)));
    for (const one of all) {
      if (Math.hypot(one.p.x, one.p.z) > 7.6) continue;
      one.flies = true;
      const wild = last ? 17 : 7 + nth * 3;
      one.v.set((Math.random() - 0.5) * wild + one.p.x * (last ? 1.5 : -0.2), (44 + nth * 13) * (0.45 + Math.random() * 0.6), (Math.random() - 0.5) * wild + one.p.z * (last ? 1.5 : -0.2));
      one.w.set((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 16);
    }
    await stage.tween(170, (t) => reach(lerp(3.2, 4.6, t), lerp(0.9, 9 + nth * 2.4, t)), ease.out);
    await stage.tween(last ? 420 : 330, (t) => reach(lerp(4.6, last ? 9 : 3.2, t), lerp(9 + nth * 2.4, last ? 5 : 1.6, t)), ease.inOut);
    if (!last) await stage.wait(60);
  }
  sfx.win();
  tossed = true;
  void stage.tween(420, (t) => reach(lerp(9, 34, t), lerp(5, 13, t)), ease.in).then(() => pairs.forEach((pair) => (pair.visible = false)));
  await stage.wait(full ? 700 : 400);
};

// --- A lion looks in ---
const lion: Celebration = async (party) => {
  const { fx, full, k } = party;
  const { stage } = fx;
  const { x, z, far, near } = inSight(party);
  const { eye } = stage;
  const made = makeLion();
  const { body, head } = made;
  /** How far one looks down on the table. From the side it stands up high, on its back legs; from above it comes over the edge. */
  const down = Math.atan2(eye.y - 6, eye.z - z);
  const stands = down < 0.5;
  // As large as there is room for: above the table, or on it from its horn to the end of the scroll.
  let fits = 1;
  let back = lerp(far, near, 0.3);
  if (stands) fits = clamp(stage.ceiling(-13) / (28.5 * k), 0.4, 1);
  else {
    const top = stage.ground(0.5, 0.01)?.z ?? -Infinity;
    const foot = stage.ground(0.5, 0.99)?.z ?? Infinity;
    /** Where on the table one sees something that is this high. */
    const seen = (y: number, z: number) => z - (y * (eye.z - z)) / (eye.y - y);
    for (; ; fits -= 0.05) {
      const u = k * fits;
      back = lerp(far, near, 0.3);
      while (back < near && seen(13.8 * u, back - 5 * u) < top) back += 0.5;
      if (fits < 0.5 || back + 19 * u < foot) break;
    }
  }
  const size = 1.02 * k * fits;
  body.scale.setScalar(size);
  fx.add(body);
  const wide = 4.3 * k * fits;
  const long = wide * 4;
  const home = stands ? V(x, long + 4.5 * k * fits, -13) : V(x, 6.4 * k * fits, back);
  const away = stands ? V(x, -9 * k, home.z - 3) : V(x, 8 * k, far - 13 * k);
  const up = stands ? -0.1 : -down * 0.72;
  if (stands) made.hang(1);
  /** Where it is between out of sight and here, where it looks, and how it nods. */
  const pose = (here: number, side: number, nod: number) => {
    body.position.lerpVectors(away, home, here);
    body.position.y += Math.abs(Math.sin(nod * Math.PI)) * 1.1 * k;
    head.rotation.set(up + Math.sin(nod * Math.PI * 2) * 0.1, side, side * -0.22);
    made.listen(Math.sin(nod * Math.PI * 2));
  };
  const blink = async () => {
    await stage.tween(90, (t) => made.blink(t));
    await stage.tween(130, (t) => made.blink(1 - t));
  };
  pose(0, 0, 0);
  sfx.drum(full ? 'xoxoxx*' : 'xx*', 0.12);
  await stage.tween(full ? 620 : 420, (t) => pose(t, 0, t * 2), ease.back);
  if (full) {
    // Left, right, and at whoever sits there.
    await stage.tween(330, (t) => pose(1, -0.55 * t, t));
    await blink();
    sfx.drum('oxx', 0.1);
    await stage.tween(420, (t) => pose(1, -0.55 + 1.1 * t, t));
    await stage.tween(260, (t) => pose(1, 0.55 * (1 - t), t));
    await blink();
  }
  sfx.drum('*', 0.1);
  stage.shake(0.7, 260);
  await stage.tween(190, (t) => made.open(0.06 + t * 0.94), ease.back);
  // Out comes the scroll, along the table, or straight down where one looks from the side.
  const scroll = new Scroll(wide, () => stage.wake());
  body.updateMatrixWorld(true);
  scroll.body.position.copy(head.localToWorld(V(0, -2.7, 5.4)));
  // Held out over whatever lies there.
  const lean = stands ? 0.12 : Math.acos(clamp((scroll.body.position.y - 3.9 * k * fits) / long, 0, 1));
  scroll.body.rotation.x = -lean;
  fx.add(scroll.body);
  sfx.win();
  await stage.tween(480, (t) => scroll.roll(t), ease.out);
  // It is pleased with itself.
  await stage.tween(
    full ? 700 : 400,
    (t) => {
      made.listen(Math.sin(t * Math.PI * 4) * (1 - t));
      head.rotation.z = Math.sin(t * Math.PI * 3) * 0.07 * (1 - t);
    },
    ease.linear,
  );
  await blink();
};

export const PARTIES: Record<string, Celebration> = { rockets, oranges, lohei, lion };
export const prepareParty = (stage: Stage, id: string): Promise<void> => rehearse(stage, (fx) => PARTIES[id]!({ fx, k: 1, full: true }));
