import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armUnlock, createSpeaker, pickVoice, type VoiceLike } from './voice.ts';

const voice = (name: string, lang: string, isDefault = false): VoiceLike => ({ name, lang, default: isDefault });
const APPLE = [
  voice('Albert', 'en-US'),
  voice('Bad News', 'en-US'),
  voice('Bells', 'en-US'),
  voice('Daniel', 'en-GB'),
  voice('Samantha', 'en-US'),
  voice('Sinji', 'zh-HK'),
  voice('Tingting', 'zh-CN', true),
  voice('Meijia', 'zh-TW'),
];

test('a natural voice is chosen over the novelty voices that come first on Apple devices', () => {
  assert.equal(pickVoice(APPLE, 'en')?.name, 'Samantha');
  assert.equal(pickVoice([voice('Albert', 'en-US'), voice('Bells', 'en-US'), voice('Fred', 'en-US')], 'en')?.name, 'Fred');
});

test('each callout language gets a voice of that language', () => {
  assert.equal(pickVoice(APPLE, 'zh-CN')?.name, 'Tingting');
  assert.equal(pickVoice(APPLE, 'zh-HK')?.name, 'Sinji');
});

test('Android\'s names for Cantonese and Mandarin are recognised', () => {
  assert.equal(pickVoice([voice('Cantonese Hong Kong', 'yue_HK_#Hant'), voice('English', 'en_US')], 'zh-HK')?.lang, 'yue_HK_#Hant');
  assert.equal(pickVoice([voice('Chinese China', 'cmn-Hans-CN')], 'zh-CN')?.lang, 'cmn-Hans-CN');
});

test('the device\'s default voice wins when no preferred name is present', () => {
  const voices = [voice('Aaron', 'en-US'), voice('Zoe', 'en-US', true)];
  assert.equal(pickVoice(voices, 'en')?.name, 'Zoe');
});

test('with only novelty voices one is still used rather than staying silent', () => {
  assert.equal(pickVoice([voice('Bells', 'en-US')], 'en')?.name, 'Bells');
});

test('no voice of the language means no voice', () => {
  assert.equal(pickVoice([voice('Samantha', 'en-US')], 'zh-HK'), null);
  assert.equal(pickVoice([], 'en'), null);
});

test('unlocking is retried on every touch, click and key until it succeeds, then stops', () => {
  const target = new EventTarget();
  let attempts = 0;
  let unlocked = false;
  armUnlock(target, () => {
    attempts++;
    return unlocked;
  });
  target.dispatchEvent(new Event('pointerup'));
  target.dispatchEvent(new Event('touchend'));
  assert.equal(attempts, 2);
  unlocked = true;
  target.dispatchEvent(new Event('click'));
  assert.equal(attempts, 3);
  target.dispatchEvent(new Event('click'));
  target.dispatchEvent(new Event('keydown'));
  assert.equal(attempts, 3);
});

test('disarming stops further attempts', () => {
  const target = new EventTarget();
  let attempts = 0;
  const disarm = armUnlock(target, () => {
    attempts++;
    return false;
  });
  disarm();
  target.dispatchEvent(new Event('click'));
  assert.equal(attempts, 0);
});

// --- Speaking ---

/** A device's speech: it says one line at a time and keeps the rest waiting. `sticks` lines never end, as on some iPhones. */
function setup(sticks: (line: string) => boolean = () => false) {
  const LINE_TAKES = 700;
  let time = 0;
  let queue: Array<{ line: string; endsAt: number }> = [];
  let timers: Array<{ at: number; run: () => void }> = [];
  const said: Array<[line: string, at: number]> = [];
  const synth = {
    get speaking() {
      return queue.length > 0;
    },
    get pending() {
      return queue.length > 1;
    },
    speak(line: string) {
      const starts = Math.max(time, queue.at(-1)?.endsAt ?? 0);
      queue.push({ line, endsAt: sticks(line) ? Infinity : starts + LINE_TAKES });
      if (starts < Infinity && line.trim()) said.push([line, starts]);
    },
    cancel() {
      queue = [];
    },
  };
  const speaker = createSpeaker<string>(synth, { now: () => time, later: (run, ms) => void timers.push({ at: time + ms, run }) });
  const to = (at: number) => {
    for (const due of timers.filter((timer) => timer.at <= at).sort((a, b) => a.at - b.at)) {
      time = due.at;
      due.run();
    }
    timers = timers.filter((timer) => timer.at > at);
    time = at;
    queue = queue.filter((entry) => entry.endsAt > time);
  };
  return { speaker, said, to, waiting: () => queue.length };
}

test('a second callout follows the first, and a third is left out rather than lag behind the table', () => {
  const { speaker, said, to } = setup();
  speaker.say('Pair');
  to(300);
  speaker.say('Last card');
  to(400);
  speaker.say('Straight');
  to(3000);
  speaker.say('Flush');
  assert.deepEqual(said, [['Pair', 0], ['Last card', 700], ['Flush', 3000]]);
});

test('the blank line that opens the device\'s mouth is given once per tap, however many events the tap sends', () => {
  const { speaker, waiting } = setup(() => true);
  speaker.open(' ');
  speaker.open(' ');
  speaker.open(' ');
  assert.equal(waiting(), 1);
});

test('a blank line that never ends does not silence the callouts', () => {
  const { speaker, said, to } = setup((line) => line === ' ');
  speaker.open(' ');
  to(4000);
  speaker.say('Pair');
  to(4500);
  assert.equal(said.length, 1);
  assert.ok(said[0]![1] < 4200, 'and hardly delays the first one');
});

test('a callout that gets stuck does not silence the ones after it', () => {
  const { speaker, said, to } = setup((line) => line === 'Pair');
  speaker.say('Pair');
  to(1000);
  speaker.say('Straight');
  to(6000);
  speaker.say('Flush');
  to(6500);
  assert.deepEqual(said.map(([line]) => line), ['Pair', 'Flush']);
});
