/**
 * A browser that is not there, for tests: canvases that paint nothing, a WebGL that draws nothing but counts what it is
 * asked for, pictures that arrive when the test says so, and a clock that only the test turns.
 *
 * `const room = pretendBrowser()` comes first; whatever of the stage a test needs is imported after it (`await import`),
 * for some of it looks for the browser as soon as it is read.
 */
import { registerHooks } from 'node:module';

type Loose = Record<string, unknown>;
const world = globalThis as unknown as Loose;

/** The numbers WebGL gives the few things three.js asks about by number. Every other name gets a number of its own. */
const REAL: Record<string, number> = { NO_ERROR: 0, NONE: 0, ZERO: 0, FALSE: 0, ONE: 1, TRUE: 1, FLOAT: 0x1406, FLOAT_VEC3: 0x8b51, FLOAT_MAT4: 0x8b5c, TEXTURE0: 0x84c0, COLOR_ATTACHMENT0: 0x8ce0 };
const SAMPLERS: Record<string, number> = { sampler2D: 0x8b5e, samplerCube: 0x8b60, sampler2DShadow: 0x8b62, sampler3D: 0x8b5f, sampler2DArray: 0x8dc1 };
const LIMITS: Record<string, unknown> = { VERSION: 'WebGL 2.0 (pretend)', SHADING_LANGUAGE_VERSION: 'WebGL GLSL ES 3.00', MAX_TEXTURE_IMAGE_UNITS: 96, MAX_VERTEX_TEXTURE_IMAGE_UNITS: 96, MAX_COMBINED_TEXTURE_IMAGE_UNITS: 192, MAX_TEXTURE_SIZE: 4096, MAX_CUBE_MAP_TEXTURE_SIZE: 4096, MAX_VERTEX_ATTRIBS: 16, MAX_VERTEX_UNIFORM_VECTORS: 1024, MAX_VARYING_VECTORS: 30, MAX_FRAGMENT_UNIFORM_VECTORS: 1024, MAX_SAMPLES: 4, MAX_TEXTURE_MAX_ANISOTROPY_EXT: 16 };

