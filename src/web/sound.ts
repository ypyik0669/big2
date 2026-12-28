import type { Cue } from './cues.ts';
import { CARD_GAP_MS } from './flight.ts';
import { CALLOUT_PHRASES, type VoiceLang } from './prefs.ts';
import { roundingCurve } from './rounding.ts';
import { createSpeaker, pickVoice } from './voice.ts';

/**
 * Every sound is synthesised on the spot with Web Audio, so there are no audio
 * files to download. The recipes layer filtered noise (paper, air) over short
 * pitched thumps (table, knuckles). To move to recorded samples later, replace
 * the body of a recipe: callers only ever name a cue.
 *
 * Most people hear this through the loudspeaker of a phone, which gives back next
 * to nothing under 350 Hz. So whatever is heavy has a part higher up as well, and
 * how loud each sound comes out there is measured, not guessed: `npx vite`, then
 * /tools/look/sounds.html. Run it after changing a recipe.
 */

interface NoiseSpec {
  dur: number;
  filter: BiquadFilterType;
  freq: number;
  /** Sweep the filter to this frequency over the burst. */
  freqEnd?: number;
  q?: number;
  gain: number;
  attack?: number;
}
interface ToneSpec {
  freq: number;
  freqEnd?: number;
  dur: number;
  gain: number;
  type?: OscillatorType;
  attack?: number;
}

const jitter = (amount: number) => 1 + (Math.random() * 2 - 1) * amount;
const PIECE_FADE = 0.004;

/** What to ask the device for when it has not listed its voices yet. */
const VOICE_TAGS: Record<Exclude<VoiceLang, 'off'>, string> = { en: 'en-US', 'zh-CN': 'zh-CN', 'zh-HK': 'zh-HK' };
/** Each seat speaks at its own pitch so the table does not sound like one person. */
const SEAT_PITCH = [1, 0.82, 1.2, 0.94];

export class SoundEngine {
  enabled = true;
  /** Something is being gone through that nobody is to hear. */
  hush = false;
  voice: VoiceLang = 'off';
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  /** The same, in a room: what happens on the 3D tables comes back off the walls of the house. */
  private hall: GainNode | null = null;
  /** Where what is being made goes to. */
  private bus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private readonly speaker =
    'speechSynthesis' in window
      ? createSpeaker<SpeechSynthesisUtterance>(window.speechSynthesis, {
          now: () => performance.now(),
          later: (run, ms) => void window.setTimeout(run, ms),
        })
      : null;

  constructor() {
    // Phones draw up the list of their voices when first asked, stop for a moment to do it, and hand it out later.
    // Better now than when the first cards land.
    if (this.speaker) window.speechSynthesis.getVoices();
  }

  /**
   * Browsers only allow sound to start from inside a tap, click or key press.
   * Call this from one; it is safe to call again and again. Returns true once
   * sound is actually running.
   */
  unlock(): boolean {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return true;
      this.ctx = new Ctor();
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.ratio.value = 6;
      // The limiter needs a moment to notice. What gets past it in that moment is bent over, not cut off.
      const half = this.ctx.createGain();
      half.gain.value = 0.5;
      const rounder = this.ctx.createWaveShaper();
      rounder.curve = roundingCurve();
      rounder.oversample = '2x';
      this.out = this.ctx.createGain();
      this.out.gain.value = 0.9;
      this.out.connect(limiter).connect(half).connect(rounder).connect(this.ctx.destination);
      this.bus = this.out;

      const tail = this.ctx.createBuffer(2, this.ctx.sampleRate * 0.5, this.ctx.sampleRate);
      for (const channel of [0, 1]) tail.getChannelData(channel).forEach((_, i, all) => (all[i] = (Math.random() * 2 - 1) * (1 - i / all.length) ** 4));
      const walls = this.ctx.createConvolver();
      walls.buffer = tail;
      const wet = this.ctx.createGain();
      wet.gain.value = 0.16;
      this.hall = this.ctx.createGain();
      this.hall.connect(this.out);
      this.hall.connect(walls).connect(wet).connect(this.out);

      const length = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const samples = this.noise.getChannelData(0);
      for (let i = 0; i < length; i++) samples[i] = Math.random() * 2 - 1;
    }
    this.wake();

