// Every sound is made on the spot. Call wake() from inside a tap: browsers allow no sound before one.
let ctx = null, out = null, noise = null;
/** `on` is what the player wants. `hush` is for when nobody is playing. */
export const sfx = { on: true, hush: false };

sfx.wake = () => {
  if (!ctx) {
    const Ctor = window.AudioContext ?? window.webkitAudioContext;
    if (!Ctor) return;
    ctx = new Ctor();
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -12;
    limit.ratio.value = 7;
    out = ctx.createGain();
    out.gain.value = 0.9;
    // A small room: the sound comes back off the walls of the house.
    const room = ctx.createConvolver();
    const n = ctx.sampleRate * 0.5;
    const tail = ctx.createBuffer(2, n, ctx.sampleRate);
    for (const ch of [0, 1]) tail.getChannelData(ch).forEach((_, i, a) => (a[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 4));
    room.buffer = tail;
    const wet = ctx.createGain();
    wet.gain.value = 0.16;
    out.connect(limit);
    out.connect(room).connect(wet).connect(limit);
    limit.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    noise.getChannelData(0).forEach((_, i, a) => (a[i] = Math.random() * 2 - 1));
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
};
const ready = () => sfx.on && !sfx.hush && ctx?.state === 'running';
const vary = (v, by = 0.08) => v * (1 + (Math.random() * 2 - 1) * by);
const buzz = (ms) => {
  try {
    navigator.vibrate?.(ms);
  } catch {}
};

function hiss(at, { dur, type = 'bandpass', f, to, q = 0.9, gain, attack = 0.002 }) {
  const s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noise;
  s.loop = true;
  b.type = type;
  b.Q.value = q;
  b.frequency.setValueAtTime(f, at);
  if (to) b.frequency.exponentialRampToValueAtTime(to, at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(gain, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  s.connect(b).connect(g).connect(out);
  s.start(at, Math.random());
  s.stop(at + dur + 0.05);
}
function tone(at, { f, to, dur, gain, type = 'sine', attack = 0.002 }) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, at);
  if (to) o.frequency.exponentialRampToValueAtTime(to, at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(gain, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(out);
  o.start(at);
  o.stop(at + dur + 0.05);
}
/** Hard melamine on wood: a few high notes that die at once, and the table under them. */
function clack(at, loud = 1, table = 1) {
  const p = vary(1, 0.07);
  for (const [f, g, d] of [[2150, 0.3, 0.034], [3480, 0.24, 0.026], [5300, 0.16, 0.016], [7600, 0.08, 0.01]]) tone(at, { f: f * p, dur: d, gain: g * loud, attack: 0.0006 });
  hiss(at, { dur: 0.012, type: 'highpass', f: 3600, gain: 0.34 * loud, attack: 0.0005 });
  if (table) tone(at, { f: 190 * p, to: 95, dur: 0.07, gain: 0.3 * loud * table });
}
const seed = (at, loud) => {
  hiss(at, { dur: 0.012, f: vary(4600, 0.3), q: 3, gain: 0.16 * loud, attack: 0.0005 });
  tone(at, { f: vary(2600, 0.3), dur: 0.012, gain: 0.05 * loud });
};
const bell = (at, f, gain, dur = 0.6) => {
  tone(at, { f, dur, gain, attack: 0.004 });
  tone(at, { f: f * 2.01, dur: dur * 0.5, gain: gain * 0.3, attack: 0.004 });
};
const say = (name, make) => (sfx[name] = (...args) => ready() && make(ctx.currentTime + 0.002, ...args));

say('creak', (t, k) => {
  tone(t, { f: 180 + k * 260, to: 200 + k * 300, dur: 0.05, gain: 0.045, type: 'sawtooth' });
  hiss(t, { dur: 0.03, f: 1400 + k * 1800, q: 5, gain: 0.06 });
  buzz(4);
});
say('snap', (t) => {
  tone(t, { f: 420, to: 90, dur: 0.16, gain: 0.4, type: 'triangle' });
  hiss(t, { dur: 0.05, type: 'highpass', f: 1800, gain: 0.4 });
  hiss(t + 0.03, { dur: 0.5, f: 500, to: 2600, q: 0.8, gain: 0.2, attack: 0.09 });
  buzz(18);
});
/** Time stands still: a heart, and air. */
say('hold', (t) => {
  for (const k of [0, 0.2]) tone(t + k, { f: 62, to: 40, dur: 0.17, gain: 0.7 - k });
  hiss(t, { dur: 0.7, type: 'lowpass', f: 300, gain: 0.12, attack: 0.3 });
});
say('goal', (t) => {
  hiss(t, { dur: 0.16, f: 3000, to: 900, q: 0.7, gain: 0.3 });
  for (const [f, d] of [[620, 0.3], [1130, 0.22], [1830, 0.14]]) tone(t + 0.05, { f: vary(f, 0.02), dur: d, gain: 0.14, type: 'triangle' });
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bell(t + 0.12 + i * 0.085, f, 0.13));
  buzz([20, 40, 60]);
});
say('post', (t) => {
  tone(t, { f: 130, to: 38, dur: 0.42, gain: 0.95 });
  hiss(t, { dur: 0.3, type: 'lowpass', f: 900, to: 160, gain: 0.7 });
  hiss(t, { dur: 0.06, type: 'highpass', f: 1500, gain: 0.6 });
  for (let i = 0; i < 7; i++) tone(t + 0.03 + i * 0.03, { f: vary(900, 0.5), to: 300, dur: 0.05, gain: 0.12, type: 'square' });
  buzz([60, 30, 90]);
});
say('wide', (t) => {
  hiss(t, { dur: 0.3, f: 1500, to: 400, q: 0.7, gain: 0.14, attack: 0.05 });
  bell(t + 0.15, 392, 0.1, 0.5);
  bell(t + 0.34, 311, 0.1, 0.7);
});
say('seeds', (t, n = 20, span = 0.6) => {
  for (let i = 0; i < Math.min(n, 60); i++) seed(t + (Math.random() ** 0.8) * span, 0.5 + Math.random() * 0.6);
});
say('card', (t, loud = 1) => {
  hiss(t, { dur: 0.035, type: 'highpass', f: vary(2300), gain: 0.4 * loud });
  hiss(t, { dur: 0.06, f: vary(720), q: 1.5, gain: 0.25 * loud });
  tone(t, { f: vary(150), to: 74, dur: 0.09, gain: 0.33 * loud });
});
say('clack', (t, loud = 1, table = 1) => {
  clack(t, loud, table);
  buzz(6);
});
/** The thumb goes over an edge of the carving. */
say('feel', (t, k = 1) => {
  hiss(t, { dur: 0.016, f: vary(3300, 0.2), q: 2.2, gain: 0.13 * k, attack: 0.001 });
  tone(t, { f: vary(1500, 0.2), dur: 0.01, gain: 0.03 * k });
  buzz(3);
});
say('wash', (t, span = 1.4) => {
  for (let i = 0; i < 90 * span; i++) clack(t + Math.random() * span, 0.05 + Math.random() * 0.16, 0);
  hiss(t, { dur: span, type: 'lowpass', f: 420, gain: 0.2, attack: 0.2 });
});
/** The table takes it: everything on it jumps and comes down again. */
const thump = (t, loud = 1) => {
  tone(t, { f: 108, to: 34, dur: 0.5, gain: 1 * loud });
  hiss(t, { dur: 0.3, type: 'lowpass', f: 700, to: 120, gain: 0.7 * loud });
  hiss(t, { dur: 0.03, type: 'highpass', f: 1400, gain: 0.5 * loud });
  for (let i = 0; i < 26; i++) clack(t + 0.17 + Math.random() * 0.24, 0.06 + Math.random() * 0.2, 0);
  buzz([80, 30, 40]);
};
say('slam', (t) => thump(t));
say('slipper', (t) => {
  hiss(t - 0, { dur: 0.05, f: 1250, q: 0.7, gain: 1 });
  hiss(t + 0.012, { dur: 0.09, f: 640, q: 1, gain: 0.8 });
  thump(t + 0.004, 0.8);
});
say('durian', (t) => {
  thump(t, 1.1);
  for (let i = 0; i < 12; i++) hiss(t + 0.02 + Math.random() * 0.2, { dur: 0.05, f: vary(900, 0.5), q: 3, gain: 0.3 });
  tone(t + 0.05, { f: 300, to: 60, dur: 0.3, gain: 0.3, type: 'sawtooth' });
});
say('crackers', (t, span = 1.1) => {
  thump(t, 0.7);
  for (let i = 0; i < 34; i++) {
    const at = t + 0.05 + (i / 34) * span + Math.random() * 0.03;
    const loud = 0.35 + Math.random() * 0.5;
    hiss(at, { dur: 0.05, type: 'highpass', f: vary(900, 0.4), gain: loud });
    tone(at, { f: vary(260, 0.4), to: 60, dur: 0.05, gain: loud * 0.7 });
  }
});
say('break', (t) => {
  thump(t, 1);
  for (let i = 0; i < 30; i++) {
    const at = t + 0.01 + Math.random() ** 2 * 0.5;
    tone(at, { f: vary(3600, 0.45), dur: 0.03 + Math.random() * 0.09, gain: 0.07 });
    hiss(at, { dur: 0.02, type: 'highpass', f: 4200, gain: 0.16 });
  }
});
say('mend', (t) => [659.25, 783.99, 987.77, 1318.5].forEach((f, i) => bell(t + i * 0.1, f, 0.1, 1.1)));
say('win', (t) => [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => bell(t + i * 0.09, f, 0.14, 0.8)));
say('tick', (t) => hiss(t, { dur: 0.02, f: vary(4200, 0.2), q: 1.4, gain: 0.14 }));

/** Says it aloud, if the device has a Chinese voice. */
sfx.say = (text) => {
  if (!sfx.on || sfx.hush || !('speechSynthesis' in window)) return;
  const voices = speechSynthesis.getVoices();
  const voice = voices.find((v) => /zh[-_]HK|yue/i.test(v.lang)) ?? voices.find((v) => /^zh/i.test(v.lang));
  if (!voice) return;
  const line = new SpeechSynthesisUtterance(text);
  line.voice = voice;
  line.lang = voice.lang;
  line.rate = 1.15;
  line.pitch = 0.95;
  speechSynthesis.cancel();
  speechSynthesis.speak(line);
};
