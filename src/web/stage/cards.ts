/** A whole pack of cards, all drawn in one go. What is on each comes from one sheet, which is painted when a table opens. */
import * as THREE from 'three';
import { suitOf, type Card } from '../../engine/cards.ts';
import { pips } from '../../games/cards.ts';
import { TURTLE } from '../../games/turtle/turtle.ts';
import { BACK_IDS, cardBack, paintBack } from './backs.ts';
import { canvas, CARD_PX, cardFace, cardMarks, paintFace, paintTurtle, texture } from './draw.ts';
import { share, Shelf } from './shared.ts';
import { hop, noHop, settleHop, V, type Hop } from './stage.ts';
import { CARD, cardShape } from './things.ts';

/** The backs come after the fronts. */
const FIRST_BACK = TURTLE + 1;
const SHEET = { across: 10, down: Math.ceil((FIRST_BACK + BACK_IDS.length) / 10), w: 200, h: 280 };
let sheet: THREE.Texture | null = null;
/** Only once: painting it takes a moment, and it stays the same. */
function cardSheet(): THREE.Texture {
  if (sheet) return sheet;
  const { across, down, w, h } = SHEET;
  sheet = share(texture(
    canvas(across * w, down * h, (g) => {
      const at = (cell: number, paint: () => void) => {
        g.save();
        g.translate((cell % across) * w, Math.floor(cell / across) * h);
        g.beginPath();
        g.rect(0, 0, w, h);
        g.clip();
        g.scale(w / CARD_PX[0], h / CARD_PX[1]);
        paint();
        g.restore();
      };
      for (let card = 0; card < 52; card++) at(card, () => paintFace(g, pips(card) - 1, suitOf(card)));
      at(TURTLE, () => paintTurtle(g));
      BACK_IDS.forEach((id, i) => at(FIRST_BACK + i, () => paintBack(g, id)));
    }),
  ));
  return sheet;
}

/** One card on the table. Move it as you like, then call `touch` on the set. */
export class CardPiece {
  readonly p = V(0, 0, 0);
  readonly q = new THREE.Quaternion();
  scale = 1;
  /** Null: nobody here knows what it is, and it has two backs. */
  card: Card | null = null;
  /** The number of its back in `BACK_IDS`. */
  back = 0;
  glow = 0;
  shade = 0;
  on = false;
  readonly hop: Hop = noHop();
}

