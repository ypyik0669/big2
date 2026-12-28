// The things that lie on the table: cards, mahjong tiles, melon seeds, the biscuit tin, the slingshot.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { C } from './stage.js';
import * as F from './faces.js';

const matte = (color, roughness = 0.7, more = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...more });

// --- Cards: 6.3 × 8.8 cm ---
export const CARD = { w: 6.3, h: 8.8 };
const cardShape = (() => {
  const { w, h } = CARD;
  const r = 0.5;
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -h / 2);
  s.lineTo(w / 2 - r, -h / 2);
  s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  s.lineTo(w / 2, h / 2 - r);
  s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  s.lineTo(-w / 2 + r, h / 2);
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  s.lineTo(-w / 2, -h / 2 + r);
  s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  return s;
})();
const cardFront = new THREE.ShapeGeometry(cardShape, 6);
{
  const { position, uv } = cardFront.attributes;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, position.getX(i) / CARD.w + 0.5, position.getY(i) / CARD.h + 0.5);
}
const cardEdge = new THREE.ExtrudeGeometry(cardShape, { depth: 0.07, bevelEnabled: false, curveSegments: 6 });
cardEdge.translate(0, 0, -0.035);
const edgeMaterial = matte(0xf3ead6);
const faces = new Map();
const printed = (key, draw) => {
  if (!faces.has(key)) faces.set(key, new THREE.MeshStandardMaterial({ map: F.texture(draw()), roughness: 0.42 }));
  return faces.get(key);
};
/** A card standing on its own middle, its face towards +z. */
export function makeCard(rank, suit) {
  const card = new THREE.Group();
  const front = new THREE.Mesh(cardFront, printed(`${rank}.${suit}`, () => F.cardFace(rank, suit)));
  const back = new THREE.Mesh(cardFront, printed('back', F.cardBack));
  front.position.z = 0.04;
  back.position.z = -0.04;
  back.rotation.y = Math.PI;
  const edge = new THREE.Mesh(cardEdge, edgeMaterial);
  edge.castShadow = true;
  front.receiveShadow = back.receiveShadow = true;
  card.add(front, back, edge);
  card.userData.front = front;
  return card;
}
/** Shows what a card is, or with no rank hides it: both sides are backs then. */
export const turnUp = (card, rank, suit) => {
  card.userData.front.material = rank === undefined ? printed('back', F.cardBack) : printed(`${rank}.${suit}`, () => F.cardFace(rank, suit));
};

// --- Mahjong tiles: 2.6 × 3.5 × 1.9 cm ---
export const TILE = { w: 2.6, h: 3.5, d: 1.9 };
const tileShape = new RoundedBoxGeometry(TILE.w, TILE.h, TILE.d, 4, 0.3);
export const tileBacks = {
  teal: { name: '孔雀绿', base: 0x0f6e68, dots: ['#e8527a', '#f4c542'] },
  pink: { name: '娘惹粉', base: 0xe06a8c, dots: ['#fffbf0', '#0e5a57'] },
  bamboo: { name: '老竹背', base: 0xb98544, dots: null },
};
const backColour = { value: new THREE.Color(tileBacks.teal.base) };
/** Ivory in front, coloured behind, with a sharp line between them: two sheets joined with a dovetail. */
function twoTone(material) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBack = backColour;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float vDeep;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvDeep = position.z;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vDeep;\nuniform vec3 uBack;')
      .replace('#include <map_fragment>', '#include <map_fragment>\nfloat isBack = 1.0 - smoothstep(-0.26, -0.22, vDeep);\ndiffuseColor.rgb = mix(diffuseColor.rgb, uBack, isBack);');
  };
  return material;
}
const ivory = twoTone(new THREE.MeshPhysicalMaterial({ color: 0xfdf6e4, roughness: 0.3, clearcoat: 0.5, clearcoatRoughness: 0.25 }));
const backTexture = () => {
  const { dots } = current;
  return F.texture(
    F.canvas(256, 344, (g, w, h) => {
      g.fillStyle = '#fff';
      g.fillStyle = '#' + new THREE.Color(current.base).getHexString();
      g.fillRect(0, 0, w, h);
      if (!dots) {
        // Bamboo: long fibres.
        for (let i = 0; i < 900; i++) {
          g.fillStyle = `rgb(${i % 2 ? '70 40 10' : '255 220 160'} / 0.09)`;
          g.fillRect(Math.random() * w, Math.random() * h - 60, 1.5, 60 + Math.random() * 180);
        }
        return;
      }
      for (let y = 0; y <= 4; y++)
        for (let x = 0; x <= 3; x++) {
          g.beginPath();
          g.arc((x * w) / 3, (y * h) / 4, 25, 0, 7);
          g.fillStyle = dots[0];
          g.fill();
          g.beginPath();
          g.arc(((x + 0.5) * w) / 3, ((y + 0.5) * h) / 4, 9, 0, 7);
          g.fillStyle = dots[1];
          g.fill();
        }
    }),
  );
};
let current = tileBacks.teal;
const backMaterial = new THREE.MeshPhysicalMaterial({ map: backTexture(), roughness: 0.32, clearcoat: 0.5, clearcoatRoughness: 0.25 });
export function wearBack(id) {
  current = tileBacks[id];
  backColour.value.set(current.base);
  backMaterial.map.dispose();
  backMaterial.map = backTexture();
  backMaterial.needsUpdate = true;
}
const tileFaces = new Map();
export function faceOf(kind) {
  if (!tileFaces.has(kind)) {
    const paint = F.tilePaint(kind);
    const relief = F.texture(F.carved(paint, 2), { srgb: false });
    const material = new THREE.MeshPhysicalMaterial({ map: F.texture(F.onIvory(paint)), normalMap: relief, roughness: 0.5, specularIntensity: 0.55 });
    material.userData.relief = relief;
    tileFaces.set(kind, material);
  }
  return tileFaces.get(kind);
}
/** A tile standing on its own middle, its face towards +z. */
export function makeTile(kind) {
  const tile = new THREE.Mesh(tileShape, [ivory, ivory, ivory, ivory, faceOf(kind), backMaterial]);
  tile.castShadow = tile.receiveShadow = true;
  tile.userData.kind = kind;
  return tile;
}

