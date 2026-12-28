/**
 * Mahjong tiles, 2.6 × 3.5 × 1.9 cm: ivory in front, coloured behind, and carved. All of them are drawn in one go, which
 * phones like; what is on each comes from one sheet (`public/art/tiles.webp`, made by `tools/art/`).
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BACK_IDS, TILE_SHEET, tileBacks } from './backs.ts';
import { picture, texture } from './draw.ts';
import { share } from './shared.ts';
import { hop, noHop, settleHop, V, type Hop } from './stage.ts';

export const TILE = { w: 2.6, h: 3.5, d: 1.9 };
/** Ten across and six down, with a margin of 2 of the 204 × 274 pixels of each. */
const SHEET = { across: 10, down: 6 };
/** A tile nobody here has seen the front of. */
export const BLANK = -1;

/** One tile on the table. Move it as you like, then call `touch` on the set. */
export class TileThing {
  readonly p = V(0, 0, 0);
  readonly q = new THREE.Quaternion();
  scale = 1;
  kind = BLANK;
  /** The number of its back in `BACK_IDS`. */
  back = 0;
  /** 0 to 1: lit from inside, for what can be done with it. */
  glow = 0;
  /** 0 to 1: in the shade, for what cannot. */
  shade = 0;
  on = false;
  readonly hop: Hop = noHop();
}

