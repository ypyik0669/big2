import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepAwake } from './awake.ts';

class Lock extends EventTarget {
  released = false;
  release() {
    if (!this.released) {
      this.released = true;
      this.dispatchEvent(new Event('release'));
    }
    return Promise.resolve();
  }
}
function setup(answer: () => Promise<Lock>) {
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
  let asked = 0;
  const device = { wakeLock: { request: () => (asked++, answer()) } };
  const show = (visibilityState: DocumentVisibilityState) => {
    page.visibilityState = visibilityState;
    page.dispatchEvent(new Event('visibilitychange'));
  };
  return { page, device, show, asked: () => asked };
}
const settle = () => new Promise((done) => setImmediate(done));

test('the screen stays lit while it is wanted, also after a trip to another app, and no longer', async () => {
  const locks: Lock[] = [];
  const { page, device, show, asked } = setup(async () => locks[locks.push(new Lock()) - 1]!);
  const stop = keepAwake(page, device);
  await settle();
  assert.equal(asked(), 1);
  // The browser itself lets go when the page is hidden.
  show('hidden');
  await locks[0]!.release();
  show('visible');
  await settle();
  assert.equal(asked(), 2);
  assert.equal(locks[1]!.released, false);
  stop();
  await settle();
  assert.equal(locks[1]!.released, true);
  show('hidden');
  show('visible');
  assert.equal(asked(), 2);
});

test('coming back while the screen is still held lit does not ask again', async () => {
  const { page, device, show, asked } = setup(async () => new Lock());
  keepAwake(page, device);
  await settle();
  show('visible');
  assert.equal(asked(), 1);
});

test('an answer that comes after it is no longer wanted is handed back', async () => {
  const lock = new Lock();
  let answer!: (lock: Lock) => void;
  const { page, device } = setup(() => new Promise((done) => (answer = done)));
  const stop = keepAwake(page, device);
  stop();
  answer(lock);
  await settle();
  assert.equal(lock.released, true);
});

test('a phone that cannot or will not keep its screen lit is no trouble', async () => {
  const { page, device } = setup(() => Promise.reject(new Error('low battery')));
  keepAwake(page, device)();
  keepAwake(page, {})();
  await settle();
});

test('coming back while the first answer is still on its way does not ask twice', async () => {
  const answers: ((lock: Lock) => void)[] = [];
  const { page, device, show, asked } = setup(() => new Promise((done) => answers.push(done)));
  const stop = keepAwake(page, device);
  // A notification is pulled down and let go again before the browser has answered.
  show('hidden');
  show('visible');
  assert.equal(asked(), 1);
  const lock = new Lock();
  answers[0]!(lock);
  await settle();
  assert.equal(asked(), 1);
  stop();
  await settle();
  assert.equal(lock.released, true, 'and the one lock there is, is let go of');
});

test('a request that the browser turned down because the page was out of sight for a moment is made again', async () => {
  const answers: { ok(lock: Lock): void; no(error: Error): void }[] = [];
  const { page, device, show, asked } = setup(() => new Promise((ok, no) => answers.push({ ok, no })));
  keepAwake(page, device);
  show('hidden');
  show('visible');
  answers[0]!.no(new Error('the page was hidden'));
  await settle();
  assert.equal(asked(), 2);
});