// --- Melon seeds: what is kept score with. Red and black, as in the biscuit tin every New Year. ---
const seedShape = new THREE.SphereGeometry(0.5, 12, 8);
seedShape.scale(0.72, 0.26, 1);
{
  const p = seedShape.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    p.setX(i, p.getX(i) * (1 - Math.max(0, z) * 1.1));
  }
  seedShape.computeVertexNormals();
}
export class Seeds {
  constructor(max) {
    this.mesh = new THREE.InstancedMesh(seedShape, new THREE.MeshPhysicalMaterial({ roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.3 }), max);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.all = Array.from({ length: max }, (_, i) => ({ on: false, p: new THREE.Vector3(0, -50, 0), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), rest: 0, floor: 0.14, life: Infinity }));
    this.all.forEach((_, i) => this.mesh.setColorAt(i, new THREE.Color(i % 4 === 0 ? 0x2a2320 : i % 3 === 0 ? 0x9c1b20 : 0xb8242a)));
    this.next = 0;
  }
  /** Lays or throws one seed. Without a speed it lies still. `home`: where it is swept to once it has come to rest. */
  put(p, v = null, life = Infinity, floor = 0.14, home = null) {
    const s = this.all[this.next++ % this.all.length];
    s.on = true;
    s.p.copy(p);
    s.v.copy(v ?? { x: 0, y: 0, z: 0 });
    s.r.set(0, Math.random() * 6.3, 0);
    s.w.set((Math.random() - 0.5) * 24, (Math.random() - 0.5) * 24, (Math.random() - 0.5) * 24).multiplyScalar(v ? 1 : 0);
    s.life = life;
    s.floor = floor;
    s.moving = !!v;
    s.home = home;
    s.wait = 0.25 + Math.random() * 0.35;
    return s;
  }
  step(dt) {
    const m = (this.m ??= new THREE.Matrix4());
    const q = (this.q ??= new THREE.Quaternion());
    const one = (this.one ??= new THREE.Vector3(1, 1, 1));
    this.all.forEach((s, i) => {
      if (s.on && s.moving) {
        s.v.y -= 300 * dt;
        s.p.addScaledVector(s.v, dt);
        s.r.x += s.w.x * dt;
        s.r.y += s.w.y * dt;
        s.r.z += s.w.z * dt;
        if (s.p.y < s.floor) {
          s.p.y = s.floor;
          s.v.y = s.v.y < -30 ? -s.v.y * 0.3 : 0;
          s.v.x *= 0.62;
          s.v.z *= 0.62;
          s.w.multiplyScalar(0.4);
          if (s.v.y === 0) {
            s.r.x = s.r.z = 0;
            if (Math.hypot(s.v.x, s.v.z) < 4) s.moving = false;
          }
        }
      }
      if (s.on && s.home && !s.moving && (s.wait -= dt) < 0) {
        const k = 1 - Math.exp(-dt * 7);
        s.p.lerp(s.home, k);
        if (s.p.distanceTo(s.home) < 2.5) s.on = false;
      }
      if (s.on && (s.life -= dt) < 0) s.on = false;
      m.compose(s.p, q.setFromEuler(s.r), s.on ? one : { x: 0, y: 0, z: 0 });
      this.mesh.setMatrixAt(i, m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** The square biscuit tin that ends up holding everything but biscuits. */
export function makeTin(size = 9, height = 4.8) {
  const tin = new THREE.Group();
  const side = F.canvas(512, 340, (g, w, h) => {
    g.fillStyle = '#c9252b';
    g.fillRect(0, 0, w, h);
    F.nyonya(g, 0, 0, w, 44, 44, { ground: '#8f161c' });
    F.nyonya(g, 0, h - 44, w, 44, 44, { ground: '#8f161c' });
    g.fillStyle = '#fffbf0';
    g.beginPath();
    g.ellipse(w / 2, h / 2, 150, 88, 0, 0, 7);
    g.fill();
    g.fillStyle = '#c9252b';
    g.font = `128px ${F.BRUSH}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('瓜子', w / 2, h / 2 + 4);
  });
  const paint = new THREE.MeshPhysicalMaterial({ map: F.texture(side), roughness: 0.34, metalness: 0.25, clearcoat: 0.7 });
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
export function makeSlingshot() {
  const wood = matte(0x7d4526, 0.62);
  const limb = (points, r) => {
    const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 24, r, 12), wood);
    m.castShadow = true;
    return m;
  };
  const all = new THREE.Group();
  all.add(limb([[0, -9, 0], [0.15, -4, 0], [0, -0.4, 0]], 0.95), limb([[0, -1.6, 0], [-1.6, 0.7, 0], [-3.5, 3, 0], [-3.9, 6.2, 0]], 0.72), limb([[0, -1.6, 0], [1.6, 0.7, 0], [3.5, 3, 0], [3.9, 6.2, 0]], 0.72));
  const wrap = matte(0xe8527a, 0.55);
  for (const x of [-3.85, 3.85]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.82, 0.9, 16), wrap);
    band.position.set(x, 5.2, 0);
    band.castShadow = true;
    all.add(band);
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.74, 14, 10), wood);
    top.position.set(x, 6.2, 0);
    all.add(top);
  }
  return all;
}
const stretch = new THREE.CylinderGeometry(1, 1, 1, 8);
stretch.translate(0, 0.5, 0);
/** A rubber band between two points. */
export function makeBand() {
  const band = new THREE.Mesh(stretch, matte(0xd9a441, 0.5));
  band.castShadow = true;
  band.between = (a, b, r = 0.2) => {
    const d = b.clone().sub(a);
    band.position.copy(a);
    band.scale.set(r, d.length(), r);
    band.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  };
  return band;
}

export function makeTable(id = 'nyonya', w = 56, d = 72) {
  const top = new THREE.Mesh(new RoundedBoxGeometry(w, 2.4, d, 3, 0.9), []);
  const rim = matte(0x6d3a20, 0.5);
  top.material = [rim, rim, matte(0xffffff), rim, rim, rim];
  top.position.y = -1.2;
  top.receiveShadow = true;
  top.wear = (id) => {
    const t = F.TABLES[id];
    top.material[2].map?.dispose();
    top.material[2] = new THREE.MeshPhysicalMaterial({ map: F.texture(t.draw()), roughness: t.rough, clearcoat: t.rough < 0.3 ? 0.6 : 0, clearcoatRoughness: 0.15 });
  };
  top.wear(id);
  return top;
}
/** Words that lean up from the table towards the player. */
export function makeDecal(text, size, colour = '#fffbf0', font = `700 214px ${F.DISPLAY}`) {
  const c = F.canvas(256, 256, (g) => {
    g.font = font;
    g.fillStyle = colour;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = 'rgb(0 40 36 / 0.7)';
    g.shadowBlur = 14;
    g.translate(128, 138);
    if (text.length > 1) g.scale(0.72, 1);
    g.fillText(text, 0, 0);
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: F.texture(c), transparent: true, depthWrite: false }));
  m.rotation.x = -0.72;
  m.position.y = size * 0.34;
  return m;
}
