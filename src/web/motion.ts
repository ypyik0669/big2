/**
 * The device as a hand of cards: lean it to look through the hand, push it
 * forward to throw the chosen cards down.
 *
 * The first half is plain arithmetic. The second half listens to the sensors.
 */

export interface Vector {
  x: number;
  y: number;
  z: number;
}

const RAD = Math.PI / 180;
const NONE: Vector = { x: 0, y: 0, z: 0 };
const dot = (a: Vector, b: Vector) => a.x * b.x + a.y * b.y + a.z * b.z;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Sensors speak of the device; the player sees the screen, which may be on its side. x is right on the screen, y up, z out of it. */
export function onScreen(v: Vector, screenAngle: number): Vector {
  if (screenAngle === 90) return { x: -v.y, y: v.x, z: v.z };
  if (screenAngle === 270) return { x: v.y, y: -v.x, z: v.z };
  if (screenAngle === 180) return { x: -v.x, y: -v.y, z: v.z };
  return v;
}

/**
 * Which way is up, seen from the screen. The browser's angles jump about when a device is held nearly
 * upright, though the device hardly moved; the direction they describe never does. Null without a reading.
 */
export function upFrom(beta: number | null, gamma: number | null, screenAngle: number): Vector | null {
  if (beta === null || gamma === null) return null;
  const [b, g] = [beta * RAD, gamma * RAD];
  return onScreen({ x: -Math.cos(b) * Math.sin(g), y: Math.sin(b), z: Math.cos(b) * Math.cos(g) }, screenAngle);
}

/** Level and straight ahead of the player, along the way the screen faces from behind. Null with the device standing on its side edge. */
function ahead(up: Vector): Vector | null {
  const size = Math.hypot(up.y, up.z);
  return size < 0.2 ? null : { x: 0, y: up.z / size, z: -up.y / size };
}

/** A hand sways and trembles by this much, in degrees, while its owner thinks they are holding still. */
const TREMBLE = 1.5;

/**
 * Says how many degrees the device has leaned to the right since it was last asked. Both ways of leaning
 * a hand of cards count: rolling it about its long side, and turning it like a wheel. Turning the whole
 * body, or riding in something that turns, does not: that leaves "up" where it was.
 */
export function createLeanMeter(): (up: Vector) => number {
  let last: Vector | null = null;
  let leaned = 0;
  let told = 0;
  return (up) => {
    const level = ahead(up);
    if (last && level) {
      // The turn from the last reading to this one is up x last. What tips it over to one side is the part about the level line ahead.
      const roll = up.z * last.x - up.x * last.z;
      const wheel = up.x * last.y - up.y * last.x;
      const tipped = (roll * level.y + wheel * level.z) / RAD;
      // Only a share of either movement tips it, depending on how upright it is held: give back the rest. Held above the
      // face, with the screen looking down, the same roll tips it the other way.
      leaned += (tipped * clamp((level.y - level.z) * 3, -1, 1)) / Math.max(Math.abs(level.y), Math.abs(level.z));
    }
    last = up;
    const behind = leaned - told;
    const change = Math.sign(behind) * Math.max(0, Math.abs(behind) - TREMBLE);
    told += change;
    return change;
  };
}

/** Degrees of lean that push the scene as far as it goes. */
const SCENE_RANGE = 24;
/** How long the scene takes to settle when the device is held at a new angle. */
const SCENE_SETTLE_MS = 4000;

/** How far the table is shifted behind the hand, from -1 to 1: it follows a lean, then comes to rest. */
export function createSway(): (changeDeg: number, timeMs: number) => number {
  let sway = 0;
  let last: number | null = null;
  return (changeDeg, timeMs) => {
    const passed = last === null ? 0 : timeMs - last;
    last = timeMs;
    sway = clamp(sway * Math.exp(-passed / SCENE_SETTLE_MS) + changeDeg / SCENE_RANGE, -1, 1);
    return sway;
  };
}

const GRAVITY = 9.81;

/**
 * What the player's hand is doing to the device, in m/s², gravity taken out. iPhones report every
 * acceleration the other way round from other devices; gravity, whose direction is known, gives them away.
 */
export function createPushReader(): (clean: Vector | null, withGravity: Vector | null, up: Vector) => Vector | null {
  let agreement: number | null = null;
  return (clean, withGravity, up) => {
    if (withGravity) {
      const steady = clean ? { x: withGravity.x - clean.x, y: withGravity.y - clean.y, z: withGravity.z - clean.z } : withGravity;
      // Followed slowly, so that one hard push cannot turn the answer round.
      agreement = agreement === null ? dot(steady, up) : agreement * 0.95 + dot(steady, up) * 0.05;
    }
    const sign = agreement !== null && agreement < 0 ? -1 : 1;
    if (clean) return { x: clean.x * sign, y: clean.y * sign, z: clean.z * sign };
    if (!withGravity) return null;
    return {
      x: withGravity.x * sign - up.x * GRAVITY,
      y: withGravity.y * sign - up.y * GRAVITY,
      z: withGravity.z * sign - up.z * GRAVITY,
    };
  };
}

