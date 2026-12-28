import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMBO_TYPES } from '../engine/index.ts';
import { CALLOUT_PHRASES, defaultPrefs, parsePrefs, savedAfter, VOICE_LANGS } from './prefs.ts';

test('sound and motion are on by default and callouts follow the interface language', () => {
  assert.deepEqual(defaultPrefs('en'), { sound: true, voice: 'en', tilt: true, feel: true, effects: 'full' });
  assert.equal(defaultPrefs('zh-Hans').voice, 'zh-CN');
  assert.equal(defaultPrefs('zh-Hant').voice, 'zh-HK');
});

test('saved preferences override the defaults', () => {
  assert.deepEqual(parsePrefs('{"sound":false,"voice":"off","tilt":true,"feel":false,"effects":"short"}', 'en'), { sound: false, voice: 'off', tilt: true, feel: false, effects: 'short' });
});

test('missing or damaged preferences fall back to the defaults', () => {
  assert.deepEqual(parsePrefs(null, 'en'), defaultPrefs('en'));
  assert.deepEqual(parsePrefs('not json', 'en'), defaultPrefs('en'));
  assert.deepEqual(parsePrefs('[1,2]', 'en'), defaultPrefs('en'));
  assert.deepEqual(parsePrefs('{"sound":"yes","voice":"klingon","effects":"loud"}', 'zh-Hans'), defaultPrefs('zh-Hans'));
  assert.deepEqual(parsePrefs('{"sound":false,"tilt":false}', 'en'), { sound: false, voice: 'en', tilt: false, feel: true, effects: 'full' });
});

test('choosing one thing leaves the rest to go on following the language', () => {
  const noTilt = savedAfter(null, { tilt: false });
  assert.deepEqual(parsePrefs(noTilt, 'en'), { sound: true, voice: 'en', tilt: false, feel: true, effects: 'full' });
  assert.equal(parsePrefs(noTilt, 'zh-Hant').voice, 'zh-HK');
  assert.deepEqual(parsePrefs(savedAfter(noTilt, { voice: 'zh-CN' }), 'en'), { sound: true, voice: 'zh-CN', tilt: false, feel: true, effects: 'full' });
  assert.equal(parsePrefs(savedAfter('not json', { sound: false }), 'en').sound, false);
});

test('every callout language can say every hand name and "last card"', () => {
  const spoken = VOICE_LANGS.filter((lang) => lang !== 'off');
  assert.deepEqual(spoken, ['en', 'zh-CN', 'zh-HK']);
  for (const lang of spoken) {
    for (const type of COMBO_TYPES) {
      if (type !== 'single') assert.ok(CALLOUT_PHRASES[lang][`combo.${type}`], `${lang} combo.${type}`);
    }
    assert.ok(CALLOUT_PHRASES[lang]['voice.lastCard'], `${lang} last card`);
    for (const word of ['chow', 'pong', 'kong', 'win', 'selfDraw']) assert.ok(CALLOUT_PHRASES[lang][`mj.${word}`], `${lang} ${word}`);
    for (const word of ['slam.mend', 'party.lohei', 'party.huat']) assert.ok(CALLOUT_PHRASES[lang][word], `${lang} ${word}`);
  }
});
