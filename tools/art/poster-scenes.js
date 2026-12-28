/**
 * The lobby's pictures, one for each game: its own things, on a floor of its own.
 * Old coffee shops are laid with patterned cement tiles, no two alike, so every game gets another pattern and another colour.
 * Look at one with `npx vite` at /tools/art/posters.html?game=gate; `node tools/art/posters.mjs` draws them all.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import '@fontsource/barlow-condensed/700.css';
import { PICTURES } from '/src/games/fishprawn/fishprawn.ts';
import { TURTLE } from '/src/games/turtle/turtle.ts';
import { CardSet } from '/src/web/stage/cards.ts';
import { canvas, dot, picture, suit, texture } from '/src/web/stage/draw.ts';
import { makeOrange } from '/src/web/stage/home.ts';
import { Stage, V } from '/src/web/stage/stage.ts';
import { Band, CARD, Heap, makeSlingshot, makeTable, makeTin } from '/src/web/stage/things.ts';
import { TileSet } from '/src/web/stage/tiles.ts';
import { makeBowl } from '/src/web/stage/china.ts';
import { FACES } from '/src/web/tables/fishprawn-scene.ts';

// The same picture every time.
let seed = 20261;
Math.random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

// --- Floors. Each draws one piece of `w` by `h` that fits onto itself on all sides. ---
const ring = (g, x, y, r) => {
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.stroke();
};
const shape = (g, points) => {
  g.beginPath();
  for (const [x, y] of points) g.lineTo(x, y);
  g.closePath();
};
const star = (x, y, n, far, near, turn = 0) => Array.from({ length: n * 2 }, (_, i) => [x + Math.sin((i * Math.PI) / n + turn) * (i % 2 ? near : far), y - Math.cos((i * Math.PI) / n + turn) * (i % 2 ? near : far)]);
const FLOORS = {
  /** The floor of the game itself, in one colour. */
  petals: {
    size: [256, 256],
    draw(g, w) {
      const line = g.fillStyle;
      for (const [x, y] of [[0, 0], [w, 0], [0, w], [w, w]]) dot(g, x, y, w * 0.36, line);
      dot(g, w / 2, w / 2, w * 0.2, line);
      dot(g, w / 2, w / 2, w * 0.1, g.canvas.dataset.ground);
    },
  },
  /** The window grilles of terrace houses. */
  grille: {
    size: [256, 256],
    draw(g, w) {
      g.lineWidth = 11;
      g.strokeRect(0, 0, w, w);
      g.lineWidth = 8;
      for (const [x, y] of [[0, 0], [w, 0], [0, w], [w, w]]) ring(g, x, y, w / 2);
      ring(g, w / 2, w / 2, w * 0.12);
    },
  },
  stars: {
    size: [256, 256],
    draw(g, w) {
      g.lineWidth = 9;
      shape(g, star(w / 2, w / 2, 8, w * 0.46, w * 0.31));
      g.fill();
      for (const [x, y] of [[0, 0], [w, 0], [0, w], [w, w]]) {
        shape(g, star(x, y, 4, w * 0.2, w * 0.09));
        g.fill();
      }
    },
  },
  coins: {
    size: [256, 256],
    draw(g, w) {
      g.lineWidth = 11;
      for (const [x, y] of [[0, 0], [w, 0], [0, w], [w, w], [w / 2, w / 2]]) ring(g, x, y, w / 2);
      for (const [x, y] of [[w / 2, 0], [0, w / 2], [w, w / 2], [w / 2, w], [w / 2, w / 2], [0, 0], [w, 0], [0, w], [w, w]]) dot(g, x, y, 9, g.fillStyle);
    },
  },
  lozenges: {
    size: [192, 288],
    draw(g, w, h) {
      shape(g, [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]);
      g.fill();
      for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h]]) dot(g, x, y, 12, g.fillStyle);
    },
  },
  /** The table cloth of every hawker stall. */
  checks: {
    size: [256, 256],
    draw(g, w) {
      g.globalAlpha *= 0.62;
      g.fillRect(0, 0, w / 2, w);
      g.fillRect(0, 0, w, w / 2);
    },
  },
  fans: {
    size: [256, 128],
    draw(g, w, h) {
      const ground = g.canvas.dataset.ground;
      const pen = g.strokeStyle;
      for (let row = -1; row < 5; row++)
        for (let x = row % 2 ? 0 : -w / 2; x <= w * 1.5; x += w) {
          dot(g, x, row * h * 0.5 + h * 0.5, w / 2, ground);
          g.strokeStyle = pen;
          for (const [r, width] of [[0.47, 11], [0.33, 9], [0.19, 8]]) {
            g.lineWidth = width;
            ring(g, x, row * h * 0.5 + h * 0.5, w * r);
          }
        }
    },
  },
  shells: {
    size: [222, 384],
    draw(g, w, h) {
      const a = h / 3;
      const six = (x, y, r) => Array.from({ length: 6 }, (_, i) => [x + Math.sin((i * Math.PI) / 3) * r, y - Math.cos((i * Math.PI) / 3) * r]);
      for (const [x, y] of [[0, 0], [w, 0], [w / 2, h / 2], [0, h], [w, h]]) {
        g.lineWidth = 12;
        shape(g, six(x, y, a));
        g.stroke();
        g.lineWidth = 7;
        shape(g, six(x, y, a * 0.62));
        g.stroke();
        shape(g, six(x, y, a * 0.26));
        g.fill();
      }
    },
  },
  lattice: {
    size: [256, 256],
    draw(g, w) {
      g.lineWidth = 12;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(w, w);
      g.moveTo(w, 0);
      g.lineTo(0, w);
      g.stroke();
      for (const [x, y] of [[0, w / 2], [w, w / 2], [w / 2, 0], [w / 2, w]]) {
        shape(g, star(x, y, 4, 44, 16));
        g.fill();
      }
    },
  },
  suits: {
    size: [300, 300],
    draw(g, w) {
      for (const [s, x, y] of [[3, 0.25, 0.25], [2, 0.75, 0.25], [0, 0.25, 0.75], [1, 0.75, 0.75]]) suit(g, s, x * w, y * w, w * 0.3);
    },
  },
  blossoms: {
    size: [256, 256],
    draw(g, w) {
      const fill = g.fillStyle;
      for (const [x, y] of [[0, 0], [w, 0], [0, w], [w, w], [w / 2, w / 2]]) {
        for (let i = 0; i < 5; i++) dot(g, x + Math.sin((i * 2 * Math.PI) / 5) * 38, y - Math.cos((i * 2 * Math.PI) / 5) * 38, 29, fill);
        dot(g, x, y, 17, g.canvas.dataset.ground);
      }
    },
  },
};
/** `cell`: how wide one piece is on the floor, in centimetres. */
function makeFloor({ floor, ground, line, strength = 0.3, cell = 9 }) {
  const { size, draw } = FLOORS[floor];
  const piece = canvas(size[0], size[1], () => {});
  piece.dataset.ground = ground;
  const g = piece.getContext('2d');
  g.fillStyle = ground;
  g.fillRect(0, 0, ...size);
  // Mixed beforehand: laid over each other, clear colours would show every overlap.
  g.fillStyle = g.strokeStyle = `#${new THREE.Color(ground).lerp(new THREE.Color(line), strength).getHexString()}`;
  draw(g, ...size);
  const map = texture(piece);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(400 / cell, 400 / ((cell * size[1]) / size[0]));
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ map, roughness: 0.85, envMapIntensity: 0.35 }));
  plane.rotation.x = -Math.PI / 2;
  plane.receiveShadow = true;
  return plane;
}