function material(): THREE.MeshStandardMaterial {
  const made = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, envMapIntensity: 0.55 });
  made.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uSheet: { value: cardSheet() } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aFace;\nvarying vec3 vAt;\nvarying vec4 vFace;\nvarying float vSide;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;\nvFace = aFace;\nvSide = objectNormal.z;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uSheet;\nvarying vec3 vAt;\nvarying vec4 vFace;\nvarying float vSide;')
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        vec2 at = vAt.xy / vec2(${CARD.w.toFixed(1)}, ${CARD.h.toFixed(1)}) + 0.5;
        vec3 tone = vec3(0.9, 0.82, 0.67);
        if (abs(vSide) > 0.5) {
          float cell = floor((vSide > 0.0 && vFace.x >= 0.0 ? vFace.x : vFace.y) + 0.5);
          vec2 from = vec2(mod(cell, ${SHEET.across}.0), ${SHEET.down - 1}.0 - floor(cell / ${SHEET.across}.0));
          // A little inside its own field, or its neighbours would show along the edge.
          vec2 in_ = (vSide > 0.0 ? at : vec2(1.0 - at.x, at.y)) * 0.984 + 0.008;
          tone = texture2D(uSheet, (from + in_) / vec2(${SHEET.across}.0, ${SHEET.down}.0)).rgb;
        }
        diffuseColor.rgb *= tone * (1.0 - vFace.w * 0.6);`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.66, 0.16) * vFace.z * (abs(vSide) > 0.5 ? 0.12 : 1.0);');
  };
  return made;
}

export class CardSet {
  readonly mesh: THREE.InstancedMesh;
  readonly all: CardPiece[];
  private readonly faces: THREE.InstancedBufferAttribute;
  private readonly matrix = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private readonly tilt = new THREE.Quaternion();
  private readonly lean = new THREE.Euler();
  private readonly spot = V(0, 0, 0);
  private readonly size = V(1, 1, 1);
  private dirty = true;

  constructor(max: number) {
    const shape = new THREE.ExtrudeGeometry(cardShape, { depth: 0.07, bevelEnabled: false, curveSegments: 5 });
    shape.translate(0, 0, -0.035);
    shape.clearGroups();
    this.faces = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.faces.setUsage(THREE.DynamicDrawUsage);
    shape.setAttribute('aFace', this.faces);
    this.mesh = new THREE.InstancedMesh(shape, material(), max);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.all = Array.from({ length: max }, () => new CardPiece());
  }
  take(card: Card | null): CardPiece {
    const free = this.all.find((piece) => !piece.on);
    if (!free) throw new Error('There are no more cards in the pack');
    Object.assign(free, { on: true, card, back: 0, glow: 0, shade: 0, scale: 1 });
    Object.assign(free.hop, noHop());
    this.dirty = true;
    return free;
  }
  put(piece: CardPiece) {
    piece.on = false;
    this.dirty = true;
  }
  clear() {
    for (const piece of this.all) piece.on = false;
    this.dirty = true;
  }
  touch() {
    this.dirty = true;
  }
  /** The table has been hit at this place, and everything on it jumps. */
  jolt(x: number, z: number, power: number) {
    for (const piece of this.all) if (piece.on) hop(piece.hop, (54 * power * piece.scale ** 0.5) / (1 + Math.hypot(piece.p.x - x, piece.p.z - z) * 0.05));
    this.dirty = true;
  }
  /** False if nothing has moved. */
  step(dt: number): boolean {
    let moving = false;
    for (const piece of this.all) if (piece.on && settleHop(piece.hop, dt)) moving = true;
    if (!moving && !this.dirty) return false;
    this.dirty = false;
    this.all.forEach((piece, i) => {
      const { p, q, hop: jump, scale } = piece;
      this.size.setScalar(piece.on ? scale : 0);
      // Thin as it is, a card that tilts stands on its lower edge, or half of it would be in the table.
      const edge = (Math.abs(jump.rx) * CARD.h + Math.abs(jump.rz) * CARD.w) * 0.5 * scale;
      this.turn.copy(q);
      if (jump.rx || jump.rz) this.turn.multiply(this.tilt.setFromEuler(this.lean.set(jump.rx, jump.rz, 0)));
      this.mesh.setMatrixAt(i, this.matrix.compose(this.spot.set(p.x, p.y + jump.y + edge, p.z), this.turn, this.size));
      this.faces.setXYZW(i, piece.card ?? -1, FIRST_BACK + piece.back, piece.glow, piece.shade);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.faces.needsUpdate = true;
    return true;
  }
}

// --- Turning a card up slowly ---

const [ACROSS, DOWN] = [22, 30];
/** How tightly the card bends, in centimetres. */
const BEND = 1.15;
/** The backs that have been peeled at this table. */
const backPrints = new Shelf<string, THREE.Texture>(3, (print) => [print], { forOneTable: true });

/**
 * One card that lies face down and is peeled up from its edge by a finger, 眯牌. It bends round a line half way between
 * where the finger took hold and where it is now, as paper does.
 */
export class PeelCard {
  readonly body = new THREE.Group();
  private readonly top: THREE.Mesh<THREE.MeshStandardMaterial>;
  private readonly under: THREE.Mesh<THREE.MeshStandardMaterial>;
  private readonly flat: Float32Array;

  constructor(card: Card, back: string) {
    const shape = new THREE.PlaneGeometry(CARD.w, CARD.h, ACROSS, DOWN);
    const { position, uv } = shape.attributes;
    this.flat = new Float32Array(position.count * 2);
    // Seen from above the front lies underneath, so left and right change places.
    const under = shape.clone();
    for (let i = 0; i < position.count; i++) {
      this.flat[i * 2] = position.getX(i);
      this.flat[i * 2 + 1] = position.getY(i);
      under.attributes.uv.setXY(i, 1 - uv.getX(i), uv.getY(i));
    }
    const backPrint = backPrints.get(back, () => texture(cardBack(back)));
    this.top = new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ map: backPrint, roughness: 0.6, envMapIntensity: 0.55, alphaTest: 0.5 }));
    this.under = new THREE.Mesh(under, new THREE.MeshStandardMaterial({ map: texture(cardMarks(pips(card) - 1, suitOf(card))), roughness: 0.6, envMapIntensity: 0.55, alphaTest: 0.5, side: THREE.BackSide }));
    this.top.castShadow = this.top.receiveShadow = true;
    this.body.add(this.top, this.under);
    this.body.visible = false;
  }
  /** The line it bends round: which way it lies, and how far from the middle. Beyond it the card goes up and over. */
  private fold(held: { x: number; y: number }, at: { x: number; y: number }) {
    const [dx, dy] = [held.x - at.x, held.y - at.y];
    const far = Math.hypot(dx, dy);
    if (far <= 0.01) return { ux: 1, uy: 0, line: Infinity };
    const [ux, uy] = [dx / far, dy / far];
    return { ux, uy, line: held.x * ux + held.y * uy - far / 2 - (BEND * Math.PI) / 4 };
  }
  /** Where the middle of the card has got to once all of it has gone over. */
  middle(held: { x: number; y: number }, at: { x: number; y: number }): { x: number; y: number } {
    const { ux, uy, line } = this.fold(held, at);
    const over = 2 * line + Math.PI * BEND;
    return { x: ux * over, y: uy * over };
  }
  /** `held` is where the finger took hold and `at` where it is now, in centimetres from the middle of the card. */
  bend(held: { x: number; y: number }, at: { x: number; y: number }) {
    const { ux, uy, line } = this.fold(held, at);
    for (const [mesh, lift] of [[this.top, 0.03], [this.under, 0]] as const) {
      const { position } = mesh.geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        const [x, y] = [this.flat[i * 2]!, this.flat[i * 2 + 1]!];
        const past = x * ux + y * uy - line;
        if (past <= 0) {
          position.setXYZ(i, x, y, lift);
          continue;
        }
        const turn = Math.min(Math.PI, past / BEND);
        const over = past - turn * BEND;
        // Along the bend, and after half a turn flat on its back.
        const along = Math.sin(turn) * (BEND - lift) - over - past;
        const up = BEND - Math.cos(turn) * (BEND - lift);
        position.setXYZ(i, x + ux * along, y + uy * along, up);
      }
      position.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
    }
  }
  /** Now everybody may see the number: the ordinary print takes the place of the marks. */
  print(card: Card) {
    this.under.material.map?.dispose();
    this.under.material.map = texture(cardFace(pips(card) - 1, suitOf(card)));
    this.under.material.needsUpdate = true;
  }
  dispose() {
    this.under.material.map?.dispose();
    for (const mesh of [this.top, this.under]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
