/** The room around the table: dusk through an old iron window grille, paper lanterns, mandarin oranges. */
import * as THREE from 'three';
import { calm } from '../calm.ts';
import { canvas, dot, soften, texture } from './draw.ts';
import { share } from './shared.ts';

const grille = () =>
  canvas(768, 768, (g) => {
    g.scale(0.75, 0.75);
    const [w, h] = [1024, 1024];
    const dusk = g.createLinearGradient(0, 0, 0, h);
    for (const [at, colour] of [[0, '#5b4a86'], [0.34, '#d9608a'], [0.62, '#ff9d5c'], [0.86, '#ffd98a'], [1, '#f3b56a']] as const) dusk.addColorStop(at, colour);
    g.fillStyle = dusk;
    g.fillRect(0, 0, w, h);
    // Roofs and a coconut palm across the lane.
    g.fillStyle = '#7b4468';
    g.beginPath();
    g.moveTo(0, h);
    for (const [x, y] of [[0, 760], [130, 690], [270, 760], [270, 800], [430, 800], [430, 735], [600, 650], [770, 735], [770, 790], [900, 790], [900, 745], [1024, 700], [1024, 1024]] as const) g.lineTo(x, y);
    g.fill();
    g.strokeStyle = g.fillStyle = '#6a3a60';
    g.lineWidth = 15;
    g.beginPath();
    g.moveTo(846, 800);
    g.quadraticCurveTo(870, 600, 826, 430);
    g.stroke();
    for (let i = 0; i < 9; i++) {
      const [c, s] = [Math.cos(-2.9 + i * 0.36), Math.sin(-2.9 + i * 0.36)];
      g.beginPath();
      g.moveTo(826, 430);
      g.quadraticCurveTo(826 + c * 110, 410 + s * 120, 826 + c * 190, 490 + s * 90);
      g.quadraticCurveTo(826 + c * 100, 446 + s * 90, 826, 430);
      g.fill();
    }
    // The grille: the flat iron flowers of 1960s terrace houses.
    g.strokeStyle = '#0a3a38';
    const size = w / 5;
    for (let y = 0; y < h; y += size)
      for (let x = 0; x < w; x += size) {
        g.lineWidth = 13;
        g.strokeRect(x, y, size, size);
        g.lineWidth = 9;
        g.save();
        g.beginPath();
        g.rect(x, y, size, size);
        g.clip();
        for (const [cx, cy] of [[x, y], [x + size, y], [x, y + size], [x + size, y + size]] as const) {
          g.beginPath();
          g.arc(cx, cy, size * 0.5, 0, 7);
          g.stroke();
        }
        g.restore();
        g.beginPath();
        g.arc(x + size / 2, y + size / 2, size * 0.12, 0, 7);
        g.stroke();
      }
    g.lineWidth = 34;
    g.strokeRect(0, 0, w, h);
    g.lineWidth = 26;
    g.strokeRect(w / 2, 0, 0.1, h);
  });

let paper: THREE.Texture | null = null;
const lanternPaper = () =>
  (paper ??= share(texture(
    canvas(512, 256, (g, w, h) => {
      const lit = g.createLinearGradient(0, 0, 0, h);
      lit.addColorStop(0, '#a3161d');
      lit.addColorStop(0.55, '#ff5a3c');
      lit.addColorStop(1, '#c21d22');
      g.fillStyle = lit;
      g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgb(90 0 10 / 0.5)';
      g.lineWidth = 3;
      for (let x = 0; x < w; x += 32) {
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, h);
        g.stroke();
      }
    }),
  )));

/** A paper lantern on a string. `glow`: 0 is out, 1 is lit. */
export class Lantern {
  readonly body = new THREE.Group();
  private readonly skin: THREE.MeshBasicMaterial;
  private readonly phase = Math.random() * 7;
  private swing = 0;
  private glow = 0.5;
  /** What it is on its way to. */
  glowTo = 0.5;

