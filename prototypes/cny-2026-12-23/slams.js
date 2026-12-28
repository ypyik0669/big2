// What a slam on the table looks like. Each effect is a look only: it changes nothing about the game.
import * as THREE from 'three';
import { ease, lerp, calm } from './stage.js';
import { canvas, texture } from './faces.js';
import { sfx } from './sfx.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** A ring of dust running out over the table. */
function ring(stage, at, size = 17, colour = 0xfff3d6) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 64), new THREE.MeshBasicMaterial({ color: colour, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(at.x, 0.12, at.z);
  stage.scene.add(m);
  stage.tween(520, (t) => {
    m.scale.setScalar(1 + t * size);
    m.material.opacity = 0.7 * (1 - t);
  }, ease.out).then(() => stage.scene.remove(m));
}

/** Cracks that run out from the blow, then heal. With `gold` they are mended the way a treasured bowl is. */
function cracks(stage, at, size = 24, gold = false) {
  const seed = Math.random() * 1e9;
  const drawn = (colour, wider) => {
  // The same cracks again, in another colour.
  let s = seed;
  const random = () => ((s = (s * 16807 + 11) % 2147483647) / 2147483647);
  return canvas(512, 512, (g) => {
    g.strokeStyle = colour;
    g.lineCap = 'round';
    const run = (x, y, a, w, n) => {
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
  });
  };
  const layer = (c, y) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: texture(c), transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(at.x, y, at.z);
    stage.scene.add(m);
    return m;
  };
  const dark = layer(drawn('rgb(6 20 20 / 0.85)', 0), 0.05);
  stage.tween(110, (t) => dark.scale.setScalar(0.3 + 0.7 * t), ease.out);
  const fade = (m, after, ms) => stage.wait(after).then(() => stage.tween(ms, (t) => (m.material.opacity = 1 - t))).then(() => stage.scene.remove(m));
  if (!gold) return void fade(dark, 1500, 700);
  const seam = layer(drawn('#ffd45e', 3), 0.07);
  seam.material.opacity = 0;
  stage.wait(620).then(() => stage.tween(420, (t) => (seam.material.opacity = t)));
  fade(dark, 1100, 200);
  fade(seam, 2300, 900);
}

/** Scraps of paper that burst out and flutter down. */
function scraps(stage, at, { n = 90, colours = [0xc9252b, 0xe0383d, 0xf4c542], up = 60, out = 34 } = {}) {
  if (calm) n = 12;
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.75, 0.55), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 }), n);
  mesh.frustumCulled = false;
  const all = Array.from({ length: n }, (_, i) => {
    mesh.setColorAt(i, new THREE.Color(colours[i % colours.length]));
    const a = Math.random() * 6.28;
    const s = Math.random() ** 0.6 * out;
    return { p: at.clone().add(V((Math.random() - 0.5) * 3, 1, (Math.random() - 0.5) * 3)), v: V(Math.cos(a) * s, up * (0.4 + Math.random()), Math.sin(a) * s), r: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0), w: 6 + Math.random() * 14, f: Math.random() * 6 };
  });
  stage.scene.add(mesh);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = V(1, 1, 1);
  let age = 0;
  const step = (dt) => {
    age += dt;
    all.forEach((s, i) => {
      if (s.p.y > 0.1 || s.v.y > 0) {
        s.v.y -= (s.v.y > 0 ? 170 : 40) * dt;
        if (s.v.y < -13) s.v.y = -13;
        s.v.x *= 1 - 1.6 * dt;
        s.v.z *= 1 - 1.6 * dt;
        s.p.addScaledVector(s.v, dt);
        s.p.x += Math.sin(age * 5 + s.f) * 4 * dt;
        s.r.x += s.w * dt;
        s.r.y += s.w * 0.6 * dt;
        if (s.p.y <= 0.1) {
          s.p.y = 0.1;
          s.r.set(-Math.PI / 2, 0, s.f);
        }
      }
      m.compose(s.p, q.setFromEuler(s.r), one);
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (age > 3.6) {
      stage.frames.delete(step);
      stage.scene.remove(mesh);
    }
  };
  stage.frames.add(step);
}

function makeSlipper() {
  const slipper = new THREE.Group();
  const sole = new THREE.Shape();
  sole.moveTo(-2.4, -8);
  sole.bezierCurveTo(-3.4, -10.6, 3.4, -10.6, 2.7, -7.4);
  sole.bezierCurveTo(2.2, -3, 3.9, 0, 4, 4.4);
  sole.bezierCurveTo(4.1, 9.4, 0.6, 10.4, -1.6, 9.6);
  sole.bezierCurveTo(-4.6, 8.4, -3.9, 3, -3.3, 0);
  sole.bezierCurveTo(-2.8, -3, -2, -5, -2.4, -8);
  const slab = (z, depth, colour) => {
    const m = new THREE.Mesh(new THREE.ExtrudeGeometry(sole, { depth, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 2, curveSegments: 20 }), new THREE.MeshStandardMaterial({ color: colour, roughness: 0.75 }));
    m.position.z = z;
    m.castShadow = true;
    slipper.add(m);
  };
  slab(0, 0.55, 0x2b62c4);
  slab(0.75, 0.45, 0xf7f5ee);
  const strap = new THREE.MeshStandardMaterial({ color: 0x2b62c4, roughness: 0.55 });
  for (const side of [-1, 1]) {
    const curve = new THREE.QuadraticBezierCurve3(V(-0.2, 6.2, 1.3), V(side * 1.9 + 0.1, 5.2, 4.2), V(side * 3.3 + 0.2, -0.6, 1.2));
    const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 22, 0.42, 10), strap);
    m.castShadow = true;
    slipper.add(m);
  }
  return slipper;
}
function makeDurian() {
  const durian = new THREE.Group();
  const husk = new THREE.MeshStandardMaterial({ color: 0x7f8f2c, roughness: 0.75 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(5, 32, 24), husk);
  body.scale.set(1, 1.18, 1);
  body.castShadow = true;
  durian.add(body);
  const n = 260;
  const spikes = new THREE.InstancedMesh(new THREE.ConeGeometry(0.62, 1.5, 6), new THREE.MeshStandardMaterial({ color: 0xa3b23c, roughness: 0.6 }), n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = V(1, 1, 1);
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const a = i * 2.39996;
    const r = Math.sqrt(1 - y * y);
    const d = V(Math.cos(a) * r, y, Math.sin(a) * r);
    m.compose(V(d.x * 5.5, d.y * 6.45, d.z * 5.5), q.setFromUnitVectors(V(0, 1, 0), d), one);
    spikes.setMatrixAt(i, m);
  }
  spikes.castShadow = true;
  durian.add(spikes);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.8, 3.2, 10), new THREE.MeshStandardMaterial({ color: 0x6b4a26, roughness: 0.9 }));
  stem.position.y = 7.4;
  stem.rotation.z = 0.15;
  durian.add(stem);
  return durian;
}
function makeCrackers() {
  const string = new THREE.Group();
  const red = new THREE.MeshStandardMaterial({ color: 0xd3262c, roughness: 0.55 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xf4c542, roughness: 0.4, metalness: 0.3 });
  string.sticks = [];
  for (let i = 0; i < 22; i++) {
    const stick = new THREE.Group();
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 3.1, 12), red);
    tube.castShadow = true;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.64, 0.4, 12), gold);
    cap.position.y = 1.4;
    stick.add(tube, cap);
    const side = i % 2 ? 1 : -1;
    stick.position.set(side * 1.15, -i * 1.02, (i % 3) * 0.35 - 0.3);
    stick.rotation.z = side * 0.62;
    string.add(stick);
    string.sticks.push(stick);
  }
  return string;
}

