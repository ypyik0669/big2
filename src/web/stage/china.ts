/** The china of the house: the bowl over the dice, and the same bowl when somebody breaks it; coffee cups as in every kopitiam. */
import * as THREE from 'three';
import { blank, canvas, dot, nyonya, texture } from './draw.ts';
import { share } from './shared.ts';

let paint: THREE.Texture | null = null;
/** Painted like those for the birthday noodles. */
const bowlPaint = () =>
  (paint ??= share(texture(
    canvas(1024, 256, (g, w, h) => {
      g.fillStyle = '#f3b6c6';
      g.fillRect(0, 0, w, h);
      nyonya(g, 0, h - 58, w, 58, 57, '#17706c');
      for (let i = 0; i < 8; i++) {
        const [x, y] = [(i + 0.5) * (w / 8), h * 0.42];
        for (let p = 0; p < 8; p++) dot(g, x + Math.cos((p * Math.PI) / 4) * 25, y + Math.sin((p * Math.PI) / 4) * 25, 15, p % 2 ? '#c9252b' : '#e8527a');
        dot(g, x, y, 17, '#f4c542');
        dot(g, x + w / 16, y + 34, 8, '#12734f');
        dot(g, x + w / 16, y - 30, 8, '#12734f');
      }
      g.fillStyle = '#f4c542';
      g.fillRect(0, 0, w, 9);
      g.fillRect(0, h - 66, w, 6);
    }),
  )));
/** For what is there for a moment only. The bowl over the dice, which everybody looks at all the time, has a second coat. */
const glaze = (more = {}) => new THREE.MeshStandardMaterial({ map: blank(), roughness: 0.16, side: THREE.DoubleSide, ...more });

/** From the middle of its foot down the outside to the rim, and back up inside. It lies on its rim. */
const OUTLINE = [[0, 5], [1.9, 5], [2.0, 5.5], [2.25, 5.5], [2.3, 4.95], [3.4, 4.5], [4.5, 3.4], [5.1, 1.9], [5.35, 0.35], [5.5, 0], [5.25, 0], [5, 1.8], [4.3, 3.2], [3.2, 4.2], [0, 4.6]] as const;
const TALL = 5.5;
/** A bowl turned upside down. */
export function makeBowl(): THREE.Mesh {
  const shine = new THREE.MeshPhysicalMaterial({ map: bowlPaint(), roughness: 0.22, clearcoat: 0.8, clearcoatRoughness: 0.1, side: THREE.DoubleSide });
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(OUTLINE.map(([x, y]) => new THREE.Vector2(x, y)), 48), shine);
  bowl.castShadow = bowl.receiveShadow = true;
  return bowl;
}
export interface Shard {
  piece: THREE.Mesh;
  /** Where it belongs in the bowl. */
  home: THREE.Vector3;
}
/** The same bowl the right way up, in `n` pieces that fit together. The gold in its joints cannot be seen yet. */
export function makeBrokenBowl(n: number): { body: THREE.Group; shards: Shard[]; gold: THREE.MeshBasicMaterial } {
  const body = new THREE.Group();
  const outline = [...OUTLINE].reverse().map(([x, y]) => new THREE.Vector2(x, TALL - y));
  const material = glaze({ map: bowlPaint() });
  const gold = new THREE.MeshBasicMaterial({ map: blank(), color: 0xffcf4a, transparent: true, opacity: 0 });
  // Uneven, as things break.
  const cuts = Array.from({ length: n + 1 }, (_, i) => ((i + (i === 0 || i === n ? 0 : ((i * 7) % 5) * 0.09 - 0.18)) / n) * Math.PI * 2);
  const shards = Array.from({ length: n }, (_, i): Shard => {
    const [from, to] = [cuts[i]!, cuts[i + 1]!];
    const shape = new THREE.LatheGeometry(outline, 10, from, to - from);
    const { uv } = shape.attributes;
    // Each piece keeps its own part of the painting.
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (from + uv.getX(k) * (to - from)) / (Math.PI * 2), 1 - uv.getY(k));
    const middle = (from + to) / 2;
    const home = new THREE.Vector3(Math.sin(middle) * 3.6, 2.6, Math.cos(middle) * 3.6);
    shape.translate(-home.x, -home.y, -home.z);
    const piece = new THREE.Mesh(shape, material);
    piece.position.copy(home);
    piece.castShadow = piece.receiveShadow = true;
    body.add(piece);
    return { piece, home };
  });
  for (const a of cuts.slice(0, n)) {
    const line = OUTLINE.slice(4, 10).map(([x, y]) => new THREE.Vector3(Math.sin(a) * (x + 0.03), TALL - y, Math.cos(a) * (x + 0.03)));
    body.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), 14, 0.13, 6), gold));
  }
  return { body, shards, gold };
}

let flowers: THREE.Texture | null = null;
/** A thick white cup with green flowers round it, full of kopi, on its saucer. */
export function makeCup(): THREE.Group {
  flowers ??= share(texture(
    canvas(512, 128, (g, w, h) => {
      g.fillStyle = '#fbf8ef';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#1f7f4f';
      g.fillRect(0, h * 0.3, w, 4);
      for (let i = 0; i < 6; i++) {
        const [x, y] = [(i + 0.5) * (w / 6), h * 0.56];
        for (let p = 0; p < 5; p++) dot(g, x + Math.cos(p * 1.257) * 13, y + Math.sin(p * 1.257) * 13, 9, '#1f7f4f');
        dot(g, x, y, 6, '#fbf8ef');
        dot(g, x + w / 12, y, 5, '#1f7f4f');
      }
    }),
  ));
  const cup = new THREE.Group();
  const line = (points: readonly (readonly [number, number])[]) => points.map(([x, y]) => new THREE.Vector2(x, y));
  const china = glaze({ color: 0xfbf8ef });
  const saucer = new THREE.Mesh(new THREE.LatheGeometry(line([[0, 0.02], [1.6, 0.02], [2.8, 0.42], [3.05, 0.6], [2.85, 0.62], [1.6, 0.26], [0, 0.24]]), 32), china);
  const wall = new THREE.Mesh(new THREE.LatheGeometry(line([[1.05, 0.28], [1.2, 0.4], [1.66, 1.05], [1.9, 2.1], [1.95, 2.7]]), 32), glaze({ map: flowers }));
  const inside = new THREE.Mesh(new THREE.LatheGeometry(line([[1.95, 2.7], [1.76, 2.7], [1.68, 2.1], [1.4, 1.1], [0, 0.6]]), 32), china);
  const kopi = new THREE.Mesh(new THREE.CircleGeometry(1.7, 28), new THREE.MeshStandardMaterial({ color: 0x3a1c0c, roughness: 0.1 }));
  kopi.rotation.x = -Math.PI / 2;
  kopi.position.y = 2.28;
  const ear = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.2, 10, 20, Math.PI * 1.2), china);
  ear.position.set(1.92, 1.62, 0);
  ear.rotation.z = -Math.PI * 0.6;
  for (const part of [saucer, wall, inside, ear]) part.castShadow = part.receiveShadow = true;
  cup.add(saucer, wall, inside, kopi, ear);
  return cup;
}
