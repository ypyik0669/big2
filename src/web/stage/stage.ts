/** A small 3D table: light, camera, springs and the loop that draws it. Lengths are centimetres; the table top is y = 0. */
import * as THREE from 'three';
import { calm } from '../calm.ts';
import { ladder, SHARPNESS } from './ladder.ts';
import { letGo } from './shared.ts';

/**
 * Where the player has asked for less movement (`calm`), the table is calmer, not faster: things are where they go at
 * once instead of flying there, nothing jumps or shakes, the camera stays where it is and time never slows down. But
 * every pause and every movement takes as long as ever, so the game keeps its pace and nobody at the table is ahead.
 *
 * With less movement asked for, a thing has arrived after this long at most.
 */
const CALM_MS = 200;
/** How far a movement of `ms` has come after `at` ms, from 0 to 1. Cut short, it is over early and its time goes on. */
export const moved = (at: number, ms: number, cut: boolean): number => (ms <= 0 ? 1 : Math.min(1, at / (cut ? Math.min(ms, CALM_MS) : ms)));

export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
type Curve = (t: number) => number;
export const ease = {
  out: (t) => 1 - (1 - t) ** 3,
  in: (t) => t ** 3,
  inOut: (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
  back: (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2,
  linear: (t) => t,
} satisfies Record<string, Curve>;

interface Tween {
  at: number;
  ms: number;
  /** Over early, for those who have asked for less movement. */
  cut: boolean;
  /** It is where it goes, and only its time runs on. */
  there: boolean;
  step(t: number, at: number): void;
  curve: Curve;
  done(): void;
}
/** What part of the table has to be in sight, whatever the shape of the screen. */
export interface Shot {
  eye: [number, number, number];
  look: [number, number, number];
  /** This much of the table's width, seen `at` this distance. */
  width: number;
  at: number;
  /** Never narrower than this from top to bottom, in degrees: for screens that are wide. */
  minFov: number;
  /**
   * The table top: how wide, how deep, and where its middle lies from front to back. With it the lamp throws shadows
   * wherever the table can be seen. Without it the lamp reaches what an upright phone shows, and that is sharpest.
   */
  table?: [w: number, d: number, z: number];
}

/** A warm lamp over the table and a green room around it, for soft reflections on tiles and cards. */
function roomLight(renderer: THREE.WebGLRenderer): THREE.Texture {
  const room = new THREE.Scene();
  room.background = new THREE.Color(0x123f3c);
  const glow = (w: number, h: number, x: number, y: number, z: number, colour: number, power: number) => {
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(power), side: THREE.DoubleSide }));
    pane.position.set(x, y, z);
    pane.lookAt(0, 0, 0);
    room.add(pane);
  };
  glow(9, 9, -3, 9, 3, 0xffe6bd, 9);
  glow(5, 9, -11, 3, 0, 0xffd9a0, 1.6);
  glow(5, 9, 11, 3, -2, 0x8fd8cf, 1.2);
  glow(16, 4, 0, 3, -12, 0xffc9a8, 0.9);
  const maker = new THREE.PMREMGenerator(renderer);
  const map = maker.fromScene(room, 0.03).texture;
  maker.dispose();
  for (const pane of room.children as THREE.Mesh[]) {
    pane.geometry.dispose();
    pane.material.dispose();
  }
  return map;
}

/** After something has moved, every frame is drawn for this long. */
const AWAKE_MS = 900;
/** What sways by itself, a lantern or a banner, is drawn this often: enough to see it sway. */
const SWAY_FRAME_MS = 45;
/**
 * A table on which nothing moves is drawn twice a second, and without its shadows, which have not changed: a phone gets
 * warm otherwise. Whatever moves says so (`wake`), so these pictures only make up for what nobody has said.
 */
const STILL_FRAME_MS = 500;
/** Phones take the picture away from pages they have not shown for a while, and mostly give it back at once. After this long in sight without it, it is gone. */
const GONE_AFTER_MS = 4000;
/** Where the lamp hangs, and what its shadows reach when nobody says how large the table is. */
const LAMP = { at: [-18, 44, 30], left: -26, right: 26, top: 34, bottom: -30, near: 5, far: 110 } as const;
/** Things on the table that throw shadows stand no higher than this, in centimetres. */
const TALLEST = 14;
interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
  near: number;
  far: number;
  updateProjectionMatrix(): void;
}