const flash = (stage, at, size = 7) => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true }));
  m.position.copy(at);
  stage.scene.add(m);
  stage.tween(90, (t) => {
    m.scale.setScalar(0.5 + t * size * 0.35);
    m.material.opacity = 1 - t;
  }, ease.out).then(() => stage.scene.remove(m));
};

/** Each one hits at `at`, and calls `hit(power)` at that moment. Resolves when the table may be used again. */
export const SLAMS = {
  hand: {
    name: '徒手一拍',
    note: '人人都有',
    async run(stage, at, hit) {
      sfx.slam();
      hit(1);
      ring(stage, at);
      stage.shake(1.3, 420);
      await stage.wait(700);
    },
  },
  mend: {
    name: '碎碎平安',
    note: '桌子裂开，再用金线补好',
    async run(stage, at, hit) {
      sfx.break();
      hit(1.3);
      cracks(stage, at, 34, true);
      ring(stage, at, 21);
      stage.shake(2.2, 520);
      await stage.wait(640);
      sfx.mend();
      sfx.say('岁岁平安');
      await stage.wait(700);
    },
  },
  slipper: {
    name: '阿嬷的拖鞋',
    note: '啪！桌上留下鞋印',
    async run(stage, at, hit) {
      const slipper = makeSlipper();
      stage.scene.add(slipper);
      const pose = (t) => {
        const a = lerp(2.2, 0, t);
        slipper.position.set(at.x + lerp(5, 0, t), 1.2 + Math.sin(a) * 15, at.z + lerp(20, 0, t) + (1 - Math.cos(a)) * 5);
        slipper.rotation.set(-Math.PI / 2 + a, 0, 0.35);
      };
      await stage.tween(330, pose, ease.in);
      sfx.slipper();
      hit(1.15);
      ring(stage, at, 19);
      stage.shake(1.9, 480);
      const mark = slipper.children[0].clone();
      mark.material = new THREE.MeshBasicMaterial({ color: 0x062b29, transparent: true, opacity: 0.4, depthWrite: false });
      mark.scale.z = 0.02;
      mark.position.set(at.x, 0.07, at.z);
      mark.rotation.set(-Math.PI / 2, 0, 0.35);
      mark.castShadow = false;
      stage.scene.add(mark);
      await stage.wait(420);
      await stage.tween(420, (t) => {
        slipper.position.y = 1.2 + t * t * 40;
        slipper.position.z = at.z + t * 26;
        slipper.rotation.x = -Math.PI / 2 + t * 1.5;
      }, ease.linear);
      stage.scene.remove(slipper);
      stage.wait(900).then(() => stage.tween(600, (t) => (mark.material.opacity = 0.4 * (1 - t)))).then(() => stage.scene.remove(mark));
    },
  },
  durian: {
    name: '榴莲落地',
    note: '桌面都砸裂',
    async run(stage, at, hit) {
      const durian = makeDurian();
      stage.scene.add(durian);
      await stage.tween(430, (t) => {
        durian.position.set(at.x, lerp(52, 5.6, t), at.z);
        durian.rotation.set(t * 1.3, t * 2, 0.4);
      }, ease.in);
      sfx.durian();
      hit(1.5);
      ring(stage, at, 23);
      cracks(stage, at);
      stage.shake(2.8, 620);
      await stage.tween(560, (t) => {
        durian.position.y = 5.6 + Math.abs(Math.sin(t * Math.PI * 2)) * 3.2 * (1 - t) ** 1.5;
        durian.rotation.set(1.3 + t * 0.3, 2 + t * 0.5, 0.4 + t * 0.2);
      }, ease.linear);
      await stage.wait(620);
      await stage.tween(360, (t) => durian.scale.setScalar(Math.max(0.001, 1 - t)), ease.in);
      stage.scene.remove(durian);
    },
  },
  crackers: {
    name: '满地红',
    note: '红纸屑落满桌',
    async run(stage, at, hit) {
      const string = makeCrackers();
      string.position.set(at.x, 40, at.z - 1);
      stage.scene.add(string);
      await stage.tween(300, (t) => (string.position.y = lerp(48, 23.4, t)), ease.in);
      sfx.crackers();
      hit(0.8);
      stage.shake(1.1, 1200);
      const n = string.sticks.length;
      for (let i = 0; i < n; i++) {
        const stick = string.sticks[n - 1 - i];
        const where = stick.getWorldPosition(V(0, 0, 0));
        stick.visible = false;
        flash(stage, where, 6 + Math.random() * 6);
        if (i % 3 === 0) {
          scraps(stage, where, { n: 26, up: 26, out: 30 });
          hit(0.35 + Math.random() * 0.3);
        }
        string.position.y -= 0.9;
        await stage.wait(48);
      }
      stage.scene.remove(string);
      await stage.wait(300);
    },
  },
};
