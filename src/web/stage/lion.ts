/** The head of a southern lion, about 13 centimetres wide: fur, eyes that shut, ears that listen, and a mouth with something in it. */
import * as THREE from 'three';
import { blank, canvas, dot, picture, texture } from './draw.ts';
import { share } from './shared.ts';
import { V } from './stage.ts';

const matte = (color: number, roughness = 0.7, more = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...more });
const shiny = (color: number) => matte(color, 0.12);
/** Seen from both sides. */
const lining = (color: number) => new THREE.MeshStandardMaterial({ map: blank(), color, roughness: 0.55, side: THREE.DoubleSide });

/** A flock of wool: round in the middle, and soft at its tip. */
const tuft = new THREE.LatheGeometry([[0, 0], [0.34, 0.12], [0.5, 0.4], [0.4, 0.72], [0.16, 0.95], [0, 1]].map(([x, y]) => new THREE.Vector2(x!, y!)), 6);
const UP = V(0, 1, 0);
/** Fur along a line. `way`: where it grows to at this part of the line. */
function fur(line: THREE.Curve3, n: number, { long, wide = 0.55, colour = 0xfffbf0, way, wild = 0.35 }: { long: number; wide?: number; colour?: number; way(t: number, at: THREE.Vector3): THREE.Vector3; wild?: number }): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(tuft.clone(), matte(0xffffff, 0.95), n);
  const [matrix, turn, size] = [new THREE.Matrix4(), new THREE.Quaternion(), V(1, 1, 1)];
  const shade = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const at = line.getPoint(t);
    const to = way(t, at).normalize().add(V((Math.random() - 0.5) * wild, (Math.random() - 0.5) * wild, (Math.random() - 0.5) * wild)).normalize();
    size.set(wide * (0.8 + Math.random() * 0.4), long * (0.75 + Math.random() * 0.5), wide * (0.8 + Math.random() * 0.4));
    mesh.setMatrixAt(i, matrix.compose(at, turn.setFromUnitVectors(UP, to), size));
    mesh.setColorAt(i, shade.set(colour).multiplyScalar(0.86 + Math.random() * 0.14));
  }
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
const loop = (points: readonly (readonly [number, number, number])[], closed = false) => new THREE.CatmullRomCurve3(points.map((p) => V(...p)), closed);

let [face, silk]: (THREE.Texture | null)[] = [null, null];
/** Its face: red, with the swirls and scales that are painted on every lion. */
const skin = () =>
  (face ??= share(texture(
    canvas(1024, 512, (g, w, h) => {
      g.fillStyle = '#d92f42';
      g.fillRect(0, 0, w, h);
      g.lineCap = 'round';
      // The front of the ball is at a quarter of the picture.
      const front = w * 0.25;
      for (const side of [-1, 1]) {
        for (const [r, colour, wide] of [[86, '#f4c542', 15], [64, '#fffbf0', 7], [46, '#0f8a7e', 15]] as const) {
          g.strokeStyle = colour;
          g.lineWidth = wide;
          g.beginPath();
          g.arc(front + side * 168, h * 0.6, r, side > 0 ? 0.4 : Math.PI - 0.4, side > 0 ? 5.2 : Math.PI - 5.2, side < 0);
          g.stroke();
        }
        dot(g, front + side * 168, h * 0.6, 17, '#f4c542');
      }
      for (let y = 0; y < 5; y++)
        for (let x = 0; x < 26; x++) {
          const at = (x + (y % 2) / 2) * (w / 26);
          if (Math.abs(at - front) < 200 && y > 1) continue;
          g.strokeStyle = '#f4c542';
          g.lineWidth = 6;
          g.beginPath();
          g.arc(at, 40 + y * 38, 18, 0, Math.PI);
          g.stroke();
        }
    }),
  )));