export class Stage {
  readonly canvas: HTMLCanvasElement;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(34, 1, 1, 300);
  readonly eye = V(0, 40, 50);
  readonly look = V(0, 0, 0);
  /** Slow motion is below 1. */
  speed = 1;
  time = 0;
  /** 0 with the eyes open, up to 1 with them closed. */
  dimTo = 0;
  /** Called on every frame with the seconds that have passed at the table. */
  readonly frames = new Set<(dt: number) => void>();
  /** Told after the table has been measured again, or its camera has moved. */
  readonly onView = new Set<() => void>();
  onDim: ((dim: number) => void) | null = null;
  /**
   * The graphics card has taken the picture away and has not given it back. Nothing will be seen on this stage again:
   * whoever put it up has to close it and put up another. Told once.
   */
  onGone: (() => void) | null = null;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly lamp: THREE.DirectionalLight;
  /** The lamp's own left to right, bottom to top, and the way it shines. */
  private readonly lampAxes: [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  private readonly lights: [THREE.Light, number][];
  private readonly tweens = new Set<Tween>();
  private readonly watcher: ResizeObserver;
  private shakes: { size: number; ms: number; at: number }[] = [];
  private shot: Shot | null = null;
  /** Pixels at the top and the foot of the screen that something else covers, now and in a moment. */
  private pad = { top: 0, bottom: 0 };
  private padTo = { top: 0, bottom: 0 };
  private dim = 0;
  private running = false;
  private turns = 0;
  private awakeUntil = 0;
  private swayUntil = 0;
  /** The size the picture has been given, in pixels of the page. */
  private sized = { w: 0, h: 0 };
  /** The camera has been pointed or the screen measured since the last picture. */
  private turned = true;
  private readonly seenEye = V(NaN, 0, 0);
  private readonly seenLook = V(NaN, 0, 0);
  /** Something has changed that the shadows depend on, though nothing moves. */
  private shadowsDue = true;
  private drawn = 0;
  private lampsCounted = false;
  /** The graphics card has taken everything away, for this long while the page was in sight. */
  private lost = false;
  private lostFor = 0;
  private closed = false;

  /** `clear`: there is no room behind it. One sees through to the page. */
  constructor(canvas: HTMLCanvasElement, { clear = false } = {}) {
    this.canvas = canvas;
    const renderer = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: clear }));
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.shadowMap.enabled = true;
    // Soft at the edge, at sixteen looks into the shadows for every pixel. Its softness is fixed: a lamp's `radius` means
    // nothing to it. The other soft kind (`PCFShadowMap`) takes a radius and seventeen looks, so it is no cheaper.
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Shadows are drawn when something has moved: see `update`.
    renderer.shadowMap.autoUpdate = false;
    this.setSharpness();
    const { scene } = this;
    if (clear) renderer.setClearColor(0x000000, 0);
    else {
      scene.background = new THREE.Color(0x062f2d);
      scene.fog = new THREE.Fog(0x0a3a38, 90, 170);
    }
    scene.environment = roomLight(renderer);
    scene.environmentIntensity = 0.6;

    const lamp = (this.lamp = new THREE.DirectionalLight(0xfff4e2, 2.7));
    lamp.position.set(...LAMP.at);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(2048, 2048);
    const { left, right, top, bottom, near, far } = LAMP;
    Object.assign(lamp.shadow.camera, { left, right, top, bottom, near, far });
    lamp.shadow.bias = -0.0006;
    lamp.shadow.normalBias = 0.03;
    const shines = V(0, 0, 0).sub(lamp.position).normalize();
    const across = shines.clone().cross(V(0, 1, 0)).normalize();
    this.lampAxes = [across, across.clone().cross(shines), shines];
    const front = new THREE.DirectionalLight(0xfffaf0, 0.95);
    front.position.set(6, 16, 60);
    const sky = new THREE.HemisphereLight(0xfff6e6, 0x1c6a64, 0.62);
    scene.add(lamp, lamp.target, front, sky);
    this.lights = [lamp, front, sky].map((light) => [light, light.intensity]);
    this.watcher = new ResizeObserver(() => this.measure());
    this.watcher.observe(canvas);
    ladder.listen();
    // After the renderer's own: by then it has put itself in order again.
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onBack);
  }

  private setSharpness() {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, SHARPNESS[ladder.step]!));
  }
  /** This much of the table is in sight from side to side, in centimetres. Null before the camera points anywhere. */
  get width(): number | null {
    return this.shot?.width ?? null;
  }
  /** Points the camera. */
  frame(shot: Shot) {
    this.shot = shot;
    this.eye.set(...shot.eye);
    this.look.set(...shot.look);
    this.measure();
  }
  /** Keeps what matters clear of the bar at the top and the buttons at the foot. The picture still fills the screen. */
  setPad(top: number, bottom: number) {
    this.padTo = { top, bottom };
    // Before anybody has seen the table there is nothing to move.
    if (this.time === 0) this.pad = { top, bottom };
    this.measure();
  }
  private measure() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h || !this.shot) return;
    // Giving the picture a size clears it and takes a moment: only when the size is another.
    if (w !== this.sized.w || h !== this.sized.h) {
      this.sized = { w, h };
      this.renderer.setSize(w, h, false);
    }
    const { width, at, minFov } = this.shot;
    const { top, bottom } = this.pad;
    const free = Math.max(h * 0.4, h - top - bottom);
    const half = Math.max(((width / 2 / at) * free) / w, Math.tan((minFov * Math.PI) / 360));
    this.camera.aspect = w / h;
    this.camera.fov = clamp((Math.atan((half * h) / free) * 360) / Math.PI, 10, 100);
    this.camera.setViewOffset(w, h, 0, (bottom - top) / 2, w, h);
    this.aimLamp();
    this.turned = true;
    this.wake();
  }
  /** The lamp's shadows reach as far as the table can be seen, and no further: the smaller their patch, the sharper they are. */
  private aimLamp() {
    const { shot, lamp, camera } = this;
    const box = lamp.shadow.camera as Box;
    let { left, right, top, bottom, far } = LAMP as { left: number; right: number; top: number; bottom: number; far: number };
    if (shot?.table) {
      this.aim();
      const [w, d, z] = shot.table;
      const [across, up, along] = this.lampAxes;
      const [at, seen] = [V(0, 0, 0), V(0, 0, 0)];
      let [l, r, b, t, f] = [Infinity, -Infinity, Infinity, -Infinity, 0];
      const N = 12;
      for (let ix = 0; ix <= N; ix++)
        for (let iz = 0; iz <= N; iz++) {
          at.set(-w / 2 + (w * ix) / N, 0, z - d / 2 + (d * iz) / N);
          seen.copy(at).project(camera);
          // A little beyond the edge of the screen too: what stands there throws its shadow into the picture.
          if (Math.abs(seen.x) > 1.25 || Math.abs(seen.y) > 1.25 || seen.z > 1) continue;
          at.sub(lamp.position);
          const [u, v] = [at.dot(across), at.dot(up)];
          [l, r, b, t, f] = [Math.min(l, u), Math.max(r, u), Math.min(b, v), Math.max(t, v), Math.max(f, at.dot(along))];
        }
      // What stands on the table is nearer to the lamp, and so higher in what the lamp sees.
      if (l < r) [left, right, bottom, top, far] = [l - 2, r + 2, b - 2, t + 2 + TALLEST * up.y, Math.max(far, f + 6)];
    }
    if (left === box.left && right === box.right && top === box.top && bottom === box.bottom && far === box.far) return;
    Object.assign(box, { left, right, top, bottom, far });
    box.updateProjectionMatrix();
    this.shadowsDue = true;
  }
  /** For checks: whether the lamp throws shadows at this place. */
  lit(point: THREE.Vector3): boolean {
    const box = this.lamp.shadow.camera as Box;
    const [across, up, along] = this.lampAxes;
    const from = point.clone().sub(this.lamp.position);
    const [u, v, far] = [from.dot(across), from.dot(up), from.dot(along)];
    return u >= box.left && u <= box.right && v >= box.bottom && v <= box.top && far >= box.near && far <= box.far;
  }

  /**
   * Gets everything ready that is needed to draw such things. The first time that takes a moment and holds up the
   * picture, so better now than when they come down on the table.
   *
   * They are drawn once, in the middle of what the camera sees and too small to be seen, for nothing less gets a phone
   * to do all of it: to work out how they and their shadows are drawn, and to take their pictures. All of that stays
   * ready for as long as the table is open, whatever becomes of the things themselves: those that are on the table stay
   * where they are, and the others may be thrown away (but not their paints: `material.dispose()` would undo it).
   *
   * Never at once: whoever asks is mostly busy putting up a table, and that moment is long enough as it is. On a stage
   * that is being drawn each lot goes with one of its next pictures, and on one that is not, in a moment of its own.
   * So no moment of getting ready is longer than it has to be. Done once it has happened.
   */
  prepare(things: readonly THREE.Object3D[]): Promise<void> {
    if (things.length === 0 || !this.shot || this.lost || this.closed) return Promise.resolve();
    return new Promise((done) => {
      this.unready.push({ things, done });
      if (this.running) this.wake();
      else this.readyLater();
    });
  }
  /**
   * A large picture is handed over to the graphics card in a frame of its own, and not with a picture of the table:
   * the one that opens the table, above all, has enough to do. If it has not arrived yet, that frame comes when it has.
   */
  hand(picture: THREE.Texture) {
    this.handing.push(picture);
    this.wake();
  }
  private readonly handing: THREE.Texture[] = [];
  /** What waits to be got ready. */
  private readonly unready: { things: readonly THREE.Object3D[]; done: () => void }[] = [];
  private readying = false;
  private readyLater() {
    if (this.readying) return;
    this.readying = true;
    setTimeout(this.ready);
  }
  /** One lot, on a stage that nobody draws. */
  private readonly ready = () => {
    this.readying = false;
    if (this.unready.length === 0) return;
    // Started meanwhile: its pictures do it.
    if (this.running) return this.wake();
    const lot = this.unready.shift()!;
    const put = this.showTiny(lot.things);
    this.aim();
    this.draw(true);
    // The first picture of all has no shadows.
    if (this.shadowsDue) this.draw(true);
    put();
    lot.done();
    if (this.unready.length > 0) this.readyLater();
  };
  /** Puts such things where the next picture draws them without anybody seeing them. Returns what takes them away again. */
  private showTiny(things: readonly THREE.Object3D[]): () => void {
    const tiny = new THREE.Group();
    tiny.position.copy(this.look);
    tiny.scale.setScalar(1e-4);
    const hidden: THREE.Object3D[] = [];
    for (const thing of things) {
      if (!thing.parent) tiny.add(thing);
      thing.traverse((each) => {
        if (each.visible) return;
        each.visible = true;
        hidden.push(each);
      });
    }
    this.scene.add(tiny);
    return () => {
      this.scene.remove(tiny);
      tiny.clear();
      for (const each of hidden) each.visible = false;
      // The next picture is drawn without them, and its shadows too.
      this.shadowsDue = true;
      this.wake();
    };
  }
  /** Something moves: draw every frame for a while. */
  wake() {
    this.awakeUntil = performance.now() + AWAKE_MS;
  }
  /** Something sways by itself, slowly and for as long as it is there. Whoever sways says so on every frame. */
  sway() {
    this.swayUntil = performance.now() + AWAKE_MS;
  }
  /** Moves for `ms`, in the time of the table: slow motion slows it too. */
  tween(ms: number, step: (t: number, at: number) => void, curve: Curve = ease.inOut): Promise<void> {
    return new Promise((done) => {
      this.tweens.add({ at: 0, ms, cut: calm(), there: false, step, curve, done });
    });
  }
  /** A pause. It moves nothing, so it is as long as it says for everybody. */
  wait(ms: number): Promise<void> {
    return this.tween(ms, () => {}, ease.linear);
  }
  /** Stops whatever is under way. Whoever was waiting for it is never told, so what they had in mind does not happen. */
  halt() {
    this.tweens.clear();
    this.shakes = [];
    this.speed = 1;
    this.dimTo = 0;
  }
  shake(size: number, ms = 420) {
    if (!calm()) this.shakes.push({ size, ms, at: 0 });
  }

  start() {
    if (this.running) return;
    this.running = true;
    // A frame that was asked for before the stage was stopped the last time finds that it is not its turn any more.
    const turn = ++this.turns;
    this.wake();
    /** The frame before this one, whether a picture was drawn in it or not. */
    let before = performance.now();
    let worked = false;
    let drawn = 0;
    const frame = (now: number) => {
      if (!this.running || turn !== this.turns) return;
      requestAnimationFrame(frame);
      const gap = now - before;
      before = now;
      if (this.lost && (this.lostFor += Math.min(gap, 100)) >= GONE_AFTER_MS) {
        this.lostFor = -Infinity;
        this.onGone?.();
      }
      const moving = this.tweens.size > 0 || this.shakes.length > 0 || Math.abs(this.dimTo - this.dim) > 0.002 || now < this.awakeUntil;
      if (ladder.frame(gap, worked, moving)) {
        this.setSharpness();
        this.wake();
      }
      // This frame goes to a picture that was handed over and is here. Whatever it holds up is of our own making.
      const ahead = this.lost ? -1 : this.handing.findIndex((picture) => picture.image);
      if (ahead >= 0) {
        this.renderer.initTexture(this.handing.splice(ahead, 1)[0]!);
        worked = true;
        ladder.drew();
        return;
      }
      const every = moving ? 0 : now < this.swayUntil ? SWAY_FRAME_MS : STILL_FRAME_MS;
      worked = now - drawn >= every;
      if (!worked) return;
      // A movement goes on from the frame before. A table at rest has not been looked at for a while: one small step.
      const passed = moving ? gap : now - drawn;
      drawn = now;
      ladder.drew();
      this.update(Math.min(50, passed), moving);
    };
    requestAnimationFrame(frame);
  }
  stop() {
    this.running = false;
    if (this.unready.length > 0) this.readyLater();
  }
  dispose() {
    this.stop();
    this.halt();
    this.closed = true;
    this.onGone = null;
    // Whoever waits for something to be got ready is told: it will not be needed.
    for (const { done } of this.unready.splice(0)) done();
    this.handing.length = 0;
    this.watcher.disconnect();
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onBack);
    // Whatever is kept for the next table forgets this one: see `shared.ts`.
    letGo();
    this.scene.environment?.dispose();
    this.lamp.shadow.map?.dispose();
    this.renderer.dispose();
    // Phones allow only a few of these at a time, and take a while to clear them away by themselves.
    this.renderer.forceContextLoss();
  }

  private readonly onLost = () => {
    this.lost = true;
    this.lostFor = 0;
    // What the graphics card held of the things every table shares is gone with the rest.
    letGo();
  };
  private readonly onBack = () => {
    this.lost = false;
    // Pictures and shapes are handed over again when they are drawn. The light of the room was made on the graphics card, and has to be made again.
    this.scene.environment?.dispose();
    this.scene.environment = roomLight(this.renderer);
    this.lampsCounted = false;
    this.shadowsDue = true;
    this.turned = true;
    this.wake();
  };

  private update(real: number, moving: boolean) {
    const dt = real * this.speed;
    this.time += dt;
    for (const tween of this.tweens) {
      tween.at = Math.min(tween.ms, tween.at + dt);
      if (!tween.there) {
        const far = moved(tween.at, tween.ms, tween.cut);
        tween.step(tween.curve(far), tween.ms ? far * tween.ms : tween.at);
        tween.there = far >= 1;
      }
      if (tween.at < tween.ms) continue;
      this.tweens.delete(tween);
      tween.done();
    }
    for (const each of this.frames) each(dt / 1000);
    if (Math.abs(this.dimTo - this.dim) > 0.002) {
      this.dim += (this.dimTo - this.dim) * (1 - Math.exp(-real / 130));
      for (const [light, full] of this.lights) light.intensity = full * (1 - this.dim);
      this.scene.environmentIntensity = 0.6 * (1 - this.dim * 0.9);
      this.onDim?.(this.dim);
    }
    const { camera, eye, look, pad, padTo } = this;
    if (Math.abs(padTo.top - pad.top) + Math.abs(padTo.bottom - pad.bottom) > 0.5) {
      const near = 1 - Math.exp(-real / 90);
      this.pad = { top: lerp(pad.top, padTo.top, near), bottom: lerp(pad.bottom, padTo.bottom, near) };
      this.measure();
    }
    camera.position.copy(eye);
    if (this.shakes.length > 0) {
      this.shakes = this.shakes.filter((shake) => (shake.at += real) < shake.ms);
      for (const { at, ms, size } of this.shakes) {
        const left = (1 - at / ms) ** 2 * size;
        camera.position.x += Math.sin(at * 0.09) * left * 0.6;
        camera.position.y += Math.sin(at * 0.13 + 1) * left;
      }
    }
    camera.lookAt(look);
    if (this.turned || eye.distanceTo(this.seenEye) > 0.005 || look.distanceTo(this.seenLook) > 0.005) {
      this.turned = false;
      this.seenEye.copy(eye);
      this.seenLook.copy(look);
      camera.updateMatrixWorld(true);
      for (const tell of this.onView) tell();
    }
    // One lot of what waits to be got ready goes along with this picture, but not with the first two: those have enough to do.
    const lot = this.drawn > 1 ? this.unready.shift() : undefined;
    const put = lot && this.showTiny(lot.things);
    // Shadows only change when something moves.
    this.draw(moving || this.shadowsDue || lot !== undefined);
    this.drawn++;
    put?.();
    lot?.done();
  }
  /**
   * One picture, with the shadows drawn anew or as they were.
   *
   * The first picture of all comes without its shadows, and the second brings them. How a shadow is drawn depends, for
   * three.js, on how many lamps there are, and it counts them only after the shadows of a picture have been drawn: so
   * with the first picture every way of drawing a shadow would be worked out for no lamps at all, and once more with
   * the second for the lamps there are. It also shares out the longest moment of a table: how things are drawn is
   * worked out with the first picture, how their shadows are with the second.
   */
  private draw(shadows: boolean) {
    const { renderer, scene, camera } = this;
    const first = !this.lampsCounted && !this.lost;
    if (first) this.lampsCounted = true;
    renderer.shadowMap.needsUpdate = shadows && !first;
    renderer.render(scene, camera);
    this.shadowsDue = shadows && first;
  }

  /** Before the first picture has been drawn the camera is not in its place yet. */
  private aim() {
    this.camera.position.copy(this.eye);
    this.camera.lookAt(this.look);
    this.camera.updateMatrixWorld(true);
  }
  /** Where something on the table is on the screen, in pixels of the canvas. */
  toScreen(point: THREE.Vector3): { x: number; y: number } {
    const at = point.clone().project(this.camera);
    return { x: ((at.x + 1) / 2) * this.canvas.clientWidth, y: ((1 - at.y) / 2) * this.canvas.clientHeight };
  }
  /**
   * The place on the table under a point of the screen, both from 0 to 1 across and down the part that nothing covers.
   * Null where one looks past the table.
   */
  ground(u: number, v: number): THREE.Vector3 | null {
    this.aim();
    const { clientHeight: h } = this.canvas;
    const { top, bottom } = this.pad;
    const y = (top + v * Math.max(1, h - top - bottom)) / Math.max(1, h);
    const from = this.camera.position.clone();
    const way = V(u * 2 - 1, 1 - y * 2, 0.5).unproject(this.camera).sub(from);
    if (way.y > -1e-4 * way.length()) return null;
    return from.addScaledVector(way, -from.y / way.y);
  }
  /** How high something may stand this far from the middle of the table and still be seen. */
  ceiling(z: number): number {
    this.aim();
    const from = this.camera.position;
    const way = V(0, 1 - (2 * this.pad.top) / Math.max(1, this.canvas.clientHeight), 0.5).unproject(this.camera).sub(from);
    return way.z >= 0 ? Infinity : from.y + (way.y * (z - from.z)) / way.z;
  }
  /** For checks: how much is drawn, how sharp, and how many pictures have been drawn so far. */
  get cost(): { calls: number; triangles: number; ratio: number; drawn: number } {
    const { calls, triangles } = this.renderer.info.render;
    return { calls, triangles, ratio: this.renderer.getPixelRatio(), drawn: this.drawn };
  }
}

