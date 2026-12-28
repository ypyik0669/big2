import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAMES } from '../games/index.ts';
import type { GameId } from '../games/game.ts';
import { cardsFrom, GAME_CARDS, optionRows, optionsOf, rulesLine, usualOf } from './game-options.ts';
import { DICTS, LANGS, translate } from './i18n.ts';

test('the lobby offers exactly the games that can be played', () => {
  assert.deepEqual(GAME_CARDS.map(({ id }) => id).sort(), ['big2', ...Object.keys(GAMES)].sort());
  for (const { id, people, fillTo } of GAME_CARDS)
    if (id !== 'big2') assert.deepEqual([...people, fillTo], [GAMES[id]!.seats.min, GAMES[id]!.seats.max, GAMES[id]!.seats.fillTo], id);
});

test('what is offered as usual is what the server takes as usual, and every other choice arrives there as it was made', () => {
  for (const [id, game] of Object.entries(GAMES)) {
    const usual = game.readOptions(undefined) as Record<string, unknown>;
    const mine = optionsOf(id as GameId, usualOf(id as GameId)) as Record<string, unknown>;
    for (const [key, value] of Object.entries(mine)) assert.equal(value, usual[key], `${id} ${key}`);
    for (const row of optionRows(id as GameId))
      for (const { value } of row.choices) assert.equal((game.readOptions({ ...mine, [row.key]: value }) as Record<string, unknown>)[row.key], value, `${id} ${row.key} ${value}`);
  }
});

test('Big 2 gets its options the way it always has', () => {
  assert.deepEqual(optionsOf('big2', usualOf('big2')), { timerSec: 30, rules: { flushCompare: 'suit', passRule: 'reenter' } });
});

test('the rules of a table fit in one line, in every language', () => {
  const t = (key: string, params?: Record<string, string | number>) => translate('zh-Hans', key, params);
  assert.equal(rulesLine(t, 'big2', { timerSec: 30, rules: { flushCompare: 'suit', passRule: 'reenter' } }), '每次 30 秒 / 同花先比花色 / 过了还能再出');
  assert.equal(rulesLine(t, 'gate', { pairs: 'call', seconds: 15 }), '对子猜大小 / 每次 15 秒');
  assert.equal(rulesLine(t, 'my3', GAMES.my3!.readOptions({})), '4 局 / 5 番起胡 / 放炮付双份 / 要包牌 / 每次 25 秒');
  for (const { id } of GAME_CARDS)
    for (const row of optionRows(id))
      for (const lang of LANGS) for (const { text, alone } of row.choices) for (const key of [text, alone ?? text]) assert.ok(DICTS[lang][key], `${lang} ${key}`);
});

test('a choice that says little without its question is spelt out in the line of rules', () => {
  const t = (key: string, params?: Record<string, string | number>) => translate('en', key, params);
  assert.equal(rulesLine(t, 'niuniu', GAMES.niuniu!.readOptions({})), '3 and 6 swap / Special hands count / 15 s a turn');
  assert.equal(rulesLine(t, 'fishprawn', { misses: 'free', seconds: 10 }), 'A miss costs nothing / 10 s a turn');
  assert.equal(rulesLine(t, 'big2', { timerSec: 20, rules: { flushCompare: 'rank', passRule: 'locked' } }), '20 s a turn / Flush: top card first / Pass = out for the trick');
  // In the sheet the question stands above the choices, so they stay short there.
  assert.deepEqual(optionRows('fishprawn')[0]!.choices.map(({ text }) => t(text)), ['Costs 1', 'Costs nothing']);
});

test('the game that was played last stands first in the lobby, and the others keep their order', () => {
  const ids = (last: string | null) => cardsFrom(last).map(({ id }) => id);
  const usual = GAME_CARDS.map(({ id }) => id);
  assert.deepEqual(ids('poker'), ['poker', ...usual.filter((id) => id !== 'poker')]);
  assert.deepEqual(ids(usual[0]!), usual);
  // Nothing played yet, or a game this page no longer has.
  assert.deepEqual(ids(null), usual);
  assert.deepEqual(ids('snap'), usual);
});