/** How fast the device has to be going away from the player, in m/s. */
const THROW_SPEED = 0.5;
/** How hard it has to have been pushed to get there, in m/s². Walking, and moving it about, stay under this. */
const THROW_FORCE = 6.5;
/** It has to be going away more than it goes sideways, up or down. */
const FORWARD_SHARE = 1.1;
/** After a throw, the follow-through and the way back are ignored for this long. */
const THROW_QUIET_MS = 900;
/** Speed is added up from pushes and forgotten this quickly, so small errors never build up. */
const SPEED_MEMORY_MS = 1000;
/** With almost nothing pushing it, the device is taken to be coming to rest. */
const RESTING_FORCE = 0.6;
const RESTING_MEMORY_MS = 150;
/** Past upright, with the screen looking down, the player is lying under it and "away" is through its back. */
const FACING_DOWN = -0.35;

const THROUGH_THE_BACK: Vector = { x: 0, y: 0, z: -1 };
const awayFromPlayer = (up: Vector): Vector => (up.z < FACING_DOWN ? null : ahead(up)) ?? THROUGH_THE_BACK;

/**
 * Says when a movement is a throw: the device sent briskly away from the player, the way a hand tosses
 * cards onto a table. It goes by speed, not by the size of one jolt: a knock when the device is set
 * down is hard but goes nowhere, and a soft throw is not hard at all but does.
 */
export function createThrowDetector(): (push: Vector, up: Vector, timeMs: number) => boolean {
  let speed = NONE;
  let hardest = 0;
  let last: number | null = null;
  let quietUntil = -Infinity;
  return (push, up, timeMs) => {
    const passed = last === null ? 0 : Math.min(100, timeMs - last);
    last = timeMs;
    if (timeMs < quietUntil) {
      speed = NONE;
      hardest = 0;
      return false;
    }
    const keep = Math.exp(-passed / (Math.hypot(push.x, push.y, push.z) < RESTING_FORCE ? RESTING_MEMORY_MS : SPEED_MEMORY_MS));
    const step = passed / 1000;
    speed = { x: speed.x * keep + push.x * step, y: speed.y * keep + push.y * step, z: speed.z * keep + push.z * step };
    const away = awayFromPlayer(up);
    hardest = Math.max(hardest * keep, dot(push, away));
    const leaving = dot(speed, away);
    if (leaving < THROW_SPEED || hardest < THROW_FORCE) return false;
    const elsewhere = Math.sqrt(Math.max(0, dot(speed, speed) - leaving * leaving));
    if (leaving < FORWARD_SHARE * elsewhere) return false;
    quietUntil = timeMs + THROW_QUIET_MS;
    return true;
  };
}

// --- The sensors ---

/**
 * off: not switched on. unavailable: this page or device has no motion sensors.
 * denied: the player or the browser said no. waiting: switched on, nothing heard yet.
 * silent: switched on, but the device sent nothing. live: readings are arriving.
 */
export type MotionStatus = 'off' | 'unavailable' | 'denied' | 'waiting' | 'silent' | 'live';

type Asking = { requestPermission?: () => Promise<'granted' | 'denied'> };

/**
 * Puts the question to the player where the device wants one, all in the same tap.
 * 'notAsked': the browser would not show the question, because this was not a tap (the end of a slide, say).
 * That is not an answer, so it must not be taken for a no: ask again at the next tap.
 */
export async function askSensors(sources: readonly (Asking | undefined)[]): Promise<'granted' | 'denied' | 'notAsked'> {
  const asked = sources.map((source) => (typeof source?.requestPermission === 'function' ? source.requestPermission() : 'granted'));
  const answers = await Promise.allSettled(asked);
  if (answers.some((answer) => answer.status === 'fulfilled' && answer.value === 'denied')) return 'denied';
  return answers.some((answer) => answer.status === 'rejected') ? 'notAsked' : 'granted';
}

/** A device that is going to report at all does so within this long. */
const SILENT_AFTER_MS = 2500;

/** Readings further apart than this do not belong to one movement: the page was asleep, or the phone in a pocket. */
const BREAK_MS = 500;

/** How far the screen is turned from the way the device is normally held: 0, 90 (to the left), 180 or 270. */
function screenAngle(): number {
  // The older name first: it is the one every iPhone answers to.
  const turned = (window as { orientation?: number }).orientation;
  return typeof turned === 'number' ? (turned + 360) % 360 : (screen.orientation?.angle ?? 0);
}

/** A sensor reading with all three numbers in it, or null. */
const reading = (value: DeviceMotionEventAcceleration | null): Vector | null =>
  value && value.x !== null && value.y !== null && value.z !== null ? { x: value.x, y: value.y, z: value.z } : null;