/** What a pretended WebGL has been asked to do so far. */
export interface Counts {
  /** Things drawn: one for every call that puts triangles on the screen or into a shadow. */
  draws: number;
  /** Pictures handed over to the graphics card. */
  uploads: number;
  /** Ways of drawing that had to be worked out: what holds up a phone for a moment. */
  programs: number;
  /** Of those, the ones that had been worked out before, word for word: a moment lost for nothing. */
  twice: number;
  /** What the graphics card holds at this moment: pictures, and lists of points. */
  textures: number;
  buffers: number;
}
let ids = 0x200000;
function pretendGL(canvas: object): { gl: object; counts: Counts; lose(): void; restore(): void } {
  const counts: Counts = { draws: 0, uploads: 0, programs: 0, twice: 0, textures: 0, buffers: 0 };
  const worked = new Set<string>();
  const numbers = new Map<string, number>(Object.entries(REAL));
  const names = new Map<number, string>();
  const idOf = (name: string): number => {
    if (!numbers.has(name)) numbers.set(name, ids++);
    const id = numbers.get(name)!;
    if (!names.has(id)) names.set(id, name);
    return id;
  };
  let lost = false;
  const sources = new WeakMap<object, string>();
  const shaders = new WeakMap<object, object[]>();
  /** The pictures a way of drawing takes: read from what it is written in, whether that part is switched on or not. */
  const samplersOf = (program: object): { name: string; type: number; size: number }[] => {
    const found = new Map<string, { name: string; type: number; size: number }>();
    for (const shader of shaders.get(program) ?? [])
      for (const [, type, name, many] of (sources.get(shader) ?? '').matchAll(/uniform\s+(?:lowp|mediump|highp)?\s*(\w+)\s+(\w+)\s*(?:\[\s*(\d+)\s*\])?\s*;/g)) {
        if (!(type! in SAMPLERS)) continue;
        found.set(name!, { name: many ? `${name}[0]` : name!, type: SAMPLERS[type!]!, size: many ? Number(many) : 1 });
      }
    return [...found.values()];
  };
  const fixed: Loose = {
    canvas,
    drawingBufferWidth: 300,
    drawingBufferHeight: 150,
    getContextAttributes: () => ({ alpha: true, antialias: true, depth: true, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'default', failIfMajorPerformanceCaveat: false }),
    getParameter: (p: number) => {
      const name = names.get(p) ?? '';
      return name === 'SCISSOR_BOX' || name === 'VIEWPORT' ? new Int32Array([0, 0, 300, 150]) : (LIMITS[name] ?? 0);
    },
    getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext: () => lose(), restoreContext: () => restore() } : name === 'EXT_color_buffer_float' || name === 'OES_texture_float_linear' || name === 'EXT_texture_filter_anisotropic' ? { MAX_TEXTURE_MAX_ANISOTROPY_EXT: idOf('MAX_TEXTURE_MAX_ANISOTROPY_EXT'), TEXTURE_MAX_ANISOTROPY_EXT: idOf('TEXTURE_MAX_ANISOTROPY_EXT') } : null),
    getSupportedExtensions: () => [],
    getShaderPrecisionFormat: () => ({ rangeMin: 127, rangeMax: 127, precision: 23 }),
    createShader: () => ({}),
    shaderSource: (shader: object, source: string) => void sources.set(shader, source),
    createProgram: () => ({}),
    attachShader: (program: object, shader: object) => void shaders.set(program, [...(shaders.get(program) ?? []), shader]),
    linkProgram: (program: object) => {
      counts.programs++;
      const text = (shaders.get(program) ?? []).map((shader) => sources.get(shader) ?? '').join('\n----\n');
      if (worked.has(text)) counts.twice++;
      worked.add(text);
    },
    getProgramParameter: (program: object, p: number) => {
      const name = names.get(p);
      return name === 'ACTIVE_UNIFORMS' ? samplersOf(program).length : name === 'ACTIVE_ATTRIBUTES' ? 1 : true;
    },
    getActiveUniform: (program: object, i: number) => samplersOf(program)[i],
    getActiveAttrib: () => ({ name: 'position', type: REAL.FLOAT_VEC3, size: 1 }),
    getUniformLocation: () => ({}),
    getAttribLocation: () => 0,
    getShaderParameter: () => true,
    getProgramInfoLog: () => '',
    getShaderInfoLog: () => '',
    getError: () => 0,
    isContextLost: () => lost,
    checkFramebufferStatus: () => idOf('FRAMEBUFFER_COMPLETE'),
  };
  for (const draw of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) fixed[draw] = () => void counts.draws++;
  for (const kind of ['textures', 'buffers'] as const) {
    const held = new Set<object>();
    const name = kind === 'textures' ? 'Texture' : 'Buffer';
    fixed[`create${name}`] = () => {
      const one = {};
      held.add(one);
      counts[kind] = held.size;
      return one;
    };
    fixed[`delete${name}`] = (one: object) => {
      held.delete(one);
      counts[kind] = held.size;
    };
  }
  for (const upload of ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D', 'compressedTexImage2D']) fixed[upload] = () => void counts.uploads++;
  const gl = new Proxy(fixed, {
    get(target, prop) {
      if (prop in target) return target[prop as string];
      if (typeof prop !== 'string') return undefined;
      if (/^[A-Z][A-Z0-9_]*$/.test(prop)) return idOf(prop);
      if (prop.startsWith('create')) return () => ({});
      return () => undefined;
    },
    set(target, prop, value) {
      target[prop as string] = value;
      return true;
    },
  });
  const tell = (what: string) => (canvas as EventTarget).dispatchEvent(new Event(what, { cancelable: true }));
  function lose() {
    if (lost) return;
    lost = true;
    tell('webglcontextlost');
  }
  function restore() {
    if (!lost) return;
    lost = false;
    tell('webglcontextrestored');
  }
  return { gl, counts, lose, restore };
}

/** A pen that draws nothing, and gives back empty pictures when asked what it has drawn. */
function pretendPen(canvas: { width: number; height: number }): object {
  const fixed: Loose = {
    canvas,
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    measureText: () => ({ width: 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 10 }),
  };
  return new Proxy(fixed, {
    get(target, prop) {
      if (prop in target) return target[prop as string];
      if (typeof prop !== 'string') return undefined;
      // Gradients and patterns: something that takes colour stops and says nothing.
      if (prop.startsWith('create')) return () => ({ addColorStop() {}, setTransform() {} });
      return () => undefined;
    },
    set(target, prop, value) {
      target[prop as string] = value;
      return true;
    },
  });
}

class PretendCanvas extends EventTarget {
  /** How often its size has been set. */
  sized = 0;
  private wide = 300;
  get width(): number {
    return this.wide;
  }
  set width(to: number) {
    this.wide = to;
    this.sized++;
  }
  height = 150;
  clientWidth = 0;
  clientHeight = 0;
  style: Loose = {};
  parentElement: { setAttribute(): void; removeAttribute(): void } | null = { setAttribute() {}, removeAttribute() {} };
  private pen: object | null = null;
  private drawing: ReturnType<typeof pretendGL> | null = null;
  getContext(kind: string): object | null {
    if (kind === '2d') return (this.pen ??= pretendPen(this));
    return this.webgl.gl;
  }
  get webgl(): ReturnType<typeof pretendGL> {
    return (this.drawing ??= pretendGL(this));
  }
  setAttribute() {}
  remove() {}
}