let backs: THREE.Texture | null = null;
/** Where the ivory begins, between the back of a tile and its middle. */
const SEAM = -0.245;
function material(sheet: THREE.Texture): THREE.MeshStandardMaterial {
  const made = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, envMapIntensity: 0.7 });
  made.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uSheet: { value: sheet }, uBacks: { value: (backs ??= share(texture(tileBacks()))) } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aFace;\nvarying vec3 vAt;\nvarying vec4 vFace;\nvarying vec3 vAlong;\nvarying vec3 vUp;')
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        vAt = position;
        vFace = aFace;
        vAlong = normalize(normalMatrix * mat3(instanceMatrix) * vec3(1.0, 0.0, 0.0));
        vUp = normalize(normalMatrix * mat3(instanceMatrix) * vec3(0.0, 1.0, 0.0));`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform sampler2D uSheet;
        uniform sampler2D uBacks;
        varying vec3 vAt;
        varying vec4 vFace;
        varying vec3 vAlong;
        varying vec3 vUp;
        const vec3 IVORY = vec3(0.982, 0.922, 0.775);
        const vec2 CELL = vec2(1.0 / ${SHEET.across}.0, 1.0 / ${SHEET.down}.0);
        /** What is on it, or below zero. */
        float kind;
        vec3 inkAt(vec2 at) {
          vec2 from = vec2(mod(kind, ${SHEET.across}.0), ${SHEET.down - 1}.0 - floor(kind / ${SHEET.across}.0));
          return texture2D(uSheet, (from + at * vec2(200.0 / 204.0, 270.0 / 274.0) + vec2(2.0 / 204.0, 2.0 / 274.0)) * CELL).rgb;
        }
        // Painted is carved: how far the colour is from ivory says how deep.
        float carved(vec3 ink) { return smoothstep(0.05, 0.42, max(1.0 - ink.r / IVORY.r, 1.0 - ink.b / IVORY.b)); }
        bool isFace;
        vec2 onFace;`,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        kind = floor(vFace.x + 0.5);
        float back = floor(vFace.y + 0.5);
        onFace = vAt.xy / vec2(${TILE.w}, ${TILE.h}) + 0.5;
        isFace = vAt.z > ${(TILE.d / 2 - 0.06).toFixed(2)} && vFace.x >= 0.0;
        // Two sheets joined with a dovetail: a sharp line between them.
        float behind = 1.0 - smoothstep(${(SEAM - 0.025).toFixed(3)}, ${(SEAM + 0.025).toFixed(3)}, vAt.z);
        float deep = clamp((vAt.z + ${(TILE.d / 2).toFixed(3)}) / ${(TILE.d / 2 + SEAM).toFixed(3)}, 0.02, 0.98);
        vec3 side = textureLod(uBacks, vec2((back + deep) / ${BACK_IDS.length}.0, ${(TILE_SHEET.side / 2 / (TILE_SHEET.h + TILE_SHEET.side)).toFixed(5)}), 0.0).rgb;
        // From behind, left and right change places.
        vec2 on = vec2(1.0 - onFace.x, onFace.y) * 0.984 + 0.008;
        vec3 print = texture2D(uBacks, vec2((back + on.x) / ${BACK_IDS.length}.0, (${TILE_SHEET.side}.0 + on.y * ${TILE_SHEET.h}.0) / ${TILE_SHEET.h + TILE_SHEET.side}.0)).rgb;
        vec3 tone = mix(IVORY, vAt.z < ${(-TILE.d / 2 + 0.05).toFixed(2)} ? print : side, behind);
        if (isFace) {
          vec3 ink = inkAt(onFace);
          tone = mix(tone, ink, smoothstep(0.02, 0.12, max(1.0 - ink.r / IVORY.r, 1.0 - ink.b / IVORY.b)));
        }
        diffuseColor.rgb *= tone * (1.0 - vFace.w * 0.62);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        if (isFace) {
          vec2 step = vec2(1.5 / 200.0, 1.5 / 270.0);
          float across = carved(inkAt(onFace + vec2(step.x, 0.0))) - carved(inkAt(onFace - vec2(step.x, 0.0)));
          float along = carved(inkAt(onFace + vec2(0.0, step.y))) - carved(inkAt(onFace - vec2(0.0, step.y)));
          normal = normalize(normal + vAlong * across * 0.85 + vUp * along * 0.85);
        }`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.66, 0.16) * vFace.z * (isFace ? 0.13 : 0.9);');
  };
  return made;
}

export class TileSet {
  readonly mesh: THREE.InstancedMesh;
  readonly all: TileThing[];
  /** The sheet, once it is here. */
  sheet: HTMLImageElement | null = null;
  /** The sheet as the graphics card takes it: a large picture. */
  readonly picture: THREE.Texture;
  private readonly faces: THREE.InstancedBufferAttribute;
  private readonly matrix = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private readonly tilt = new THREE.Quaternion();
  private readonly lean = new THREE.Euler();
  private readonly spot = V(0, 0, 0);
  private readonly size = V(1, 1, 1);
  private dirty = true;

  /** `onLoad`: the sheet has arrived, and the tiles have to be drawn again. */
  constructor(max: number, onLoad: () => void) {
    const shape = new RoundedBoxGeometry(TILE.w, TILE.h, TILE.d, 3, 0.3);
    shape.clearGroups();
    this.faces = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.faces.setUsage(THREE.DynamicDrawUsage);
    shape.setAttribute('aFace', this.faces);
    this.picture = picture('tiles.webp', (image) => {
      this.sheet = image;
      onLoad();
    });
    this.mesh = new THREE.InstancedMesh(shape, material(this.picture), max);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.all = Array.from({ length: max }, () => new TileThing());
  }
  take(kind: number): TileThing {
    const free = this.all.find((tile) => !tile.on);
    if (!free) throw new Error('There are no more tiles in the box');
    Object.assign(free, { on: true, kind, back: 0, glow: 0, shade: 0, scale: 1 });
    Object.assign(free.hop, noHop());
    this.dirty = true;
    return free;
  }
  put(tile: TileThing) {
    tile.on = false;
    this.dirty = true;
  }
  clear() {
    for (const tile of this.all) tile.on = false;
    this.dirty = true;
  }
  touch() {
    this.dirty = true;
  }
  /** The table has been hit at this place, and everything on it jumps. */
  jolt(x: number, z: number, power: number, except?: TileThing) {
    for (const tile of this.all) if (tile.on && tile !== except) hop(tile.hop, (62 * power) / (1 + Math.hypot(tile.p.x - x, tile.p.z - z) * 0.045));
    this.dirty = true;
  }
  /** False if nothing has moved. */
  step(dt: number): boolean {
    let moving = false;
    for (const tile of this.all) if (tile.on && settleHop(tile.hop, dt)) moving = true;
    if (!moving && !this.dirty) return false;
    this.dirty = false;
    this.all.forEach((tile, i) => {
      const { p, q, hop: jump, scale } = tile;
      this.size.setScalar(tile.on ? scale : 0);
      this.turn.copy(q);
      if (jump.rx || jump.rz) this.turn.multiply(this.tilt.setFromEuler(this.lean.set(jump.rx, 0, jump.rz)));
      this.mesh.setMatrixAt(i, this.matrix.compose(this.spot.set(p.x, p.y + jump.y, p.z), this.turn, this.size));
      this.faces.setXYZW(i, tile.kind, tile.back, tile.glow, tile.shade);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.faces.needsUpdate = true;
    return true;
  }
}

const [FW, FH] = [200, 270];
/** What the thumb can feel of a tile: where its carving has an edge. Mirrored, for it is felt from behind. */
export function edgesOf(sheet: HTMLImageElement, kind: number): ImageData {
  const face = document.createElement('canvas');
  [face.width, face.height] = [FW, FH];
  const g = face.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(sheet, (kind % SHEET.across) * 204 + 2, Math.floor(kind / SHEET.across) * 274 + 2, FW, FH, 0, 0, FW, FH);
  const { data } = g.getImageData(0, 0, FW, FH);
  const deep = new Float32Array(FW * FH);
  for (let i = 0; i < deep.length; i++) deep[i] = Math.min(1, Math.max(0, Math.max(1 - data[i * 4]! / 253, 1 - data[i * 4 + 2]! / 228) * 2.6));
  const out = new ImageData(FW, FH);
  for (let y = 1; y < FH - 1; y++)
    for (let x = 1; x < FW - 1; x++) {
      const i = y * FW + x;
      const slope = Math.hypot(deep[i + 1]! - deep[i - 1]!, deep[i + FW]! - deep[i - FW]!);
      out.data.set([255, 246, 220, Math.min(255, slope * 330)], (y * FW + (FW - 1 - x)) * 4);
    }
  return out;
}
export const FEEL_SIZE = [FW, FH] as const;