/** Something that lies on the table and jumps when the table is hit. */
export interface Hop {
  y: number;
  v: number;
  rx: number;
  rz: number;
  vx: number;
  vz: number;
}
export const noHop = (): Hop => ({ y: 0, v: 0, rx: 0, rz: 0, vx: 0, vz: 0 });
export function hop(it: Hop, power: number) {
  if (calm()) return;
  it.v = Math.max(it.v, power * (0.7 + Math.random() * 0.6));
  it.vx += (Math.random() - 0.5) * power * 0.09;
  it.vz += (Math.random() - 0.5) * power * 0.09;
}
/** Lets it fall back. False once it lies still. */
export function settleHop(it: Hop, dt: number): boolean {
  if (it.y === 0 && it.v === 0 && Math.abs(it.rx) + Math.abs(it.rz) < 0.001) return false;
  it.v -= 260 * dt;
  it.y += it.v * dt;
  if (it.y < 0) {
    it.y = 0;
    it.v = it.v < -9 ? -it.v * 0.32 : 0;
    it.vx *= 0.4;
    it.vz *= 0.4;
  }
  const back = it.y === 0 ? 14 : 2;
  it.rx = (it.rx + it.vx * dt) * Math.exp(-back * dt);
  it.rz = (it.rz + it.vz * dt) * Math.exp(-back * dt);
  return true;
}