// --- Things ---
const RANK = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
/** `card('♠A')` */
const card = (text) => RANK.indexOf(text.slice(1)) * 4 + '♦♣♥♠'.indexOf(text[0]);
const set = new CardSet(40);
/** Turned about its own middle, first over and then round. Lying flat unless told otherwise. */
function lay(what, { x = 0, y = 0.05, z = 0, rx = -Math.PI / 2, ry = 0, rz = 0, s = 1 }) {
  const piece = set.take(what === null ? null : typeof what === 'number' ? what : card(what));
  piece.p.set(x, y, z);
  piece.q.setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
  piece.scale = s;
  return piece;
}
/** Gold runs out from where the table has been hit. */
function makeCracks(size) {
  const gold = canvas(1400, 1400, (g, w) => {
    g.lineCap = g.lineJoin = 'round';
    const run = (x, y, way, length, wide) => {
      const points = [[x, y]];
      for (let gone = 0; gone < length; ) {
        const step = 30 + Math.random() * 50;
        way += (Math.random() - 0.5) * 0.9;
        x += Math.cos(way) * step;
        y += Math.sin(way) * step;
        gone += step;
        points.push([x, y]);
        if (Math.random() < 0.24 && wide > 30 && gone > 120) run(x, y, way + (Math.random() < 0.5 ? -0.9 : 0.9), (length - gone) * 0.6, wide * 0.5);
      }
      // One blade, broad where it begins and pointed where it ends.
      const sides = points.map(([px, py], i) => {
        const [ax, ay] = points[Math.max(0, i - 1)];
        const [bx, by] = points[Math.min(points.length - 1, i + 1)];
        const long = Math.hypot(bx - ax, by - ay) || 1;
        const half = (wide / 2) * (1 - i / (points.length - 1)) ** 0.8;
        return [(-(by - ay) / long) * half, ((bx - ax) / long) * half, px, py];
      });
      blades.push([...sides.map(([nx, ny, px, py]) => [px + nx, py + ny]), ...sides.reverse().map(([nx, ny, px, py]) => [px - nx, py - ny])]);
    };
    const blades = [];
    for (let i = 0; i < 9; i++) run(w / 2, w / 2, (i / 9) * 6.28 + 0.3 + Math.random() * 0.3, 560 + Math.random() * 130, 46);
    for (const [dx, colour] of [[9, '#06302f'], [0, '#ffcf4a']])
      for (const blade of blades) {
        shape(g, blade.map(([px, py]) => [px + dx, py + dx]));
        g.fillStyle = colour;
        g.fill();
      }
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({ map: texture(gold), transparent: true, roughness: 0.4, emissive: 0xffb43c, emissiveIntensity: 0.12 }));
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = 0.03;
  plane.receiveShadow = true;
  return plane;
}
/** Folded from gold paper, as for a school play. */
function makeCrown() {
  const points = [];
  const [around, teeth] = [70, 7];
  const at = (i, y) => [Math.cos((i / around) * Math.PI * 2) * 2.1, y, Math.sin((i / around) * Math.PI * 2) * 2.1];
  for (let i = 0; i < around; i++) {
    const high = (k) => 1.5 + (1 - Math.abs(((k / around) * teeth) % 1 - 0.5) * 2) * 1.9;
    const [a, b, c, d] = [at(i, 0), at(i + 1, 0), at(i + 1, high(i + 1)), at(i, high(i))];
    points.push(...a, ...d, ...c, ...a, ...c, ...b);
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points), 3));
  shape.computeVertexNormals();
  const crown = new THREE.Group();
  const paper = new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ color: 0xffc93c, roughness: 0.34, metalness: 0.35, side: THREE.DoubleSide }));
  paper.castShadow = true;
  crown.add(paper);
  for (let i = 0; i < teeth; i++) {
    const a = ((i + 0.5) / teeth) * Math.PI * 2;
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 10), new THREE.MeshStandardMaterial({ color: 0xe8527a, roughness: 0.3 }));
    bead.position.set(Math.cos(a) * 2.1, 3.5, Math.sin(a) * 2.1);
    crown.add(bead);
  }
  crown.scale.z = 0.5;
  return crown;
}
const FLAT = -Math.PI / 2;