const cape = () =>
  (silk ??= share(texture(
    canvas(512, 1024, (g, w, h) => {
      const bands = ['#d92f42', '#f4c542', '#0f8a7e', '#e8527a'];
      const tall = h / 12;
      for (let i = 0; i < 12; i++) {
        g.fillStyle = bands[i % bands.length]!;
        g.fillRect(0, i * tall, w, tall);
        g.fillStyle = 'rgb(255 251 240 / 0.95)';
        for (let x = 0; x < w; x += 9) g.fillRect(x, i * tall - 4, 6, 20 + ((x * 7) % 13));
        for (let x = 16; x < w; x += 34) dot(g, x, (i + 0.62) * tall, 7, i % 2 ? '#d92f42' : '#f4c542');
      }
    }),
  )));

export interface Lion {
  body: THREE.Group;
  /** Turns on the body: up, to the side, and leaning. */
  head: THREE.Group;
  /** Follows the head: straight back, or hanging down by this much of a right angle. */
  hang(down: number): void;
  /** Eyes: 0 open, 1 shut. */
  blink(shut: number): void;
  /** Ears and pompoms, by how far they swing. */
  listen(swing: number): void;
  /** Mouth: 0 shut, 1 wide open. */
  open(wide: number): void;
}
export function makeLion(): Lion {
  const body = new THREE.Group();
  const head = new THREE.Group();
  body.add(head);
  const cast = <T extends THREE.Object3D>(thing: T, into: THREE.Object3D = head): T => {
    thing.castShadow = thing.receiveShadow = true;
    into.add(thing);
    return thing;
  };
  const skull = cast(new THREE.Mesh(new THREE.SphereGeometry(5.6, 40, 28), new THREE.MeshStandardMaterial({ map: skin(), roughness: 0.36 })));
  skull.scale.set(1.06, 0.92, 0.94);
  skull.position.y = 0.9;
  // Its coat follows it over the edge of the table.
  const shape = new THREE.CylinderGeometry(4.9, 5.6, 36, 26, 1, true, Math.PI / 2, Math.PI);
  shape.translate(0, -18, 0);
  const coat = cast(new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ map: cape(), roughness: 0.8, side: THREE.DoubleSide })), body);
  coat.position.set(0, -0.4, -1.4);

  // A mane round the face.
  cast(fur(loop([[-5.7, -2.6, 0.6], [-6.2, 1.2, 0.2], [-4.6, 4.6, 0.2], [0, 6.1, 0.4], [4.6, 4.6, 0.2], [6.2, 1.2, 0.2], [5.7, -2.6, 0.6]]), 190, { long: 2.1, wide: 0.9, way: (_, { x, y }) => V(x, y - 0.4, -2.6), wild: 0.6 }));
  cast(fur(loop([[-4.4, 2.4, 3.2], [-2.4, 4.1, 3.5], [0, 3.3, 4.8], [2.4, 4.1, 3.5], [4.4, 2.4, 3.2]]), 60, { long: 1.05, wide: 0.62, colour: 0xf4c542, way: (_, { x }) => V(x * 0.25, 1, 0.7) }));

  // The horn, and the mirror in which bad spirits see themselves.
  const horn = cast(new THREE.Mesh(new THREE.ConeGeometry(0.95, 3.6, 16), shiny(0x0f8a7e)));
  horn.position.set(0, 7, 1);
  horn.rotation.x = -0.32;
  const rim = cast(new THREE.Mesh(new THREE.TorusGeometry(1, 0.24, 10, 28), matte(0xf4c542, 0.35, { metalness: 0.5 })));
  rim.position.set(0, 4.5, 4.6);
  rim.rotation.x = -0.55;
  const mirror = cast(new THREE.Mesh(new THREE.CircleGeometry(1, 28), matte(0xdfe9ea, 0.08, { metalness: 0.95 })));
  mirror.position.copy(rim.position);
  mirror.rotation.x = -0.55;

  const lids: THREE.Mesh[] = [];
  const ears: THREE.Group[] = [];
  const poms: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    // Large round eyes, that look at whoever is before them.
    const eye = new THREE.Group();
    eye.position.set(side * 2.55, 1.5, 4.35);
    eye.rotation.y = side * 0.24;
    const ball = cast(new THREE.Mesh(new THREE.SphereGeometry(1.75, 28, 20), shiny(0xfffdf6)), eye);
    ball.scale.z = 0.86;
    const iris = cast(new THREE.Mesh(new THREE.SphereGeometry(1.02, 24, 16), shiny(0x17201f)), eye);
    iris.position.set(-side * 0.12, -0.04, 0.82);
    iris.scale.z = 0.72;
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.27, 12, 8), matte(0xffffff, 0.2, { emissive: 0xffffff }));
    light.position.set(-side * 0.12 - 0.34, 0.42, 1.42);
    eye.add(light);
    const lid = cast(new THREE.Mesh(new THREE.SphereGeometry(1.9, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), lining(0xf4c542)), eye);
    lid.scale.z = 0.9;
    const lashes = fur(loop([[-1.8, 0, 0.5], [-1.2, 0, 1.55], [0, 0, 1.98], [1.2, 0, 1.55], [1.8, 0, 0.5]]), 22, { long: 0.95, wide: 0.4, way: (_, { x }) => V(x * 0.3, 0.12, 1), wild: 0.2 });
    lid.add(lashes);
    lids.push(lid);
    head.add(eye);
    const ring = Array.from({ length: 10 }, (_, i) => [Math.cos((i / 10) * 6.283) * 2.05, Math.sin((i / 10) * 6.283) * 1.95, 0.1] as const);
    eye.add(cast(fur(loop(ring, true), 40, { long: 0.8, wide: 0.54, way: (_, { x, y }) => V(x, y, 0.3) }), eye));

    // Ears like leaves.
    const ear = new THREE.Group();
    ear.position.set(side * 5.2, 4.1, -0.2);
    const shell = cast(new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), matte(0xd92f42, 0.6)), ear);
    shell.scale.set(1.35, 2.3, 0.5);
    shell.position.y = 1.7;
    const inner = cast(new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), matte(0xf08aa2, 0.7)), ear);
    inner.scale.set(0.9, 1.7, 0.42);
    inner.position.set(0, 1.6, 0.2);
    ear.add(cast(fur(loop([[-1.3, 0.4, 0], [-1.35, 2.2, 0], [0, 4, 0], [1.35, 2.2, 0], [1.3, 0.4, 0]]), 36, { long: 0.75, wide: 0.5, way: (_, { x, y }) => V(x, y - 1.6, 0.3) }), ear));
    ears.push(ear);
    head.add(ear);

    const pom = new THREE.Group();
    pom.position.set(side * 2.3, 5.4, 3);
    const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.4, 6), matte(0xf4c542, 0.4));
    wire.position.y = 1.2;
    pom.add(wire);
    const puff = Array.from({ length: 12 }, (_, i) => [Math.cos(i * 2.4) * 0.12, 2.5 + (i / 12 - 0.5) * 0.3, Math.sin(i * 2.4) * 0.12] as const);
    pom.add(cast(fur(loop(puff), 60, { long: 0.9, wide: 0.5, colour: side > 0 ? 0xe8527a : 0x19a596, way: () => V(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5), wild: 0.1 }), pom));
    poms.push(pom);
    head.add(pom);
  }

  // Nose and cheeks.
  const nose = cast(new THREE.Mesh(new THREE.SphereGeometry(1.35, 24, 16), shiny(0x0f8a7e)));
  nose.scale.set(1.25, 0.86, 0.9);
  nose.position.set(0, -0.75, 5.7);
  for (const side of [-1, 1]) {
    const hole = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 8), matte(0x0a2b29, 0.9));
    hole.position.set(side * 0.62, -0.8, 6.75);
    head.add(hole);
    const cheek = cast(new THREE.Mesh(new THREE.SphereGeometry(1.25, 20, 14), matte(0xe8527a, 0.55)));
    cheek.position.set(side * 3.9, -1.2, 3.9);
  }

  // The mouth: a red hollow, the lip above it, and the jaw below, with a beard.
  const throat = new THREE.Mesh(new THREE.SphereGeometry(4.2, 28, 18), matte(0x5a0d16, 0.95));
  throat.scale.set(1.02, 0.62, 0.92);
  throat.position.set(0, -2.7, 1.2);
  head.add(throat);
  const lip = loop([[-4.9, -2.7, 1.8], [-3.5, -2.35, 4.4], [0, -2.1, 5.9], [3.5, -2.35, 4.4], [4.9, -2.7, 1.8]]);
  cast(new THREE.Mesh(new THREE.TubeGeometry(lip, 40, 0.6, 12), matte(0xf4c542, 0.45)));
  cast(fur(lip, 60, { long: 0.95, wide: 0.6, way: (_, { x, z }) => V(x * 0.7, 0.2, z * 0.6) }));
  const jaw = new THREE.Group();
  jaw.position.set(0, -3.1, 0.4);
  const bone = loop([[-4.6, -0.1, 1.2], [-3.3, -0.4, 3.9], [0, -0.55, 5.2], [3.3, -0.4, 3.9], [4.6, -0.1, 1.2]]);
  cast(new THREE.Mesh(new THREE.TubeGeometry(bone, 40, 0.62, 12), matte(0xf4c542, 0.45)), jaw);
  const floor = cast(new THREE.Mesh(new THREE.SphereGeometry(4.3, 28, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), lining(0xb51f30)), jaw);
  floor.scale.set(1.05, 0.34, 1.02);
  floor.position.set(0, -0.3, 0.8);
  const tongue = cast(new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), matte(0xf08aa2, 0.5)), jaw);
  tongue.scale.set(2, 0.42, 2.9);
  tongue.position.set(0, 0.05, 2.4);
  jaw.add(cast(fur(bone, 100, { long: 2.4, wide: 0.82, way: (_, { x, z }) => V(x * 0.42, -1.5, z * 0.45), wild: 0.5 }), jaw));
  head.add(jaw);

  const lion: Lion = {
    body,
    head,
    hang: (down) => (coat.rotation.x = Math.PI / 2 - (down * Math.PI) / 2),
    blink: (shut) => lids.forEach((lid) => (lid.rotation.x = -0.75 + shut * 1.45)),
    listen(swing) {
      ears.forEach((ear, i) => ear.rotation.set(0, 0, (i ? -1 : 1) * (0.5 + swing * 0.42)));
      poms.forEach((pom, i) => pom.rotation.set(-swing * 0.3, 0, (i ? -1 : 1) * (0.32 + swing * 0.4)));
    },
    open(wide) {
      jaw.rotation.x = wide * 0.72;
      jaw.position.y = -3.1 - wide * 0.5;
    },
  };
  lion.hang(0);
  lion.blink(0);
  lion.listen(0);
  lion.open(0.06);
  return lion;
}