function createMotion() {
  let status: MotionStatus = 'off';
  /** The question is on the player's screen, or on its way there. */
  let asking = false;
  let silentTimer = 0;
  let up: Vector | null = null;
  let turned = 0;
  let lastUpAt = 0;
  let lean = createLeanMeter();
  let sway = createSway();
  let push = createPushReader();
  let thrown = createThrowDetector();
  const statusListeners = new Set<() => void>();
  const leanListeners = new Set<(changeDeg: number, sway: number) => void>();
  const throwListeners = new Set<() => void>();

  const setStatus = (next: MotionStatus) => {
    if (next === status) return;
    status = next;
    for (const listener of statusListeners) listener();
  };
  const heard = () => {
    if (status === 'waiting' || status === 'silent') setStatus('live');
  };

  const onOrientation = (event: DeviceOrientationEvent) => {
    const now = event.timeStamp || performance.now();
    const angle = screenAngle();
    const next = upFrom(event.beta, event.gamma, angle);
    if (!next) return;
    // Turning the screen on its side, or coming back to the game, is not a lean.
    if (angle !== turned || now - lastUpAt > BREAK_MS) lean = createLeanMeter();
    up = next;
    turned = angle;
    lastUpAt = now;
    heard();
    const change = lean(next);
    const shift = sway(change, now);
    for (const listener of leanListeners) listener(change, shift);
  };

  const onMotion = (event: DeviceMotionEvent) => {
    const clean = reading(event.acceleration);
    const withGravity = reading(event.accelerationIncludingGravity);
    if (!clean && !withGravity) return;
    heard();
    // Without a direction for "up" there is no telling a throw from putting the device down.
    if (!up) return;
    const turn = (v: Vector | null) => v && onScreen(v, turned);
    const pushed = push(turn(clean), turn(withGravity), up);
    if (pushed && thrown(pushed, up, event.timeStamp || performance.now())) for (const listener of throwListeners) listener();
  };

  const available = () =>
    typeof window !== 'undefined' && window.isSecureContext && 'DeviceOrientationEvent' in window;

  const listen = () => {
    window.removeEventListener('deviceorientation', onOrientation);
    window.removeEventListener('devicemotion', onMotion);
    window.addEventListener('deviceorientation', onOrientation);
    window.addEventListener('devicemotion', onMotion);
    up = null;
    lean = createLeanMeter();
    sway = createSway();
    push = createPushReader();
    thrown = createThrowDetector();
    window.clearTimeout(silentTimer);
    silentTimer = window.setTimeout(() => {
      if (status === 'waiting') setStatus('silent');
    }, SILENT_AFTER_MS);
  };

  return {
    status: () => status,
    available,
    subscribe(listener: () => void): () => void {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    /** Told how many degrees the device has leaned to the right since last time, and how far the scene is shifted (-1 to 1). */
    onLean(listener: (changeDeg: number, sway: number) => void): () => void {
      leanListeners.add(listener);
      return () => leanListeners.delete(listener);
    },
    onThrow(listener: () => void): () => void {
      throwListeners.add(listener);
      return () => throwListeners.delete(listener);
    },

    /**
     * Switches the sensors on. iPhones and iPads ask the player first, and only when this
     * runs inside a tap. Anywhere else nothing happens, and the next tap can try again.
     */
    async enable(): Promise<MotionStatus> {
      if (!available()) {
        setStatus('unavailable');
        return status;
      }
      // Switched on already. A device that has sent nothing so far is still being listened to.
      if (asking || status === 'live' || status === 'waiting' || status === 'silent') return status;
      asking = true;
      const answer = await askSensors([window.DeviceOrientationEvent, window.DeviceMotionEvent] as (Asking | undefined)[]);
      asking = false;
      if (answer === 'notAsked') return status;
      if (answer === 'denied') {
        setStatus('denied');
        return status;
      }
      setStatus('waiting');
      listen();
      return status;
    },

    disable(): void {
      window.clearTimeout(silentTimer);
      window.removeEventListener('deviceorientation', onOrientation);
      window.removeEventListener('devicemotion', onMotion);
      setStatus('off');
    },
  };
}

export const motion = createMotion();

/** Whether this device puts a question to its owner before it hands out motion readings. iPhones and iPads do. */
export const asksFirst = (page: { DeviceOrientationEvent?: unknown } = window): boolean =>
  typeof (page.DeviceOrientationEvent as Asking | undefined)?.requestPermission === 'function';

/**
 * True where switching motion on can never put a question on the screen. Where it can, the phone keeps a yes only
 * until its browser is closed, however often it has been given: so there motion is switched on at the table, by a
 * tap on it, where it is clear what the question is for, and never by the first tap wherever that happens to be.
 */
export const motionNeverAsks = (): boolean => motion.available() && !asksFirst();

/** True where switching motion on may put a question on the player's screen. */
export const motionWillAsk = (): boolean => motion.available() && motion.status() === 'off' && asksFirst();