export interface Room {
  /** A canvas of this size on the page, in the pixels of the page. */
  canvas(w?: number, h?: number): HTMLCanvasElement;
  /** What the WebGL of a canvas has been asked for so far. */
  counts(canvas: HTMLCanvasElement): Counts;
  /** How often the size of its picture has been set. */
  sized(canvas: HTMLCanvasElement): number;
  /** The graphics card takes the picture away, as phones do with pages they have not seen for a while, or gives it back. */
  lose(canvas: HTMLCanvasElement): void;
  restore(canvas: HTMLCanvasElement): void;
  /** The WebGL context of a canvas: something to watch for being let go of. */
  context(canvas: HTMLCanvasElement): object;
  /** The time, in ms. */
  now(): number;
  /** Lets time pass, one frame every `step` ms. Whatever waits for a frame gets it. */
  run(ms: number, step?: number): Promise<void>;
  /** Frames asked for and not yet given. */
  waiting(): number;
  /** Pictures that have been asked for arrive. */
  arrive(): void;
  /** How many parts sounds have been put together from since this was last asked: oscillators, hiss, filters, volume knobs. */
  soundParts(): number;
  /** Whoever uses this phone has asked for less movement. */
  calm: boolean;
  /** How many of its own pixels the screen has for one of the page. */
  ratio: number;
}

let room: Room | null = null;
export function pretendBrowser(): Room {
  if (room) return room;
  let now = 1000;
  let frames: Map<number, (now: number) => void> = new Map();
  let asked = 0;
  const pictures: { onload: (() => void) | null; width: number; height: number }[] = [];
  let parts = 0;
  /** Something a sound is made of: it can be joined to the next, and everything about it can be set. */
  const part = (): object => {
    parts++;
    const knob = { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} };
    return { gain: { ...knob }, frequency: { ...knob }, Q: { ...knob }, playbackRate: { ...knob }, threshold: { ...knob }, ratio: { ...knob }, connect: (to: object) => to, start() {}, stop() {} };
  };
  const made: Room = {
    canvas(w = 390, h = 760) {
      const canvas = new PretendCanvas();
      canvas.clientWidth = w;
      canvas.clientHeight = h;
      return canvas as unknown as HTMLCanvasElement;
    },
    counts: (canvas) => (canvas as unknown as PretendCanvas).webgl.counts,
    sized: (canvas) => (canvas as unknown as PretendCanvas).sized,
    lose: (canvas) => (canvas as unknown as PretendCanvas).webgl.lose(),
    restore: (canvas) => (canvas as unknown as PretendCanvas).webgl.restore(),
    context: (canvas) => (canvas as unknown as PretendCanvas).webgl.gl,
    now: () => now,
    async run(ms, step = 1000 / 60) {
      for (let passed = 0; passed < ms - 1e-6; passed += step) {
        now += step;
        const due = frames;
        frames = new Map();
        for (const frame of due.values()) frame(now);
        // What waited for this frame goes on before the next one.
        await new Promise((done) => setImmediate(done));
      }
    },
    waiting: () => frames.size,
    arrive() {
      for (const picture of pictures.splice(0)) picture.onload?.();
    },
    soundParts() {
      const so = parts;
      parts = 0;
      return so;
    },
    calm: false,
    ratio: 2,
  };
  world.self ??= globalThis;
  world.window ??= globalThis;
  world.document = { createElement: () => new PretendCanvas() };
  world.matchMedia = (query: string) => ({
    get matches() {
      return query.includes('prefers-reduced-motion') && made.calm;
    },
    addEventListener() {},
    removeEventListener() {},
  });
  Object.defineProperty(world, 'devicePixelRatio', { get: () => made.ratio, configurable: true });
  world.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  world.requestAnimationFrame = (frame: (now: number) => void) => {
    frames.set(++asked, frame);
    return asked;
  };
  world.cancelAnimationFrame = (id: number) => void frames.delete(id);
  Object.defineProperty(performance, 'now', { value: () => now, configurable: true });
  world.Path2D = class {};
  // A loudspeaker that plays nothing, and counts what it is asked to put together.
  world.AudioContext = class {
    sampleRate = 48000;
    state = 'running';
    destination = {};
    get currentTime() {
      return now / 1000;
    }
    async resume() {}
    createBuffer(_channels: number, length: number, sampleRate: number) {
      const samples = new Float32Array(length);
      return { length, sampleRate, getChannelData: () => samples };
    }
    createGain = part;
    createOscillator = part;
    createBufferSource = part;
    createBiquadFilter = part;
    createDynamicsCompressor = part;
    createWaveShaper = part;
    createConvolver = part;
  };
  world.Image = class {
    onload: (() => void) | null = null;
    decoding = '';
    width = 64;
    height = 64;
    set src(_: string) {
      pictures.push(this);
    }
  };
  // Pictures lie where the page lies, and only the page knows where that is.
  registerHooks({
    load(url, context, next) {
      if (!url.endsWith('/src/web/art.ts')) return next(url, context);
      return { format: 'module', source: 'export const art = (name) => `art/${name}`;', shortCircuit: true };
    },
  });
  return (room = made);
}

/** Has everything that nothing holds any more cleared away, as far as that can be asked for. */
export async function tidyUp(): Promise<void> {
  const { setFlagsFromString } = await import('node:v8');
  const { runInNewContext } = await import('node:vm');
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  for (let i = 0; i < 6; i++) {
    await new Promise((done) => setTimeout(done, 5));
    collect();
  }
}