// --- The posters ---
const POSTERS = {
  big2: {
    floor: 'petals', ground: '#0d5c58', line: '#2a9d92', strength: 0.42, cell: 8.6,
    eye: [0, 50, 26], look: [0, 0, 0.4], width: 29,
    make(scene) {
      scene.add(makeCracks(42));
      lay('♠2', { z: 0.5, y: 0.08, rz: 0.12, s: 1.72 });
      // The others jump.
      lay('♦3', { x: -8.8, y: 4, z: -6.4, rx: FLAT + 0.4, rz: 0.5, s: 0.76 });
      lay('♥K', { x: 8.9, y: 4.6, z: -5.8, rx: FLAT + 0.3, rz: -0.62, ry: 0.2, s: 0.76 });
      lay(null, { x: 9, y: 4, z: 8, rx: FLAT - 0.3, rz: 0.5, s: 0.74 });
    },
  },
  gate: {
    floor: 'grille', ground: '#e8743b', line: '#7a2140', strength: 0.36, cell: 10,
    eye: [0, 25, 44], look: [0, 4.9, 0], width: 25,
    make(scene, stage) {
      lay('♣3', { x: -8.3, y: 5.3, z: -5, rx: 0, ry: 0.16, s: 1.2 });
      lay('♥Q', { x: 8.3, y: 5.3, z: -5, rx: 0, ry: -0.16, s: 1.2 });
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(17.4, 4.1, 24, 1), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.6, map: picture('banner.webp', () => stage.wake()) }));
      const { position } = banner.geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        const u = position.getX(i) / 8.7;
        position.setY(i, position.getY(i) - (1 - u * u) * 0.7);
        position.setZ(i, Math.sin(u * 5) * 0.2);
      }
      banner.position.set(0, 13.1, -4.4);
      banner.castShadow = true;
      const sling = makeSlingshot();
      sling.position.set(0, 1.2, 14);
      sling.rotation.x = -0.3;
      sling.scale.setScalar(1.04);
      const held = V(0.4, 5.3, 12.5);
      lay(null, { x: held.x, y: held.y, z: held.z - 0.4, rx: -0.42, rz: -0.1, s: 0.76 });
      for (const side of [-1, 1]) {
        const band = new Band();
        band.between(V(side * 4, 6.7, 12.6), V(held.x + side * 2.3, held.y + 0.6, held.z - 0.2), 0.2);
        scene.add(band.body);
      }
      scene.add(banner, sling);
    },
  },
  my3: {
    floor: 'blossoms', ground: '#dd5377', line: '#ffd1dc', strength: 0.4, cell: 9.5,
    eye: [0, 34, 40], look: [0, 3.4, 0], width: 23, tiles: true,
    make(scene, stage, tile) {
      tile(34, { x: 0, y: 6, z: 4.4, rx: -0.3, s: 3.5 });
      tile(31, { x: -7.2, y: 5, z: -5.6, rx: -0.18, ry: 0.34, rz: 0.06, s: 2.75 });
      tile(8, { x: 7.2, y: 5, z: -5.6, rx: -0.18, ry: -0.34, rz: -0.06, s: 2.75 });
    },
  },
  sg4: {
    floor: 'coins', ground: '#137a72', line: '#c9f2e4', strength: 0.26, cell: 8,
    eye: [0, 47, 28], look: [0, 0, 0.2], width: 25, tiles: true,
    make(scene, stage, tile) {
      const s = 2.95;
      const flat = { y: 2.8, rx: FLAT, s };
      tile(43, { ...flat, x: -4.7, z: -5.9, rz: 0.1 });
      tile(44, { ...flat, x: 4.6, z: -6.1, rz: -0.12 });
      tile(45, { ...flat, x: -4.8, z: 6, rz: -0.09 });
      tile(46, { ...flat, x: 4.7, z: 5.8, rz: 0.11 });
    },
  },
  banluck: {
    floor: 'lozenges', ground: '#b8232c', line: '#5e0c1d', strength: 0.5, cell: 7,
    eye: [0, 46, 28], look: [0, 0, 0], width: 23,
    make(scene) {
      lay('♥J', { x: 3.7, z: -1.4, y: 0.05, rz: -0.2, s: 1.5 });
      lay('♠A', { x: -3.4, z: 1.2, y: 0.3, rz: 0.14, s: 1.5 });
      const orange = makeOrange(2.3);
      orange.position.set(8.6, 0, 9.2);
      scene.add(orange);
    },
  },
  niuniu: {
    floor: 'checks', ground: '#f6d06a', line: '#e09a1e', strength: 0.95, cell: 8,
    eye: [0, 50, 22], look: [0, 0, 0], width: 25,
    make(scene) {
      // Seen from a little further off: a head with two horns, and a ring through its nose.
      lay('♠6', { x: -7.6, z: -6.6, y: 0.05, rz: 0.62, s: 1.02 });
      lay('♥4', { x: 7.6, z: -6.6, y: 0.05, rz: -0.62, s: 1.02 });
      lay('♦K', { x: -4.4, z: 0.2, y: 0.2, rz: 0.2, s: 1.14 });
      lay('♥10', { x: 4.4, z: 0.2, y: 0.34, rz: -0.2, s: 1.14 });
      lay('♣Q', { x: 0, z: 1.6, y: 0.6, s: 1.2 });
      const nose = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.42, 18, 60), new THREE.MeshPhysicalMaterial({ color: 0xffc22e, roughness: 0.22, metalness: 0.45, clearcoat: 0.6 }));
      nose.rotation.x = FLAT + 0.12;
      nose.position.set(0, 1.1, 7.9);
      nose.castShadow = true;
      scene.add(nose);
    },
  },
  sangong: {
    floor: 'fans', ground: '#6b3f91', line: '#e3c4ff', strength: 0.3, cell: 9,
    eye: [0, 22, 46], look: [0, 5.6, 0], width: 25,
    make(scene) {
      [['♠J', -7.6, -1.6, 0.26, 1.06], ['♥K', 0, 1.4, 0, 1.24], ['♣Q', 7.6, -1.6, -0.26, 1.06]].forEach(([what, x, z, ry, s]) => {
        const y = (CARD.h * s) / 2;
        lay(what, { x, y, z, rx: -0.05, ry, s });
        const crown = makeCrown();
        crown.position.set(x, y * 2 - 0.2, z);
        crown.rotation.y = ry;
        crown.scale.multiplyScalar(s * 0.94);
        scene.add(crown);
      });
    },
  },
  thirteen: {
    floor: 'lattice', ground: '#2a6cb0', line: '#0d2f66', strength: 0.42, cell: 9,
    eye: [0, 50, 24], look: [0, 0, 0.3], width: 25,
    make() {
      const rows = [['♥Q', '♠Q', '♦5'], ['♣7', '♦8', '♥9', '♠10', '♣J'], ['♥A', '♥K', '♥9', '♥6', '♥3']];
      rows.forEach((row, r) => row.forEach((what, i) => lay(what, { x: (i - (row.length - 1) / 2) * 4.3, y: 0.05 + i * 0.09 + r * 0.02, z: (r - 1) * 7.6, rz: (i - (row.length - 1) / 2) * -0.018, s: 0.86 })));
    },
  },
  turtle: {
    floor: 'shells', ground: '#3f9a57', line: '#0f4f33', strength: 0.4, cell: 8,
    eye: [0, 26, 44], look: [0, 6.2, 0], width: 24,
    make() {
      [-2, -1, 0, 1, 2].forEach((i) => {
        const up = i === 0 ? 3.2 : 0;
        lay(i === 0 ? TURTLE : null, { x: i * 3.5, y: 5.6 + up - Math.abs(i) ** 1.7 * 0.62, z: 2 + i * 0.14 - (i === 0 ? 0.4 : 0), rx: -0.3, rz: i * -0.17, s: i === 0 ? 1.24 : 1.14 });
      });
    },
  },
  fishprawn: {
    floor: 'fans', ground: '#1c8ea6', line: '#dff7f2', strength: 0.34, cell: 8,
    eye: [0, 40, 36], look: [0, 1.6, 0.6], width: 25, dice: true,
    make(scene, stage, tile, die) {
      const bowl = makeBowl();
      bowl.scale.setScalar(1.36);
      bowl.position.set(2.2, 5.4, -7.2);
      bowl.rotation.set(0.72, 0.3, -0.34);
      scene.add(bowl);
      die('prawn', { x: -5.9, z: 4.6, turn: 0.42, s: 5.6 });
      die('crab', { x: 1.2, z: 7.6, turn: -0.2, s: 5.6 });
      die('fish', { x: 7.6, z: 2.6, turn: -0.62, s: 5.6 });
    },
  },
  pokdeng: {
    floor: 'stars', ground: '#ef8f22', line: '#ffd98a', strength: 0.55, cell: 9,
    eye: [0, 46, 28], look: [0, 0, 0], width: 23,
    make(scene) {
      lay('♦8', { x: -4.1, z: -0.6, y: 0.05, rz: 0.2, s: 1.42 });
      lay('♠9', { x: 4.1, z: 0.6, y: 0.3, rz: -0.12, s: 1.42 });
      const heap = new Heap(26, 2.3, 0.7);
      heap.set(26);
      heap.mesh.position.set(-7.4, 0, 9);
      scene.add(heap.mesh);
    },
  },
  /** The first page: something of every evening on one table. Wider than it is high. */
  home: {
    table: true, ground: '#083e3c',
    eye: [0, 23.5, 42], look: [0, 3.4, 0.6], width: 41, tiles: true, dice: true,
    make(scene, stage, tile, die) {
      // Mahjong on the left: fa for a good year, and the fei of the game for three.
      tile(32, { x: -10.6, y: 4.9, z: 1.6, rx: -0.14, ry: 0.22, s: 2.8 });
      tile(34, { x: -17.4, y: 4.2, z: -3.4, rx: -0.14, ry: 0.36, s: 2.4 });
      tile(8, { x: -4.4, y: 4.2, z: -4.6, rx: -0.14, ry: 0.08, s: 2.4 });
      // Cards in front, the 2 of spades on top.
      lay('♦3', { x: -3.4, z: 8.4, y: 0.05, rz: 0.62, s: 1.02 });
      lay('♥Q', { x: 0.6, z: 7.4, y: 0.14, rz: 0.24, s: 1.02 });
      lay('♠2', { x: 4.8, z: 7.6, y: 0.24, rz: -0.1, s: 1.02 });
      // The bowl of fish, prawn and crab on the right, lifted.
      const bowl = makeBowl();
      bowl.scale.setScalar(1.12);
      bowl.position.set(14.2, 5, -6.4);
      bowl.rotation.set(0.7, 0.2, -0.36);
      scene.add(bowl);
      die('crab', { x: 11.6, z: 0.4, turn: -0.3, s: 4.2 });
      die('fish', { x: 17, z: 2.4, turn: 0.5, s: 4.2 });
      const orange = makeOrange(2.2);
      orange.position.set(-14.6, 0, 9.4);
      const tin = makeTin(7.4, 4);
      tin.position.set(4.4, 0, -9.4);
      tin.rotation.y = 0.3;
      const heap = new Heap(60, 3, 1.2);
      heap.set(60);
      heap.mesh.position.set(4.4, 0.3, -9.4);
      scene.add(orange, tin, heap.mesh);
    },
  },
  /** For the home screen of a phone. It is small there: a card, a tile, and nothing else. */
  icon: {
    floor: 'petals', ground: '#0a4744', line: '#2a9d92', strength: 0.1, cell: 40,
    eye: [-0.15, 50, 14.1], look: [-0.15, 0, -0.4], width: 17.8, tiles: true,
    make(scene, stage, tile) {
      lay(null, { x: -2.3, z: -0.6, y: 0.06, rz: 0.24, s: 1.3 });
      tile(32, { x: 3, y: 1.9, z: 1.4, rx: FLAT, rz: -0.14, s: 2.5 });
    },
  },
  poker: {
    floor: 'suits', ground: '#22312f', line: '#5f8f86', strength: 0.4, cell: 9,
    eye: [0, 42, 34], look: [0, 0.8, 0.6], width: 25,
    make(scene) {
      ['♥Q', '♥J', '♥10'].forEach((what, i) => lay(what, { x: (i - 1) * 6.5, z: -9.4, y: 0.05 + i * 0.05, s: 0.94 }));
      const heap = new Heap(210, 6.4, 2.6);
      heap.set(210);
      heap.mesh.position.set(0, 0, -0.8);
      scene.add(heap.mesh);
      lay('♥A', { x: -3.3, y: 4.6, z: 8.4, rx: -0.86, rz: 0.13, s: 1.18 });
      lay('♥K', { x: 3.3, y: 4.9, z: 8.6, rx: -0.86, rz: -0.13, s: 1.18 });
    },
  },
};