    if (this.speaker) {
      const blank = new SpeechSynthesisUtterance(' ');
      blank.volume = 0;
      this.speaker.open(blank);
    }
    return this.ctx.state === 'running';
  }

  /** Restarts audio that the system paused, for example after a phone call or a trip to another app. */
  private wake() {
    if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
  }

  private ready(): boolean {
    if (!this.enabled || this.hush || !this.ctx) return false;
    if (this.ctx.state === 'running') return true;
    this.wake();
    return false;
  }

  play(cue: Cue, options: { count?: number; delayMs?: number } = {}) {
    if (!this.ready()) return;
    const at = this.ctx!.currentTime + (options.delayMs ?? 0) / 1000;
    RECIPES[cue](this, at, Math.max(1, options.count ?? 1));
  }

  /** Makes any other sound, from now on. The 3D tables bring their own. */
  make(recipe: (engine: SoundEngine, at: number) => void) {
    if (!this.ready()) return;
    this.bus = this.hall;
    try {
      recipe(this, this.ctx!.currentTime + 0.002);
    } finally {
      // Whatever goes wrong in there, the next sound of the flat table does not come out of the hall.
      this.bus = this.out;
    }
  }
  /** So many numbers make a second of sound on this device. Null before sound has been switched on. */
  get rate(): number | null {
    return this.ctx?.sampleRate ?? null;
  }
  /** Numbers as a sound that can be played again and again: see `stage/bed.ts`. */
  record(samples: Float32Array): AudioBuffer | null {
    if (!this.ctx) return null;
    const made = this.ctx.createBuffer(1, samples.length, this.ctx.sampleRate);
    made.getChannelData(0).set(samples);
    return made;
  }
  /** Plays `dur` seconds of such a sound, beginning `from` seconds into it: two parts, however much there is in it. */
  piece(at: number, of: AudioBuffer, { from, dur, gain }: { from: number; dur: number; gain: number }) {
    if (!this.ctx || !this.bus) return;
    const source = this.ctx.createBufferSource();
    source.buffer = of;
    // In and out over a moment: whatever is cut through at either end would click.
    const level = this.ctx.createGain();
    level.gain.setValueAtTime(0.0001, at);
    level.gain.linearRampToValueAtTime(gain, at + PIECE_FADE);
    level.gain.setValueAtTime(gain, at + dur - PIECE_FADE);
    level.gain.linearRampToValueAtTime(0.0001, at + dur);
    source.connect(level).connect(this.bus);
    source.start(at, from, dur + 0.02);
  }

  /** Speaks a callout such as 'combo.pair' in the chosen language. */
  say(key: string, seat: number, delayMs = 0) {
    const { speaker } = this;
    if (this.voice === 'off' || this.hush || !speaker) return;
    const language = this.voice;
    const text = CALLOUT_PHRASES[language][key];
    if (!text) return;
    window.setTimeout(() => {
      const voices = window.speechSynthesis.getVoices();
      const voice = pickVoice(voices, language);
      // The device has voices but none for this language: better silent than Chinese read by an English voice.
      if (!voice && voices.length > 0) return;
      const line = new SpeechSynthesisUtterance(text);
      if (voice) line.voice = voice;
      line.lang = voice?.lang.replace(/_/g, '-') ?? VOICE_TAGS[language];
      line.pitch = SEAT_PITCH[seat % SEAT_PITCH.length]!;
      line.rate = 1.08;
      line.volume = 0.9;
      speaker.say(line);
    }, delayMs);
  }

  noiseBurst(at: number, spec: NoiseSpec) {
    if (!this.ctx || !this.bus || !this.noise) return;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = spec.filter;
    filter.Q.value = spec.q ?? 0.9;
    filter.frequency.setValueAtTime(spec.freq, at);
    if (spec.freqEnd) filter.frequency.exponentialRampToValueAtTime(spec.freqEnd, at + spec.dur);
    const gain = this.ctx.createGain();
    const attack = spec.attack ?? 0.002;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(spec.gain, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + spec.dur);
    source.connect(filter).connect(gain).connect(this.bus);
    source.start(at, Math.random() * 0.5, spec.dur + 0.05);
  }

  tone(at: number, spec: ToneSpec) {
    if (!this.ctx || !this.bus) return;
    const osc = this.ctx.createOscillator();
    osc.type = spec.type ?? 'sine';
    osc.frequency.setValueAtTime(spec.freq, at);
    if (spec.freqEnd) osc.frequency.exponentialRampToValueAtTime(spec.freqEnd, at + spec.dur);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(spec.gain, at + (spec.attack ?? 0.003));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + spec.dur);
    osc.connect(gain).connect(this.bus);
    osc.start(at);
    osc.stop(at + spec.dur + 0.05);
  }
}