/** The scroll out of its mouth. It hangs from its upper edge, and rolls out by itself. */
export class Scroll {
  readonly body = new THREE.Group();
  private readonly paper: THREE.Mesh<THREE.MeshStandardMaterial>;
  private readonly rod: THREE.Mesh;
  private readonly tall: number;
  constructor(wide: number, onLoad: () => void) {
    this.tall = wide * 4;
    const shape = new THREE.PlaneGeometry(wide, this.tall);
    shape.translate(0, -this.tall / 2, 0);
    const map = picture('scroll.webp', onLoad);
    this.paper = new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ map, roughness: 0.7, side: THREE.DoubleSide }));
    this.paper.castShadow = this.paper.receiveShadow = true;
    this.rod = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, wide + 1.1, 14), new THREE.MeshStandardMaterial({ color: 0xf4c542, roughness: 0.35, metalness: 0.4 }));
    this.rod.rotation.z = Math.PI / 2;
    this.rod.castShadow = true;
    this.body.add(this.paper, this.rod);
    this.roll(0);
  }
  /** 0: rolled up. 1: all of it can be read. */
  roll(out: number) {
    const shown = Math.max(0.001, out);
    this.paper.scale.y = shown;
    const { uv } = this.paper.geometry.attributes;
    // What is rolled up still is the lower part.
    for (const i of [2, 3]) uv.setY(i, 1 - shown);
    uv.needsUpdate = true;
    this.rod.position.y = -this.tall * shown;
    this.rod.scale.set(1.9 - shown * 0.9, 1, 1.9 - shown * 0.9);
  }
}