const asked = new URLSearchParams(location.search);
const poster = POSTERS[asked.get('game')];
/** `wide`: the same picture from further away, for an icon that a phone cuts into a circle. */
const wide = Number(asked.get('wide') ?? 1);
await document.fonts.load('700 100px "Barlow Condensed"', 'AJQK1234567890');
const stage = new Stage(document.querySelector('canvas'));
const { scene } = stage;
const at = Math.hypot(...poster.eye.map((v, i) => v - poster.look[i]));
scene.background = new THREE.Color(poster.ground);
scene.fog = new THREE.Fog(poster.ground, at * 1.15, at * 2.6);
stage.frame({ eye: poster.eye, look: poster.look, width: poster.width * wide, at, minFov: 5 });
stage.setPad(0, 0);
if (poster.table) {
  const table = makeTable(52, 74);
  table.position.z = -8;
  scene.add(table);
} else scene.add(makeFloor(poster));
scene.add(set.mesh);
let waiting = 0;
const arrived = () => {
  waiting--;
  stage.wake();
};
let tiles = null;
if (poster.tiles) {
  waiting++;
  tiles = new TileSet(8, arrived);
  scene.add(tiles.mesh);
}
const tile = (kind, { x, y, z, rx = 0, ry = 0, rz = 0, s = 1 }) => {
  const thing = tiles.take(kind);
  thing.p.set(x, y, z);
  thing.q.setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
  thing.scale = s;
};
const prints = PICTURES.map(() => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, envMapIntensity: 0.6 }));
if (poster.dice) {
  waiting++;
  picture('six.webp', (image) => {
    prints.forEach((material, i) => {
      material.map = texture(canvas(320, 320, (g) => g.drawImage(image, (i % 3) * 320, Math.floor(i / 3) * 320, 320, 320, 0, 0, 320, 320)));
      material.needsUpdate = true;
    });
    arrived();
  });
}
const die = (on, { x, z, turn, s }) => {
  const [rx, ry, rz] = FACES[PICTURES.indexOf(on)];
  const cube = new THREE.Mesh(new RoundedBoxGeometry(s, s, s, 4, s * 0.12), prints);
  cube.position.set(x, s / 2, z);
  cube.quaternion.setFromEuler(new THREE.Euler(0, ry + turn, 0)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz)));
  cube.castShadow = cube.receiveShadow = true;
  scene.add(cube);
};
poster.make(scene, stage, tile, die);
stage.frames.add((dt) => {
  set.step();
  tiles?.step(dt);
});
stage.start();
const started = performance.now();
const check = () => (waiting === 0 && performance.now() - started > 500 ? (document.title = 'ready') : setTimeout(check, 60));
check();
