import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catchBack } from './back.ts';

/** A browser's list of visited pages. Going back past its start leaves the site. What the page itself asks for happens a moment later. */
function browser({ tells = true } = {}) {
  const visited: unknown[] = [null];
  let at = 0;
  let gone = false;
  const later: (() => void)[] = [];
  const back = () => {
    if (at === 0) gone = true;
    else {
      at--;
      if (tells) page.dispatchEvent(new Event('popstate'));
    }
  };
  const page = Object.assign(new EventTarget(), {
    history: {
      get state() {
        return visited[at];
      },
      pushState(state: unknown) {
        visited.splice(at + 1);
        visited.push(state);
        at++;
      },
      back: () => void later.push(back),
    },
  });
  /** Lets what the page asked for happen. */
  const settle = () => {
    for (const run of later.splice(0)) run();
  };
  return { page, back, settle, gone: () => gone, length: () => visited.length, at: () => at };
}

test('going back asks instead of leaving, every time', () => {
  const { page, back, gone } = browser();
  let asked = 0;
  catchBack(() => asked++, page);
  back();
  back();
  back();
  assert.equal(asked, 3);
  assert.equal(gone(), false);
});

test('once released, going back leaves as usual, at the first try', () => {
  const { page, back, settle, gone } = browser();
  let asked = 0;
  catchBack(() => asked++, page)();
  settle();
  // No page of the table's is left to go back through first.
  back();
  assert.equal(asked, 0);
  assert.equal(gone(), true);
});

test('one screen making way for another that also asks is not somebody going back', () => {
  const { page, back, settle, gone, at } = browser();
  const asked: string[] = [];
  const leaveTable = catchBack(() => asked.push('table'), page);
  // The next game: the table is built anew, in the same breath.
  leaveTable();
  catchBack(() => asked.push('next table'), page);
  settle();
  assert.deepEqual(asked, [], 'nobody pressed anything');
  assert.equal(at(), 1, 'and there is a page to go back from again');
  back();
  assert.deepEqual(asked, ['next table']);
  assert.equal(gone(), false);
});

test('of two things that ask, the one that came last is asked', () => {
  const { page, back } = browser();
  const asked: string[] = [];
  catchBack(() => asked.push('table'), page);
  const closeSheet = catchBack(() => asked.push('sheet'), page);
  back();
  closeSheet();
  back();
  assert.deepEqual(asked, ['sheet', 'table']);
});

test('playing many games does not pile up pages to go back through', () => {
  const { page, back, settle, length } = browser();
  for (let game = 0; game < 5; game++) {
    const release = catchBack(() => {}, page);
    back();
    release();
    settle();
  }
  assert.equal(length(), 2);
});

test('a browser that goes back without a word does not leave the next screen without its page to go back from', () => {
  const { page, settle, at } = browser({ tells: false });
  catchBack(() => {}, page)();
  settle();
  assert.equal(at(), 0, 'the page of the first screen is gone');
  catchBack(() => {}, page);
  assert.equal(at(), 1, 'and the next screen has one of its own');
});
