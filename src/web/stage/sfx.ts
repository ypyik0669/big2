/**
 * The sounds of the 3D tables, and the buzz of phones that have one. Each is made on the spot.
 * How loud each comes out of a phone is measured, not guessed: see the top of `sound.ts`.
 */
import { sound, type SoundEngine } from '../sound.ts';
import { KNOCK, tilesBed, WASH } from './bed.ts';

const vary = (value: number, by = 0.08) => value * (1 + (Math.random() * 2 - 1) * by);
/** iPhones do not let a page do this. */
const buzz = (pattern: number | number[]) => {
  if (!sound.enabled || sound.hush) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Not allowed before the first tap.
  }
};
type Recipe = (e: SoundEngine, at: number) => void;
const make = (recipe: Recipe) => sound.make(recipe);

/** Hard melamine on wood: a few high notes that die at once, and the table under them. */
function clack(e: SoundEngine, at: number, loud: number, table: number) {
  const pitch = vary(1, 0.07);
  for (const [freq, gain, dur] of KNOCK.notes) e.tone(at, { freq: freq * pitch, dur, gain: gain * loud, attack: KNOCK.attack });
  e.noiseBurst(at, { ...KNOCK.hiss, gain: KNOCK.hiss.gain * loud });
  if (!table) return;
  e.tone(at, { freq: 190 * pitch, freqEnd: 95, dur: 0.07, gain: 0.3 * loud * table });
  e.tone(at, { freq: 380 * pitch, freqEnd: 190, dur: 0.06, gain: 0.5 * loud * table, type: 'triangle' });
}
function seed(e: SoundEngine, at: number, loud: number) {
  e.noiseBurst(at, { dur: 0.012, filter: 'bandpass', freq: vary(4600, 0.3), q: 3, gain: 0.5 * loud, attack: 0.0005 });
  e.tone(at, { freq: vary(2600, 0.3), dur: 0.012, gain: 0.16 * loud });
}
function bell(e: SoundEngine, at: number, freq: number, gain: number, dur = 0.6) {
  e.tone(at, { freq, dur, gain, attack: 0.004 });
  e.tone(at, { freq: freq * 2.01, dur: dur * 0.5, gain: gain * 0.3, attack: 0.004 });
}
/**
 * A great many tiles knocking against each other: a second and a half of it, worked out once for as long as the page is
 * open, of which every wash and every thump plays a piece. Put together from parts, one wash was close to a thousand of
 * them in one go, and the picture stood still: see `bed.ts`.
 */
const BED_S = 1.5;
let bed: AudioBuffer | null = null;
function tiles(e: SoundEngine): AudioBuffer | null {
  if (e.rate && bed?.sampleRate !== e.rate) bed = e.record(tilesBed(e.rate, BED_S));
  return bed;
}
/**
 * So long a piece of it, from anywhere in the stretch. The first time on a page the stretch has to be worked out, and
 * not in the moment somebody asks for a sound, which is mostly the moment a table opens: it gets a moment of its own,
 * and that once the knocking begins a few hundredths of a second late.
 */
function knocking(e: SoundEngine, at: number, dur: number, gain: number) {
  if (bed === null || bed.sampleRate !== e.rate) return void setTimeout(() => make((later, now) => aPiece(later, Math.max(at, now), dur, gain)));
  aPiece(e, at, dur, gain);
}
function aPiece(e: SoundEngine, at: number, dur: number, gain: number) {
  const from = tiles(e);
  if (from) e.piece(at, from, { from: Math.random() * (BED_S - dur - 0.03), dur, gain });
}
/**
 * What jumps on a table that has been hit comes down more often than washed tiles knock, 108 times a second, and harder,
 * 0.05 to 0.21: so much louder than a piece of the wash.
 */
