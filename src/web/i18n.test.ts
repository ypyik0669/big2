import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { COMBO_TYPES } from '../engine/index.ts';
import { ERROR_CODES } from '../shared/protocol.ts';
import { PART_KEYS } from '../games/mahjong/score.ts';
import { ITEMS, KINDS } from '../shared/shop.ts';
import { DICTS, detectLang, LANGS, translate } from './i18n.ts';

test('there are exactly three languages', () => {
  assert.deepEqual([...LANGS], ['en', 'zh-Hans', 'zh-Hant']);
  assert.deepEqual(Object.keys(DICTS).sort(), ['en', 'zh-Hans', 'zh-Hant']);
});

test('every language has the same entries, none of them empty', () => {
  const keys = Object.keys(DICTS.en).sort();
  assert.ok(keys.length > 60);
  for (const lang of LANGS) {
    assert.deepEqual(Object.keys(DICTS[lang]).sort(), keys, `${lang} entries differ from English`);
    for (const [key, text] of Object.entries(DICTS[lang])) assert.ok(text.trim().length > 0, `${lang} ${key} is empty`);
  }
});

test('every error the server can send has wording in every language', () => {
  for (const lang of LANGS) for (const code of ERROR_CODES) assert.ok(DICTS[lang][`err.${code}`], `${lang} err.${code}`);
});

test('every hand type has a name in every language', () => {
  for (const lang of LANGS) for (const type of COMBO_TYPES) assert.ok(DICTS[lang][`combo.${type}`], `${lang} combo.${type}`);
});

test('everything a mahjong hand can be worth something for has a name in every language', () => {
  for (const lang of LANGS) for (const key of PART_KEYS) assert.ok(DICTS[lang][`mj.part.${key}`], `${lang} ${key}`);
});

test('everything in the shop has a name and a line about it in every language', () => {
  for (const lang of LANGS) {
    for (const { id } of ITEMS) for (const key of [`item.${id}`, `item.${id}.line`]) assert.ok(DICTS[lang][key], `${lang} ${key}`);
    for (const kind of KINDS) for (const key of [`shop.kind.${kind}`, `shop.seen.${kind}`]) assert.ok(DICTS[lang][key], `${lang} ${key}`);
  }
});

/** What Traditional Chinese is written with: the two levels of Big5. A character that only Simplified Chinese has is not among them. */
function traditionalCharacters(): Set<string> {
  const decoder = new TextDecoder('big5');
  const all = new Set<string>();
  for (let lead = 0xa4; lead <= 0xf9; lead++) {
    if (lead === 0xc7 || lead === 0xc8) continue;
    for (let trail = 0x40; trail <= 0xfe; trail++) {
      if ((trail > 0x7e && trail < 0xa1) || (lead === 0xc6 && trail > 0x7e) || (lead === 0xf9 && trail > 0xd5)) continue;
      all.add(decoder.decode(Uint8Array.of(lead, trail)));
    }
  }
  return all;
}

test('a bill names a thing the way the shop does', () => {
  for (const { id, title } of ITEMS) assert.equal(title, DICTS.en[`item.${id}`]!.replace('’', "'"), id);
});

test('no Traditional text has a Simplified character left in it', () => {
  const traditional = traditionalCharacters();
  assert.ok(traditional.has('這') && !traditional.has('这'));
  // Simplified forms that Big5 has all the same, as rare characters or with another meaning. Nothing here wants one of them.
  const lookalikes = /[复与机体万网扑蜡庄杠听确离昵并游里后划几种松卷折云准喂]/u;
  for (const [key, text] of Object.entries(DICTS['zh-Hant'])) {
    // A language is named in its own writing.
    if (key.startsWith('lang.')) continue;
    const wrong = [...text].filter((one) => /\p{Script=Han}/u.test(one) && (!traditional.has(one) || lookalikes.test(one)));
    assert.deepEqual(wrong, [], `${key}: ${text}`);
  }
});

test('each language keeps to its own quotation marks', () => {
  const wrong: Record<(typeof LANGS)[number], RegExp> = { en: /['"]/, 'zh-Hans': /[「」『』'"]/, 'zh-Hant': /[“”‘’'"]/ };
  for (const lang of LANGS) for (const [key, text] of Object.entries(DICTS[lang])) assert.ok(!wrong[lang].test(text), `${lang} ${key}: ${text}`);
});

test('nothing is said in three languages that no screen shows', () => {
  const pages: string[] = [];
  const read = (folder: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) read(path);
      else if (/\.tsx?$/.test(entry.name) && !/\.test\.|^i18n|\.d\.ts$/.test(entry.name)) pages.push(readFileSync(path, 'utf8'));
    }
  };
  read(import.meta.dirname);
  const source = pages.join('\n');
  // `err.${code}` and the like: whatever begins like this is taken as shown.
  const families = [...source.matchAll(/`([a-z][\w.]*\.)\$\{/gi)].map((match) => match[1]!);
  const unused = Object.keys(DICTS.en).filter((key) => !source.includes(`'${key}'`) && !families.some((family) => key.startsWith(family)));
  assert.deepEqual(unused, []);
});

test('entries use the same placeholders in every language', () => {
  const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
  for (const [key, english] of Object.entries(DICTS.en)) {
    for (const lang of LANGS) assert.deepEqual(placeholders(DICTS[lang][key]!), placeholders(english), `${lang} ${key}`);
  }
});

test('no entry uses gambling vocabulary', () => {
  const banned = /\b(bets?|betting|wagers?|jackpot|cash|casino|gambl\w*)\b|下注|奖金|獎金|现金|現金|赌|賭/i;
  for (const lang of LANGS) {
    for (const [key, text] of Object.entries(DICTS[lang])) assert.ok(!banned.test(text), `${lang} ${key}: "${text}"`);
  }
});

test('the language follows the device, with Traditional Chinese for Taiwan, Hong Kong and Macau', () => {
  assert.equal(detectLang(['zh-TW']), 'zh-Hant');
  assert.equal(detectLang(['zh-HK']), 'zh-Hant');
  assert.equal(detectLang(['zh-MO']), 'zh-Hant');
  assert.equal(detectLang(['zh-Hant-SG']), 'zh-Hant');
  assert.equal(detectLang(['zh-CN']), 'zh-Hans');
  assert.equal(detectLang(['zh-SG']), 'zh-Hans');
  assert.equal(detectLang(['zh']), 'zh-Hans');
  assert.equal(detectLang(['en-SG']), 'en');
});

test('unsupported languages fall through to the next preference, then English', () => {
  assert.equal(detectLang(['ms-MY']), 'en');
  assert.equal(detectLang(['ms-MY', 'zh-CN', 'en']), 'zh-Hans');
  assert.equal(detectLang([]), 'en');
});

test('translate fills in placeholders', () => {
  assert.equal(translate('en', 'lobby.chips', { n: 1000 }), '1000 chips');
  assert.equal(translate('zh-Hans', 'room.bot', { n: 2 }), '机器人 2');
});

test('translate falls back to the key for an unknown entry', () => {
  assert.equal(translate('en', 'no.such.key'), 'no.such.key');
});
