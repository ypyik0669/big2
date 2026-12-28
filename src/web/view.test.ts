import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followView } from './view.ts';

/** The part of the page a phone shows, which the keyboard makes smaller and moves about. */
class View extends EventTarget {
  offsetTop = 0;
  to(offsetTop: number, event: 'resize' | 'scroll') {
    this.offsetTop = offsetTop;
    this.dispatchEvent(new Event(event));
  }
}

test('says where the part in view begins, now and whenever the keyboard moves it', () => {
  const view = new View();
  view.offsetTop = 12;
  const tops: number[] = [];
  followView((top) => tops.push(top), view);
  view.to(280, 'resize');
  view.to(300, 'scroll');
  assert.deepEqual(tops, [12, 280, 300]);
});

test('stops when nobody needs it any more', () => {
  const view = new View();
  const tops: number[] = [];
  const stop = followView((top) => tops.push(top), view);
  stop();
  view.to(280, 'resize');
  view.to(300, 'scroll');
  assert.deepEqual(tops, [0]);
});

test('a pull past the top of the page does not push things off it', () => {
  const view = new View();
  const tops: number[] = [];
  followView((top) => tops.push(top), view);
  view.to(-40, 'scroll');
  assert.deepEqual(tops, [0, 0]);
});

test('a browser that cannot say is left alone', () => {
  const stop = followView(() => assert.fail('there is nothing to say'), null);
  stop();
});