const JUMPED = Math.sqrt((108 * (0.21 ** 3 - 0.05 ** 3)) / 0.16 / ((WASH.perSecond * (WASH.hard ** 3 - WASH.soft ** 3)) / (WASH.hard - WASH.soft)));
/** The wood of a table that is hit: what a small loudspeaker has of a thump. */
function wood(e: SoundEngine, at: number, loud: number) {
  e.tone(at, { freq: 380, freqEnd: 150, dur: 0.16, gain: 1.3 * loud, type: 'triangle' });
  e.noiseBurst(at, { dur: 0.11, filter: 'bandpass', freq: 700, q: 0.8, gain: 3.4 * loud });
}
/** The table takes it: everything on it jumps and comes down again. */
function thump(e: SoundEngine, at: number, loud = 1) {
  e.tone(at, { freq: 108, freqEnd: 34, dur: 0.5, gain: loud });
  e.noiseBurst(at, { dur: 0.3, filter: 'lowpass', freq: 700, freqEnd: 120, gain: 0.7 * loud });
  wood(e, at, loud);
  e.noiseBurst(at, { dur: 0.03, filter: 'highpass', freq: 1400, gain: 0.9 * loud });
  knocking(e, at + 0.17, 0.25, JUMPED);
}

export const sfx = {
  /** The rubber bands, pulled this far. */
  creak(pull: number) {
    make((e, at) => {
      e.tone(at, { freq: 180 + pull * 260, freqEnd: 200 + pull * 300, dur: 0.05, gain: 0.7, type: 'sawtooth' });
      e.noiseBurst(at, { dur: 0.03, filter: 'bandpass', freq: 1400 + pull * 1800, q: 5, gain: 1.4 });
    });
    buzz(4);
  },
  snap() {
    make((e, at) => {
      e.tone(at, { freq: 420, freqEnd: 90, dur: 0.16, gain: 1.3, type: 'triangle' });
      e.noiseBurst(at, { dur: 0.05, filter: 'highpass', freq: 1800, gain: 1.5 });
      e.noiseBurst(at + 0.03, { dur: 0.5, filter: 'bandpass', freq: 500, freqEnd: 2600, q: 0.8, gain: 0.8, attack: 0.09 });
    });
    buzz(18);
  },
  /** Time stands still: a heart, and air. */
  hold() {
    make((e, at) => {
      for (const later of [0, 0.2]) {
        e.tone(at + later, { freq: 62, freqEnd: 40, dur: 0.17, gain: 0.7 - later });
        // A heart is too deep for a phone: this is the chest it beats in.
        e.tone(at + later, { freq: 186, freqEnd: 120, dur: 0.12, gain: (0.7 - later) * 0.5, type: 'triangle' });
        e.noiseBurst(at + later, { dur: 0.1, filter: 'bandpass', freq: 430, q: 1.2, gain: (0.7 - later) * 6.5 });
      }
      e.noiseBurst(at, { dur: 0.7, filter: 'lowpass', freq: 300, gain: 0.12, attack: 0.3 });
    });
  },
  goal() {
    make((e, at) => {
      e.noiseBurst(at, { dur: 0.16, filter: 'bandpass', freq: 3000, freqEnd: 900, q: 0.7, gain: 0.3 });
      for (const [freq, dur] of [[620, 0.3], [1130, 0.22], [1830, 0.14]] as const) e.tone(at + 0.05, { freq: vary(freq, 0.02), dur, gain: 0.14, type: 'triangle' });
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => bell(e, at + 0.12 + i * 0.085, freq, 0.13));
    });
    buzz([20, 40, 60]);
  },
  post() {
    make((e, at) => {
      e.tone(at, { freq: 130, freqEnd: 38, dur: 0.42, gain: 0.95 });
      e.noiseBurst(at, { dur: 0.3, filter: 'lowpass', freq: 900, freqEnd: 160, gain: 0.7 });
      wood(e, at, 1.8);
      e.noiseBurst(at, { dur: 0.06, filter: 'highpass', freq: 1500, gain: 1.6 });
      for (let i = 0; i < 7; i++) e.tone(at + 0.03 + i * 0.03, { freq: vary(900, 0.5), freqEnd: 300, dur: 0.05, gain: 0.5, type: 'square' });
    });
    buzz([60, 30, 90]);
  },
  wide() {
    make((e, at) => {
      e.noiseBurst(at, { dur: 0.3, filter: 'bandpass', freq: 1500, freqEnd: 400, q: 0.7, gain: 0.4, attack: 0.05 });
      // A third down, high enough for a phone to carry both notes.
      bell(e, at + 0.15, 523.25, 0.15, 0.5);
      bell(e, at + 0.34, 415.3, 0.17, 0.7);
    });
  },
  seeds(n = 20, span = 0.6) {
    make((e, at) => {
      for (let i = 0; i < Math.min(n, 60); i++) seed(e, at + Math.random() ** 0.8 * span, 0.5 + Math.random() * 0.6);
    });
  },
  card(loud = 1) {
    make((e, at) => {
      e.noiseBurst(at, { dur: 0.035, filter: 'highpass', freq: vary(2300), gain: 2.8 * loud });
      e.noiseBurst(at, { dur: 0.06, filter: 'bandpass', freq: vary(720), q: 1.5, gain: 2.2 * loud });
      e.tone(at, { freq: vary(340), freqEnd: 170, dur: 0.07, gain: 0.85 * loud, type: 'triangle' });
      e.tone(at, { freq: vary(150), freqEnd: 74, dur: 0.09, gain: 0.33 * loud });
    });
  },
  /** Stiff paper that gives way under a finger, bent this far. */
  peel(far: number) {
    make((e, at) => {
      e.noiseBurst(at, { dur: 0.05, filter: 'bandpass', freq: vary(1500 + far * 900, 0.15), q: 1.1, gain: 0.95, attack: 0.012 });
      e.noiseBurst(at + 0.02, { dur: 0.018, filter: 'highpass', freq: vary(3600), gain: 0.45 });
    });
    buzz(3);
  },
  /** Dice under a bowl of china. */
  rattle(span = 0.9) {
    make((e, at) => {
      for (let i = 0; i < 26 * span; i++) {
        const t = at + (i / (26 * span)) * span + Math.random() * 0.02;
        e.tone(t, { freq: vary(3100, 0.25), dur: 0.05, gain: 0.15 + Math.random() * 0.18, attack: 0.0008 });
        e.noiseBurst(t, { dur: 0.012, filter: 'bandpass', freq: vary(2400, 0.3), q: 2, gain: 0.5 });
      }
    });
    buzz([20, 30, 20, 30, 20]);
  },
  /** The bowl comes off: a long clear note. */
  china() {
    make((e, at) => {
      for (const [freq, gain, dur] of [[1480, 0.26, 0.9], [2217, 0.15, 0.7], [3322, 0.09, 0.5]] as const) e.tone(at, { freq, gain, dur, attack: 0.002 });
      e.noiseBurst(at, { dur: 0.05, filter: 'highpass', freq: 3000, gain: 0.26 });
    });
  },
  /** A cloth is thrown over the table. */
  cloth() {
    make((e, at) => {
      e.noiseBurst(at, { dur: 0.42, filter: 'bandpass', freq: 500, freqEnd: 2200, q: 0.6, gain: 0.55, attack: 0.16 });
      e.noiseBurst(at + 0.36, { dur: 0.16, filter: 'lowpass', freq: 1000, gain: 0.6 });
    });
  },
  /** A pack being shuffled. */
  shuffle() {
    make((e, at) => {
      for (let i = 0; i < 22; i++) e.noiseBurst(at + i * 0.028, { dur: 0.03, filter: 'bandpass', freq: vary(3000, 0.25), q: 0.9, gain: 0.3 + (i % 11) * 0.02, attack: 0.004 });
    });
  },
  /** The gate is shut. */
  shut() {
    make((e, at) => {
      e.tone(at, { freq: 150, freqEnd: 70, dur: 0.16, gain: 0.6 });
      e.noiseBurst(at, { dur: 0.1, filter: 'lowpass', freq: 800, gain: 0.5 });
      e.tone(at + 0.12, { freq: 130, freqEnd: 64, dur: 0.12, gain: 0.35 });
      // Two leaves of wood meet, and the bar falls: the part a phone can say.
      wood(e, at, 0.8);
      wood(e, at + 0.12, 0.45);
    });
    buzz(14);
  },
  clack(loud = 1, table = 1) {
    make((e, at) => clack(e, at, loud, table));
    if (loud >= 0.5) buzz(6);
  },
  /** The thumb goes over an edge of the carving. */
  feel(loud = 1) {
    make((e, at) => {
      e.noiseBurst(at, { dur: 0.016, filter: 'bandpass', freq: vary(3300, 0.2), q: 2.2, gain: 2.9 * loud, attack: 0.001 });
      e.tone(at, { freq: vary(1500, 0.2), dur: 0.01, gain: 0.65 * loud });
    });
    buzz(3);
  },
  /** All the tiles are mixed on the table. */
  wash(span = 1.4) {
    make((e, at) => {
      knocking(e, at, Math.min(span, BED_S - 0.1) + 0.03, 1);
      e.noiseBurst(at, { dur: Math.min(0.95, span), filter: 'lowpass', freq: 420, gain: 0.2, attack: 0.2 });
    });
  },
  /**
   * Gets ready what takes a moment the first time it is heard, in a moment of its own. Before the first tap there is no
   * sound to get ready.
   */
  warm() {
    setTimeout(() => make((e) => void tiles(e)));
  },
  slam() {
    make((e, at) => thump(e, at));
    buzz([80, 30, 40]);
  },
  /** Something heavy with thorns on it. */
  durian(loud = 1) {
    make((e, at) => {
      thump(e, at, 1.05 * loud);
      e.tone(at + 0.03, { freq: 290, freqEnd: 58, dur: 0.3, gain: 0.5 * loud, type: 'sawtooth' });
      for (let i = 0; i < 12; i++) e.noiseBurst(at + 0.02 + Math.random() * 0.2, { dur: 0.05, filter: 'bandpass', freq: vary(900, 0.5), q: 3, gain: 1.2 * loud });
    });
    buzz([110, 40, 60]);
  },
  /** A string of fire crackers, one after the other. */
  crackers(span = 1.1) {
    make((e, at) => {
      thump(e, at, 0.6);
      const n = Math.round(30 * span);
      for (let i = 0; i < n; i++) {
        const t = at + 0.05 + (i / n) * span + Math.random() * 0.03;
        const loud = 0.3 + Math.random() * 0.45;
        e.noiseBurst(t, { dur: 0.05, filter: 'highpass', freq: vary(900, 0.4), gain: loud });
        e.tone(t, { freq: vary(260, 0.4), freqEnd: 60, dur: 0.05, gain: loud * 0.7 });
      }
    });
    buzz([20, 40, 20, 30, 30, 40, 20, 30, 40]);
  },
  /** A bowl breaks. */
  shatter() {
    make((e, at) => {
      thump(e, at, 0.8);
      for (let i = 0; i < 30; i++) {
        const t = at + 0.01 + Math.random() ** 2 * 0.5;
        e.tone(t, { freq: vary(3600, 0.45), dur: 0.03 + Math.random() * 0.09, gain: 0.16, attack: 0.0008 });
        e.noiseBurst(t, { dur: 0.02, filter: 'highpass', freq: 4200, gain: 0.35 });
      }
    });
    buzz([70, 30, 20]);
  },
  /** And is whole again. */
  mend() {
    make((e, at) => [659.25, 783.99, 987.77, 1318.5].forEach((freq, i) => bell(e, at + i * 0.1, freq, 0.1, 1.1)));
  },
  /** A coffee cup comes down on its saucer. */
  cup(loud = 1) {
    make((e, at) => {
      const pitch = vary(1, 0.12);
      for (const [freq, gain, dur] of [[1870, 0.9, 0.16], [2960, 0.56, 0.11], [4420, 0.32, 0.07]] as const) e.tone(at, { freq: freq * pitch, dur, gain: gain * loud, attack: 0.0008 });
      e.noiseBurst(at, { dur: 0.014, filter: 'highpass', freq: 3400, gain: 1.1 * loud, attack: 0.0006 });
    });
  },
  /** An orange lands, and is soft. */
  fruit(loud = 1) {
    make((e, at) => {
      e.tone(at, { freq: vary(170, 0.2), freqEnd: 68, dur: 0.1, gain: 0.34 * loud });
      e.noiseBurst(at, { dur: 0.05, filter: 'lowpass', freq: 640, gain: 0.2 * loud });
      // Soft, but not so deep that a phone has nothing to say.
      e.tone(at, { freq: vary(420, 0.2), freqEnd: 200, dur: 0.08, gain: 1.6 * loud, type: 'triangle' });
      e.noiseBurst(at, { dur: 0.06, filter: 'bandpass', freq: 560, q: 0.9, gain: 3.2 * loud });
    });
  },
  /** Chopsticks go in, and everything flies up: higher every time. */
  toss(nth: number) {
    make((e, at) => {
      for (let i = 0; i < 9; i++) e.tone(at + Math.random() * 0.16, { freq: vary(1500, 0.3), dur: 0.02, gain: 0.07, type: 'triangle' });
      e.noiseBurst(at + 0.05, { dur: 0.4, filter: 'bandpass', freq: 900 + nth * 260, freqEnd: 2600 + nth * 700, q: 0.7, gain: 0.2, attack: 0.1 });
      bell(e, at + 0.14, [523.25, 659.25, 783.99][nth % 3]!, 0.14, 0.7);
      bell(e, at + 0.22, [659.25, 783.99, 1046.5][nth % 3]!, 0.12, 0.8);
    });
    buzz(24);
  },
  /** The drum and the cymbals of the lion dance: a pattern of `x` for the skin, `o` for the rim and `*` for both and the cymbals. */
  drum(pattern: string, beat = 0.13) {
    make((e, at) =>
      [...pattern].forEach((hit, i) => {
        const t = at + i * beat;
        if (hit === 'x' || hit === '*') {
          const hard = hit === '*' ? 0.8 : 0.55;
          e.tone(t, { freq: vary(128, 0.03), freqEnd: 58, dur: 0.24, gain: hard * 0.5 });
          e.noiseBurst(t, { dur: 0.05, filter: 'lowpass', freq: 900, gain: 0.3 });
          // The skin an octave and more up: a phone has no room for a drum.
          e.tone(t, { freq: vary(300, 0.03), freqEnd: 150, dur: 0.12, gain: hard * 0.5, type: 'triangle' });
          e.noiseBurst(t, { dur: 0.07, filter: 'bandpass', freq: 700, q: 1, gain: hard * 1.9 });
        }
        if (hit === 'o') e.noiseBurst(t, { dur: 0.03, filter: 'bandpass', freq: 1500, q: 2.4, gain: 1 });
        if (hit === '*') {
          e.noiseBurst(t, { dur: 0.55, filter: 'highpass', freq: 5200, gain: 0.4 });
          for (const freq of [2310, 3470, 5190]) e.tone(t, { freq: vary(freq, 0.02), dur: 0.4, gain: 0.07 });
        }
      }),
    );
    buzz(30);
  },
  slipper() {
    make((e, at) => {
      e.noiseBurst(at, { dur: 0.05, filter: 'bandpass', freq: 1250, q: 0.7, gain: 2 });
      e.noiseBurst(at + 0.012, { dur: 0.09, filter: 'bandpass', freq: 640, q: 1, gain: 1.4 });
      thump(e, at + 0.004, 0.8);
    });
    buzz([80, 30, 40]);
  },
  win() {
    make((e, at) => [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, i) => bell(e, at + i * 0.09, freq, 0.14, 0.8)));
  },
  /** Rockets across the lane, a long way off. */
  rockets(n: number) {
    make((e, at) => {
      for (let i = 0; i < n; i++) {
        const t = at + 0.1 + i * 0.28 + Math.random() * 0.1;
        e.tone(t, { freq: 90, freqEnd: 40, dur: 0.3, gain: 0.32 });
        e.noiseBurst(t, { dur: 0.35, filter: 'lowpass', freq: 520, freqEnd: 140, gain: 0.26 });
        // What is left of a bang across the lane when it comes through a phone.
        e.noiseBurst(t, { dur: 0.3, filter: 'bandpass', freq: 480, freqEnd: 300, q: 0.7, gain: 1.6 });
        for (let k = 0; k < 7; k++) e.noiseBurst(t + 0.4 + Math.random() * 0.7, { dur: 0.02, filter: 'bandpass', freq: vary(3400, 0.4), q: 2, gain: 0.3 });
      }
    });
  },
  /** One more thing that counts: every step is a little higher. */
  count(step: number) {
    make((e, at) => bell(e, at, 523.25 * 2 ** (Math.min(step, 12) / 7), 0.24, 0.5));
    buzz(10);
  },
  tick() {
    make((e, at) => e.noiseBurst(at, { dur: 0.02, filter: 'bandpass', freq: vary(4200, 0.2), q: 1.4, gain: 2.6 }));
  },
};
