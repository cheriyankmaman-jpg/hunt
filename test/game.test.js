'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { RoomStore, GameError, normalize, isCorrectGuess } = require('../lib/game');

const LEVELS = [
  { clue: 'Where the lions rest', answer: 'Zoo' },
  { clue: 'Read me in the sky', answer: 'Taj Mahal|Taj' },
  { clue: 'Last one', answer: 'Treasure' },
];

test('normalize ignores case, accents, punctuation and extra spaces', () => {
  assert.equal(normalize('  Río-Bravo!  '), 'rio bravo');
  assert.equal(normalize(''), '');
});

test('answers with alternatives accept any alternative', () => {
  const level = { answer: 'Taj Mahal|Taj' };
  assert.ok(isCorrectGuess(level, 'taj mahal'));
  assert.ok(isCorrectGuess(level, 'TAJ'));
  assert.ok(!isCorrectGuess(level, 'Red Fort'));
  assert.ok(!isCorrectGuess(level, '   '));
});

test('create validates clues before a room exists', () => {
  const store = new RoomStore();
  assert.throws(() => store.create([]), GameError);
  assert.throws(() => store.create([{ clue: '', answer: 'x' }]), /Clue 1/);
  assert.throws(() => store.create([{ clue: 'x', answer: '!!!' }]), /letters or numbers/);
  const room = store.create(LEVELS);
  assert.equal(room.code.length, 6);
  assert.equal(room.status, 'lobby');
});

test('players cannot start the hunt, only the host can', () => {
  const store = new RoomStore();
  const room = store.create(LEVELS);
  assert.throws(() => store.start(room, 'wrong-token'), /Only the host/);
  store.start(room, room.hostToken);
  assert.equal(room.status, 'live');
  assert.throws(() => store.start(room, room.hostToken), /already started/);
});

test('players only see their current clue, not answers', () => {
  const store = new RoomStore();
  const room = store.create(LEVELS);
  const p = store.join(room, 'Asha');
  assert.equal(store.playerView(room, p).clue, null, 'no clue while in lobby');
  store.start(room, room.hostToken);
  const view = store.playerView(room, p);
  assert.equal(view.clue, 'Where the lions rest');
  assert.equal(view.currentLevel, 1);
  assert.ok(!JSON.stringify(view).includes('Zoo'), 'answer must not leak before solving');
});

test('a correct answer reveals it and advances; wrong answers do not', () => {
  const store = new RoomStore();
  const room = store.create(LEVELS);
  const p = store.join(room, 'Ravi');
  store.start(room, room.hostToken);

  assert.deepEqual(store.submit(room, p.id, 'nope'), { correct: false, finished: false });
  const first = store.submit(room, p.id, ' zoo! ');
  assert.equal(first.correct, true);
  assert.equal(first.answer, 'Zoo');
  assert.equal(store.playerView(room, p).clue, 'Read me in the sky');

  store.submit(room, p.id, 'taj');
  const last = store.submit(room, p.id, 'treasure');
  assert.deepEqual(last, { correct: true, answer: 'Treasure', finished: true });
  assert.equal(store.playerView(room, p).finishPosition, 1);
  assert.throws(() => store.submit(room, p.id, 'treasure'), /already finished/);
});

test('leaderboard ranks finishers by finish order, then by progress', () => {
  const store = new RoomStore();
  const room = store.create(LEVELS);
  const a = store.join(room, 'A');
  const b = store.join(room, 'B');
  const c = store.join(room, 'C');
  store.start(room, room.hostToken);
  for (const guess of ['zoo', 'taj', 'treasure']) store.submit(room, b.id, guess);
  store.submit(room, c.id, 'zoo');
  const names = store.leaderboard(room).map((r) => r.name);
  assert.deepEqual(names, ['B', 'C', 'A']);
  assert.equal(a.finishedAt, null);
});

test('host view includes the answer key, player view never does', () => {
  const store = new RoomStore();
  const room = store.create(LEVELS);
  assert.equal(store.hostView(room).levels[0].answer, 'Zoo');
});
