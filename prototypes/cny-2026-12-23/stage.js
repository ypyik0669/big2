// A small 3D table: light, camera, springs and the loop that draws it. Units are centimetres; the table top is y = 0.
import * as THREE from 'three';

export const C = {
  teal: 0x0e5a57, tealDeep: 0x083e3c, tealSoft: 0x17706c, ivory: 0xfffbf0, ink: 0x17201f,
  pink: 0xe8527a, yellow: 0xf4c542, red: 0xc9252b, wood: 0x8a4b2a, green: 0x1b7a55, blue: 0x1c4a7a,
};
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const ease = {
  out: (t) => 1 - (1 - t) ** 3,
  in: (t) => t ** 3,
  inOut: (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
  back: (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2,
  linear: (t) => t,
};

/** A warm lamp over the table and a green room around it, for soft reflections on tiles and cards. */
function roomLight(renderer) {
  const room = new THREE.Scene();
  room.background = new THREE.Color(0x123f3c);
  const glow = (w, h, x, y, z, colour, power) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  glow(9, 9, -3, 9, 3, 0xffe6bd, 9);
  glow(5, 9, -11, 3, 0, 0xffd9a0, 1.6);
  glow(5, 9, 11, 3, -2, 0x8fd8cf, 1.2);
  glow(16, 4, 0, 3, -12, 0xffc9a8, 0.9);
  const maker = new THREE.PMREMGenerator(renderer);
  const map = maker.fromScene(room, 0.03).texture;
  maker.dispose();
  return map;
}

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x062f2d);
    this.scene.fog = new THREE.Fog(0x0a3a38, 90, 170);
    this.scene.environment = roomLight(r);
    this.scene.environmentIntensity = 0.6;
    this.camera = new THREE.PerspectiveCamera(34, 1, 1, 300);
    this.eye = new THREE.Vector3(0, 40, 50);
    this.look = new THREE.Vector3(0, 0, 0);
    this.shakes = [];
    this.tweens = new Set();
    this.frames = new Set();
    this.speed = 1;
    this.time = 0;

    const lamp = (this.lamp = new THREE.DirectionalLight(0xfff4e2, 2.7));
    lamp.position.set(-18, 44, 30);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(2048, 2048);
    Object.assign(lamp.shadow.camera, { left: -26, right: 26, top: 34, bottom: -30, near: 5, far: 110 });
    lamp.shadow.bias = -0.0006;
    lamp.shadow.normalBias = 0.03;
    lamp.shadow.radius = 5;
    const front = new THREE.DirectionalLight(0xfffaf0, 0.95);
    front.position.set(6, 16, 60);
    const sky = new THREE.HemisphereLight(0xfff6e6, 0x1c6a64, 0.62);
    this.scene.add(lamp, lamp.target, front, sky);
    this.lights = [[lamp, lamp.intensity], [front, front.intensity], [sky, sky.intensity]];
    this.dim = this.dimTo = 0;
    this.size();
    new ResizeObserver(() => this.size()).observe(canvas);
  }
  size() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // The width of the table that can be seen stays the same whatever the shape of the screen.
    const wide = this.viewWidth ?? 22;
    const far = this.viewAt ?? 60;
    const fit = (2 * Math.atan(wide / 2 / far / this.camera.aspect) * 180) / Math.PI;
    this.camera.fov = clamp(Math.max(fit, this.minFov ?? 0), 14, 75);
    this.camera.updateProjectionMatrix();
  }
  /** Moves for `ms`, in the time of the table: slow motion slows it too. */
  tween(ms, step, curve = ease.inOut) {
    return new Promise((done) => {
      const t = { at: 0, ms: calm ? Math.min(ms, 200) : ms, step, curve, done };
      this.tweens.add(t);
    });
  }
  wait(ms) {
    return this.tween(ms, () => {}, ease.linear);
  }
  shake(size, ms = 420) {
    if (!calm) this.shakes.push({ size, ms, at: 0 });
  }
  start() {
    if (this.running) return;
    this.running = true;
    let last = performance.now();
    const frame = (now) => {
      if (!this.running) return;
      const real = Math.min(50, now - last);
      last = now;
      this.update(real);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  stop() {
    this.running = false;
  }
  update(real) {
    const dt = real * this.speed;
    this.time += dt;
    for (const t of [...this.tweens]) {
      t.at = Math.min(t.ms, t.at + dt);
      t.step(t.curve(t.ms ? t.at / t.ms : 1), t.at);
      if (t.at >= t.ms) {
        this.tweens.delete(t);
        t.done();
      }
    }
    for (const f of [...this.frames]) f(dt / 1000, real / 1000);
    // Closing the eyes, or opening them again.
    if (Math.abs(this.dimTo - this.dim) > 0.002) {
      this.dim += (this.dimTo - this.dim) * (1 - Math.exp(-real / 130));
      for (const [light, full] of this.lights) light.intensity = full * (1 - this.dim);
      this.scene.environmentIntensity = 0.6 * (1 - this.dim * 0.9);
      this.onDim?.(this.dim);
    }
    this.camera.position.copy(this.eye);
    this.shakes = this.shakes.filter((s) => (s.at += real) < s.ms);
    for (const s of this.shakes) {
      const left = (1 - s.at / s.ms) ** 2 * s.size;
      this.camera.position.x += Math.sin(s.at * 0.09) * left * 0.6;
      this.camera.position.y += Math.sin(s.at * 0.13 + 1) * left;
    }
    this.camera.lookAt(this.look);
    this.renderer.render(this.scene, this.camera);
  }
  /** Where something on the table is on the screen, in pixels of the canvas. */
  toScreen(point) {
    const p = point.clone().project(this.camera);
    return { x: ((p.x + 1) / 2) * this.canvas.clientWidth, y: ((1 - p.y) / 2) * this.canvas.clientHeight };
  }
}

/** Something that lies on the table and jumps when the table is hit. */
export function hop(object, power) {
  const h = (object.userData.hop ??= { y: 0, v: 0, rx: 0, rz: 0, vx: 0, vz: 0, rest: object.position.y, qx: object.rotation.x, qz: object.rotation.z });
  h.v = Math.max(h.v, power * (0.7 + Math.random() * 0.6));
  h.vx += (Math.random() - 0.5) * power * 0.09;
  h.vz += (Math.random() - 0.5) * power * 0.09;
  return h;
}
export function settleHops(objects, dt) {
  for (const o of objects) {
    const h = o.userData.hop;
    if (!h) continue;
    h.v -= 260 * dt;
    h.y += h.v * dt;
    if (h.y < 0) {
      h.y = 0;
      h.v = h.v < -9 ? -h.v * 0.32 : 0;
      h.vx *= 0.4;
      h.vz *= 0.4;
    }
    const back = h.y === 0 ? 14 : 2;
    h.rx = (h.rx + h.vx * dt) * Math.exp(-back * dt);
    h.rz = (h.rz + h.vz * dt) * Math.exp(-back * dt);
    o.position.y = h.rest + h.y;
    o.rotation.x = h.qx + h.rx;
    o.rotation.z = h.qz + h.rz;
  }
}
