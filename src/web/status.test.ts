import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, DEFAULT_RULES, parseCards, sortCards } from '../engine/index.ts';
import type { GameView, RoomView, SeatView } from '../shared/protocol.ts';
import { DICTS, LANGS } from './i18n.ts';
import { playsAlone, shorten, statusLine } from './status.ts';

function view(hand: string, overrides: Partial<GameView> = {}): GameView {
  const cards = sortCards(parseCards(hand));
  return {
    seq: 10, yourSeat: 0, hand: cards, counts: [cards.length, 5, 5, 5], turn: 0, lastPlay: null,
    passed: [false, false, false, false], isOpening: false, deadline: 0, serverNow: 0, deckCommit: 'game-1',
    ...overrides,
  };
}
const played = (seat: number, text: string) => {
  const combo = classify(parseCards(text), DEFAULT_RULES)!;
  return { seat, cards: combo.cards, type: combo.type };
};
const line = (game: GameView, picked = '') => statusLine(game, DEFAULT_RULES, parseCards(picked));

test('on their turn the player is told what is wanted: to open, to lead, to beat a hand', () => {
  assert.deepEqual(line(view('3d 9d', { isOpening: true })), { key: 'table.opening', tone: 'act' });
  assert.deepEqual(line(view('4d 9d')), { key: 'table.yourLead', tone: 'act' });
  assert.deepEqual(line(view('4d 9d 9s', { lastPlay: played(2, '8d 8s') })), { key: 'table.beat', combo: 'pair', tone: 'act' });
});

test('a player who cannot beat the table is told to pass', () => {
  assert.deepEqual(line(view('4d 5d', { lastPlay: played(2, '8d') })), { key: 'table.noPlay', tone: 'act' });
});

test('once cards are picked the line is about those cards', () => {
  const game = view('4d 4s 9d 9s', { lastPlay: played(2, '8d 8s') });
  assert.deepEqual(line(game, '9d 9s'), { key: 'table.ready', combo: 'pair', tone: 'ready' });
  assert.deepEqual(line(game, '9d'), { key: 'table.bad.wrong_count', n: 2, tone: 'bad' });
  assert.deepEqual(line(game, '4d 4s'), { key: 'table.bad.not_higher', tone: 'bad' });
  assert.deepEqual(line(view('4d 9d'), '4d 9d'), { key: 'table.bad.invalid_combo', tone: 'bad' });
  assert.deepEqual(line(view('3d 9d', { isOpening: true }), '9d'), { key: 'table.bad.must_include_3d', tone: 'bad' });
});

test('while others play it says who everyone is waiting for, whatever is picked', () => {
  assert.deepEqual(line(view('4d 9d', { turn: 2 }), '4d'), { key: 'table.leads', seat: 2, tone: 'quiet' });
  assert.deepEqual(line(view('4d 9d', { turn: 2, lastPlay: played(1, '8d') })), { key: 'table.waiting', seat: 2, tone: 'quiet' });
});

// The turn stays with whoever played last, so a finished game used to read as "nothing beats this, press Pass".
test('when someone plays their last card, that is the news', () => {
  assert.deepEqual(line(view('', { lastPlay: played(0, '8d'), turn: 0 })), { key: 'table.youOut', tone: 'act' });
  assert.deepEqual(line(view('4d', { counts: [1, 0, 5, 5], lastPlay: played(1, '8d'), turn: 1 })), { key: 'table.out', seat: 1, tone: 'quiet' });
});

test('every line has wording in every language', () => {
  const keys = ['opening', 'yourLead', 'beat', 'noPlay', 'ready', 'waiting', 'leads', 'youOut', 'out', 'bad.wrong_count', 'bad.not_higher', 'bad.invalid_combo', 'bad.must_include_3d'];
  for (const lang of LANGS) for (const key of keys) assert.ok(DICTS[lang][`table.${key}`], `${lang} table.${key}`);
});

test('a long name is cut to what fits beside the other words, counting Chinese characters as double width', () => {
  assert.equal(shorten('小美'), '小美');
  assert.equal(shorten('Bartholomew'), 'Bartholomew');
  assert.equal(shorten('一二三四五六七八九十甲乙丙丁戊己'), '一二三四五六…');
  assert.equal(shorten('Bartholomew Longs'), 'Bartholomew L…');
});

test('somebody who plays with bots only gets the fee back on leaving, and is told so', () => {
  const room = (...kinds: SeatView['kind'][]) => ({ yourSeat: 1, seats: kinds.map((kind) => ({ kind })) }) as unknown as RoomView;
  assert.equal(playsAlone(room('bot', 'human', 'bot', 'bot')), true);
  assert.equal(playsAlone(room('bot', 'human', 'human', 'bot')), false);
  for (const lang of LANGS) assert.notEqual(DICTS[lang]['play.leaveAlone'], DICTS[lang]['play.leaveWarn']);
});
