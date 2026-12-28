import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pressOnLift } from './press.ts';

/** A button, or a part of one. What is no button answers `closest` with nothing. */
class Thing {
  presses = 0;
  readonly isButton: boolean;
  constructor(isButton = true) {
    this.isButton = isButton;
  }
  closest(selector: string) {
    assert.equal(selector, 'button');
    return this.isButton ? this : null;
  }
  click() {
    this.presses++;
  }
}

class Glass extends EventTarget {
  /** Fingers do something, each `{ on, id, x, y }`. Hands back whether the browser was told to leave it at that. */
  touch(type: string, fingers: { on: Thing; id?: number; x?: number; y?: number }[], { cancelable = true } = {}) {
    const event = new Event(type, { cancelable });
    const changedTouches = fingers.map(({ on, id = 1, x = 100, y = 100 }) => ({ target: on, identifier: id, clientX: x, clientY: y }));
    this.dispatchEvent(Object.assign(event, { changedTouches }));
    return event.defaultPrevented;
  }
}

test('a button is pressed the moment the finger lifts, and the click the browser would send later is not wanted', () => {
  const glass = new Glass();
  const pass = new Thing();
  pressOnLift(glass, 'button');
  glass.touch('touchstart', [{ on: pass }]);
  assert.equal(pass.presses, 0);
  const handled = glass.touch('touchend', [{ on: pass, x: 104, y: 97 }]);
  assert.equal(pass.presses, 1);
  assert.equal(handled, true);
});

test('another finger on the screen takes nothing away from a press', () => {
  const glass = new Glass();
  const [pass, hint, hand] = [new Thing(), new Thing(), new Thing(false)];
  pressOnLift(glass, 'button');
  glass.touch('touchstart', [{ on: hand, id: 1 }]);
  glass.touch('touchstart', [{ on: pass, id: 2 }]);
  glass.touch('touchstart', [{ on: hint, id: 3 }]);
  glass.touch('touchend', [{ on: pass, id: 2 }]);
  glass.touch('touchend', [{ on: hint, id: 3 }]);
  assert.equal(glass.touch('touchend', [{ on: hand, id: 1 }]), false);
  assert.deepEqual([pass.presses, hint.presses], [1, 1]);
});

test('a finger on its way somewhere presses nothing', () => {
  const glass = new Glass();
  const card = new Thing();
  pressOnLift(glass, 'button');
  glass.touch('touchstart', [{ on: card }]);
  assert.equal(glass.touch('touchend', [{ on: card, x: 130 }]), false, 'slid along');
  glass.touch('touchstart', [{ on: card }]);
  assert.equal(glass.touch('touchend', [{ on: card }], { cancelable: false }), false, 'scrolled');
  glass.touch('touchstart', [{ on: card }]);
  glass.touch('touchcancel', [{ on: card }]);
  assert.equal(glass.touch('touchend', [{ on: card }]), false, 'called off');
  assert.equal(card.presses, 0);
});

test('stops when nobody needs it any more', () => {
  const glass = new Glass();
  const pass = new Thing();
  pressOnLift(glass, 'button')();
  glass.touch('touchstart', [{ on: pass }]);
  assert.equal(glass.touch('touchend', [{ on: pass }]), false);
  assert.equal(pass.presses, 0);
});