  constructor(r: number) {
    this.skin = new THREE.MeshBasicMaterial({ map: lanternPaper(), fog: false });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 18), this.skin);
    ball.scale.y = 0.8;
    const gold = new THREE.MeshStandardMaterial({ color: 0xf4c542, roughness: 0.4, metalness: 0.3 });
    this.body.add(ball);
    for (const k of [1, -1]) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.42, r * 0.42, r * 0.16, 20), gold);
      cap.position.y = k * r * 0.79;
      this.body.add(cap);
    }
    const string = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 40, 6), gold);
    string.position.y = 20 + r * 0.79;
    const tassel = new THREE.Mesh(new THREE.ConeGeometry(r * 0.13, r * 0.75, 10), new THREE.MeshBasicMaterial({ color: 0xf4c542 }));
    tassel.position.y = -r * 1.2;
    this.body.add(string, tassel);
  }
  /** Something has hit it. */
  push(power: number) {
    if (!calm()) this.swing = Math.min(1, this.swing + power);
  }
  /** True while it swings from a push or its light changes. The slow sway that never ends does not count: see `Stage.sway`. */
  step(time: number, dt: number): boolean {
    this.swing *= Math.exp(-dt * 1.6);
    this.glow += (this.glowTo - this.glow) * (1 - Math.exp(-dt * 7));
    this.skin.color.setScalar(0.34 + this.glow * 0.86);
    this.body.rotation.z = Math.sin(time * 0.0009 + this.phase) * 0.03 + Math.sin(time * 0.011) * this.swing * 0.34;
    return this.swing > 0.01 || Math.abs(this.glowTo - this.glow) > 0.004;
  }
}

const SPARKS = 54;
const FALL = 7;
/** Rockets over the roofs across the lane, seen through the window. */
class Fireworks {
  readonly mesh: THREE.InstancedMesh<THREE.MeshBasicMaterial>;
  private readonly shells: { at: number; x: number; y: number; size: number; colours: [THREE.Color, THREE.Color] }[] = [];
  private readonly ways: THREE.Vector3[];
  private readonly matrix = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private static readonly MOST = 7;

