/**
 * Many small sounds at once, as numbers.
 *
 * Tiles washed over a table are ninety knocks in a second, and each knock put together from parts is eleven of them:
 * close to a thousand parts in one go at the start of every hand, and the picture stands still for it. So a stretch of
 * such knocking is worked out once, here, sample by sample, and whoever needs some of it plays a piece: two parts.
 * What is worked out is what the parts would have played: the same notes, dying away in the same way, and the same hiss.
 *
 * And the same slip. A browser works sound out in blocks of 128 samples. A note that begins inside a block, with its
 * pitch set for the moment it begins, gets that pitch late in Chrome: for as many samples as it begins after the start
 * of the block or before its end, whichever is less, it sounds at 440 Hz, the pitch a note has before anybody says
 * another. That is a thousandth of a second or so, and in a knock that is over in a hundredth it is part of how the
 * knock sounds, and of how loud it measures. So it is in here too: `late`. (Measured, sample for sample, in Chrome 147;
 * what Safari does nobody has looked at.)
 */
/** A browser's block of sound, in samples, and the pitch of a note that has not been told its own yet. */
const BLOCK = 128;
const UNTOLD_HZ = 440;

interface Note {
  freq: number;
  gain: number;
  dur: number;
  attack: number;
}
/**
 * How large a sound is from one sample to the next: up in a line within its attack, then down by the same part every
 * time until next to nothing is left at its end, as `SoundEngine` shapes its sounds. Call it once for every sample.
 */
function shape(rate: number, gain: number, dur: number, attack: number): () => number {
  const up = attack * rate;
  const fall = (0.0001 / gain) ** (1 / ((dur - attack) * rate));
  let [i, size] = [0, 0.0001];
  return () => {
    if (i <= up) size = 0.0001 + ((gain - 0.0001) * i) / up;
    else size = i - 1 <= up ? gain * fall ** (i - up) : size * fall;
    i++;
    return size;
  };
}

/**
 * A clear note that dies away, added to what is there. As `SoundEngine.tone` plays it.
 * `late`: for so many samples it has not found its pitch yet.
 */
export function ring(into: Float32Array, rate: number, at: number, { freq, gain, dur, attack }: Note, late = 0) {
  const from = Math.round(at * rate);
  const n = Math.min(Math.ceil(dur * rate), into.length - from);
  const size = shape(rate, gain, dur, attack);
  const untold = (2 * Math.PI * UNTOLD_HZ) / rate;
  const held = Math.min(late, n);
  for (let i = 0; i < held; i++) into[from + i]! += Math.sin(untold * i) * size();
  // From there on a wave from its two samples before: no sine has to be looked up for every one.
  const turn = (2 * Math.PI * freq) / rate;
  const twice = 2 * Math.cos(turn);
  let before = Math.sin(untold * held - turn);
  let now = Math.sin(untold * held);
  for (let i = held; i < n; i++) {
    into[from + i]! += now * size();
    const next = twice * now - before;
    before = now;
    now = next;
  }
}

interface Burst {
  dur: number;
  filter: 'highpass' | 'lowpass' | 'bandpass';
  freq: number;
  q?: number;
  gain: number;
  attack?: number;
}
/** A burst of hiss with its low part, its high part or all but its middle taken out. As `SoundEngine.noiseBurst` plays it. */
export function hiss(into: Float32Array, rate: number, at: number, { dur, filter, freq, q = 0.9, gain, attack = 0.002 }: Burst, random: () => number = Math.random) {
  const from = Math.round(at * rate);
  const n = Math.min(Math.ceil(dur * rate), into.length - from);
  // The filter every browser has, as its makers have written it down.
  const turn = (2 * Math.PI * freq) / rate;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const alpha = filter === 'bandpass' ? sin / (2 * q) : sin / (2 * 10 ** (q / 20));
  const [b0, b1, b2] = filter === 'bandpass' ? [alpha, 0, -alpha] : filter === 'highpass' ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2] : [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
  const [a0, a1, a2] = [1 + alpha, -2 * cos, 1 - alpha];
  const size = shape(rate, gain, dur, attack);
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const x = random() * 2 - 1;
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    into[from + i]! += y * size();
  }
}

/** Hard melamine: a few high notes that die at once. Each with how loud it is, and for how long. */
export const KNOCK = { notes: [[2150, 1.3, 0.034], [3480, 1.1, 0.026], [5300, 0.7, 0.016], [7600, 0.36, 0.01]], attack: 0.0006, hiss: { dur: 0.012, filter: 'highpass', freq: 3600, gain: 1.5, attack: 0.0005 } } as const;
/** One tile against another, this loud and a little higher or lower than the next. */
export function knock(into: Float32Array, rate: number, at: number, loud: number, pitch: number, random: () => number = Math.random) {
  // Anywhere in a block.
  const begins = Math.floor(random() * BLOCK);
  const late = Math.min(begins, BLOCK - begins);
  for (const [freq, gain, dur] of KNOCK.notes) ring(into, rate, at, { freq: freq * pitch, gain: gain * loud, dur, attack: KNOCK.attack }, late);
  hiss(into, rate, at, { ...KNOCK.hiss, gain: KNOCK.hiss.gain * loud }, random);
}

/** How many tiles knock against each other in a second while they are washed, and how loud each is at least and at most. */
export const WASH = { perSecond: 90, soft: 0.04, hard: 0.16 };
/** So many seconds of tiles being washed. */
export function tilesBed(rate: number, seconds: number, random: () => number = Math.random): Float32Array {
  const bed = new Float32Array(Math.round(rate * seconds));
  // Each has begun early enough to be over before the stretch is.
  const room = seconds - 0.04;
  for (let i = 0; i < WASH.perSecond * room; i++) knock(bed, rate, random() * room, WASH.soft + random() * (WASH.hard - WASH.soft), 1 + (random() * 2 - 1) * 0.07, random);
  return bed;
}