/** One card landing flat on the table: the slap of the face, the flex of the card, the table underneath. */
function landing(engine: SoundEngine, at: number, strength: number) {
  const pitch = jitter(0.12);
  engine.noiseBurst(at, { dur: 0.035, filter: 'highpass', freq: 2300 * pitch, gain: 1.55 * strength });
  engine.noiseBurst(at, { dur: 0.06, filter: 'bandpass', freq: 720 * pitch, q: 1.5, gain: 1.25 * strength });
  // The table: once where a phone can be heard, once where a room can be felt.
  engine.tone(at, { freq: 340 * pitch, freqEnd: 170, dur: 0.07, gain: 0.5 * strength, type: 'triangle' });
  engine.tone(at, { freq: 150 * pitch, freqEnd: 74, dur: 0.09, gain: 0.34 * strength });
}

/** A soft bell note for chimes. */
function bell(engine: SoundEngine, at: number, freq: number, gain: number, dur = 0.5) {
  engine.tone(at, { freq, dur, gain, attack: 0.004 });
  engine.tone(at, { freq: freq * 2.01, dur: dur * 0.5, gain: gain * 0.28, attack: 0.004 });
}

const RECIPES: Record<Cue, (engine: SoundEngine, at: number, count: number) => void> = {
  // Thirteen cards skimming off the deck.
  deal(engine, at) {
    for (let i = 0; i < 13; i++) {
      const t = at + i * 0.052;
      engine.noiseBurst(t, { dur: 0.05, filter: 'bandpass', freq: 2600 * jitter(0.2), freqEnd: 4200, q: 0.8, gain: 0.34, attack: 0.008 });
      engine.noiseBurst(t + 0.03, { dur: 0.02, filter: 'highpass', freq: 3000, gain: 0.2 });
    }
  },
  // A card edge flicking past the thumb while looking through the hand.
  tick(engine, at) {
    engine.noiseBurst(at, { dur: 0.022, filter: 'bandpass', freq: 4200 * jitter(0.22), q: 1.3, gain: 1.6 });
    engine.noiseBurst(at, { dur: 0.007, filter: 'highpass', freq: 6500, gain: 0.7 });
  },
  // Pulling a card up out of the fan.
  pick(engine, at) {
    engine.noiseBurst(at, { dur: 0.09, filter: 'bandpass', freq: 1800, freqEnd: 4800 * jitter(0.1), q: 0.8, gain: 1.7, attack: 0.012 });
  },
  // Pushing it back down.
  unpick(engine, at) {
    engine.noiseBurst(at, { dur: 0.07, filter: 'bandpass', freq: 4200, freqEnd: 1700, q: 0.8, gain: 1.6, attack: 0.01 });
  },
  // Cards leaving the hand through the air.
  throw(engine, at) {
    engine.noiseBurst(at, { dur: 0.15, filter: 'bandpass', freq: 900, freqEnd: 3400, q: 0.7, gain: 0.95, attack: 0.04 });
  },
  // Cards landing, one after another like a real handful.
  snap(engine, at, count) {
    for (let i = 0; i < count; i++) landing(engine, at + i * CARD_GAP_MS / 1000 + Math.random() * 0.012, 1 - i * 0.1);
  },
  // The same with weight behind it: the table thumps and rattles.
  slam(engine, at, count) {
    for (let i = 0; i < count; i++) landing(engine, at + i * CARD_GAP_MS / 1000 + Math.random() * 0.01, 1.15 - i * 0.08);
    engine.tone(at, { freq: 96, freqEnd: 42, dur: 0.24, gain: 0.6 });
    engine.noiseBurst(at + 0.01, { dur: 0.26, filter: 'lowpass', freq: 380, gain: 0.2, attack: 0.01 });
    // The wood of the table, for a loudspeaker too small for the thump under it.
    engine.tone(at, { freq: 380, freqEnd: 150, dur: 0.15, gain: 1.6, type: 'triangle' });
    engine.noiseBurst(at, { dur: 0.11, filter: 'bandpass', freq: 700, q: 0.8, gain: 3.6 });
  },
  // Two knuckle raps on the table: "pass".
  knock(engine, at) {
    for (const [offset, gain] of [[0, 0.42], [0.13, 0.34]] as const) {
      const pitch = jitter(0.05);
      engine.tone(at + offset, { freq: 215 * pitch, freqEnd: 118, dur: 0.075, gain: gain * 0.6, type: 'triangle' });
      engine.tone(at + offset, { freq: 430 * pitch, freqEnd: 250, dur: 0.06, gain: gain * 1.5, type: 'triangle' });
      engine.noiseBurst(at + offset, { dur: 0.014, filter: 'bandpass', freq: 1800, q: 1.2, gain: gain * 1.5 });
    }
  },
  // The played cards being gathered off the table.
  sweep(engine, at) {
    engine.noiseBurst(at, { dur: 0.34, filter: 'bandpass', freq: 600, freqEnd: 2600, q: 0.5, gain: 0.4, attack: 0.09 });
    for (let i = 0; i < 4; i++) engine.noiseBurst(at + 0.06 + i * 0.05, { dur: 0.02, filter: 'highpass', freq: 3500, gain: 0.15 });
  },
  turn(engine, at) {
    bell(engine, at, 659.25, 0.2);
    bell(engine, at + 0.14, 880, 0.2);
  },
  // Last seconds of the turn: a dry wooden tick.
  clock(engine, at) {
    engine.tone(at, { freq: 1250, freqEnd: 900, dur: 0.045, gain: 1.5, type: 'triangle' });
    engine.noiseBurst(at, { dur: 0.012, filter: 'bandpass', freq: 2400, q: 2, gain: 0.9 });
  },
  win(engine, at) {
    [523.25, 659.25, 783.99, 880, 1046.5].forEach((freq, i) => bell(engine, at + i * 0.09, freq, 0.15, 0.6));
  },
  lose(engine, at) {
    // A fourth down, high enough for a phone to carry both notes.
    bell(engine, at, 523.25, 0.16, 0.5);
    bell(engine, at + 0.2, 392, 0.19, 0.7);
  },
  // "That cannot be played."
  deny(engine, at) {
    engine.tone(at, { freq: 172, freqEnd: 138, dur: 0.1, gain: 0.22, type: 'triangle' });
    // Higher up it says the same to a phone.
    engine.tone(at, { freq: 392, freqEnd: 311, dur: 0.11, gain: 1.4, type: 'triangle' });
    engine.noiseBurst(at, { dur: 0.04, filter: 'bandpass', freq: 520, q: 1.2, gain: 1.5 });
  },
};

export const sound = new SoundEngine();