  constructor() {
    const max = SPARKS * Fireworks.MOST;
    this.mesh = new THREE.InstancedMesh(new THREE.CircleGeometry(0.34, 6), new THREE.MeshBasicMaterial({ fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), max);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    for (let i = 0; i < max; i++) this.mesh.setColorAt(i, new THREE.Color(0));
    this.ways = Array.from({ length: SPARKS }, (_, i) => {
      const [a, r] = [i * 2.39996, Math.sqrt((i + 0.5) / SPARKS)];
      return new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0.86 + Math.random() * 0.28);
    });
  }
  burst(x: number, y: number, size: number, later: number) {
    if (this.shells.length === Fireworks.MOST) this.shells.shift();
    const [one, two] = [[0xffd45e, 0xe8527a], [0xff7a5c, 0xffe9b0], [0x7fe0d2, 0xffd45e], [0xf4a0ff, 0xffffff]][Math.floor(Math.random() * 4)]!;
    this.shells.push({ at: -later, x, y, size, colours: [new THREE.Color(one), new THREE.Color(two)] });
  }
  step(dt: number): boolean {
    if (this.shells.length === 0) return false;
    let n = 0;
    const colour = new THREE.Color(0);
    for (const shell of [...this.shells]) {
      shell.at += dt;
      if (shell.at > 1.9) this.shells.splice(this.shells.indexOf(shell), 1);
      if (shell.at <= 0 || shell.at > 1.9) continue;
      const out = 1 - Math.exp(-shell.at * 3.4);
      const light = Math.min(1, shell.at * 9) * Math.max(0, 1 - shell.at / 1.9) ** 1.4;
      for (const [i, way] of this.ways.entries()) {
        const reach = out * shell.size * way.z;
        const flicker = shell.at > 0.8 ? 0.4 + Math.random() * 0.6 : 1;
        const spot = { x: shell.x + way.x * reach, y: shell.y + way.y * reach - FALL * shell.at ** 2 * 0.5, z: 0 };
        const scale = (0.5 + light * 0.9) * (shell.size / 9);
        this.mesh.setMatrixAt(n, this.matrix.compose(spot, this.turn, { x: scale, y: scale, z: 1 }));
        this.mesh.setColorAt(n, colour.copy(shell.colours[i % 3 === 0 ? 1 : 0]!).multiplyScalar(light * flicker));
        n++;
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
    return true;
  }
}

export interface Home {
  body: THREE.Group;
  /** Sends up this many rockets. */
  celebrate(rockets: number): void;
  /** True while there is something to be seen. */
  step(dt: number): boolean;
  /** How late it is, from sunset at 0 to night at 1. It gets there slowly. */
  evening(late: number): void;
  /** The window shines by itself, so it has to be told when the eyes close. */
  dim(dim: number): void;
}
export function makeHome(): Home {
  const body = new THREE.Group();
  const wall = new THREE.MeshBasicMaterial({
    fog: false,
    map: texture(
      canvas(512, 320, (g, w, h) => {
        g.fillStyle = '#0b4240';
        g.fillRect(0, 0, w, h);
        const glow = g.createRadialGradient(w / 2, h * 0.46, 20, w / 2, h * 0.46, 210);
        glow.addColorStop(0, 'rgb(255 176 110 / 0.75)');
        glow.addColorStop(0.45, 'rgb(190 96 90 / 0.3)');
        glow.addColorStop(1, 'rgb(6 40 38 / 0)');
        g.fillStyle = glow;
        g.fillRect(0, 0, w, h);
      }),
    ),
  });
  const pane = new THREE.MeshBasicMaterial({ map: texture(soften(grille(), 1.6)), fog: false });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(240, 150), wall);
  back.position.set(0, 21, -74);
  const view = new THREE.Mesh(new THREE.PlaneGeometry(46, 46), pane);
  view.position.set(0, 21, -73);
  const fireworks = new Fireworks();
  fireworks.mesh.position.set(0, 24, -72.6);
  body.add(back, view, fireworks.mesh);
  const night = { now: 0, to: 0, shut: 0 };
  const light = () => {
    for (const [material, [r, g, b]] of [[pane, [0.26, 0.3, 0.56]], [wall, [0.42, 0.46, 0.62]]] as const) {
      const open = 1 - night.shut * 0.88;
      material.color.setRGB(open * (1 - night.now * (1 - r)), open * (1 - night.now * (1 - g)), open * (1 - night.now * (1 - b)));
    }
  };
  return {
    body,
    celebrate(rockets) {
      for (let i = 0; i < rockets; i++) fireworks.burst((Math.random() - 0.5) * 32, (Math.random() - 0.35) * 20, 7 + Math.random() * 6, i * 0.28 + Math.random() * 0.12);
    },
    step(dt) {
      const falling = Math.abs(night.to - night.now) > 0.004;
      if (falling) {
        night.now += (night.to - night.now) * (1 - Math.exp(-dt * 0.8));
        light();
      }
      return fireworks.step(dt) || falling;
    },
    evening(late) {
      night.to = late;
    },
    dim(dim) {
      night.shut = dim;
      light();
    },
  };
}

let pores: THREE.Texture | null = null;
export function makeOrange(r: number): THREE.Group {
  const orange = new THREE.Group();
  pores ??= share(texture(
    canvas(256, 256, (g, w, h) => {
      g.fillStyle = '#808080';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 1700; i++) dot(g, Math.random() * w, Math.random() * h, 1 + Math.random() * 1.4, i % 2 ? 'rgb(0 0 0 / 0.25)' : 'rgb(255 255 255 / 0.2)');
    }),
    false,
  ));
  const skin = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 20), new THREE.MeshPhysicalMaterial({ color: 0xf47f14, roughness: 0.42, bumpMap: pores, bumpScale: 1.2, clearcoat: 0.35, clearcoatRoughness: 0.4 }));
  skin.scale.y = 0.86;
  skin.position.y = r * 0.86;
  skin.castShadow = skin.receiveShadow = true;
  const shape = new THREE.Shape().moveTo(0, 0).quadraticCurveTo(r * 0.55, r * 0.6, 0, r * 1.5).quadraticCurveTo(-r * 0.55, r * 0.6, 0, 0);
  const leaf = new THREE.Mesh(new THREE.ShapeGeometry(shape, 8), new THREE.MeshStandardMaterial({ color: 0x2e7d3a, roughness: 0.5, side: THREE.DoubleSide }));
  leaf.rotation.set(-1.15, 0.4, 0.5);
  leaf.position.y = r * 1.68;
  leaf.castShadow = true;
  orange.add(skin, leaf);
  return orange;
}
