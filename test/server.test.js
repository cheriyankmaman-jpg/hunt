'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { io: connect } = require('socket.io-client');
const { server, io, store } = require('../server');


let base;
test.before(() => new Promise((resolve) => server.listen(0, () => {
  base = `http://localhost:${server.address().port}`;
  resolve();
})));
test.after(() => new Promise((resolve) => io.close(resolve)));

function emit(socket, event, payload) {
  return new Promise((resolve) => socket.emit(event, payload, resolve));
}

function open() {
  return new Promise((resolve) => {
    const s = connect(base, { transports: ['websocket'], forceNew: true });
    s.on('connect', () => resolve(s));
  });
}

test('host creates a room, players join by code, and the hunt runs end to end', async () => {
  const createRes = await fetch(`${base}/api/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ levels: [
      { clue: 'First clue', answer: 'Alpha' },
      { clue: 'Second clue', answer: 'Beta' },
    ] }),
  });
  assert.equal(createRes.status, 201);
  const { code, hostToken } = await createRes.json();

  const joinInfo = await (await fetch(`${base}/api/rooms/${code}/join`)).json();
  assert.match(joinInfo.joinUrl, new RegExp(`/\\?join=${code}$`));
  assert.match(joinInfo.qr, /^data:image\/png;base64,/);

  const host = await open();
  const player = await open();

  const hostJoin = await emit(host, 'host:join', { code, hostToken });
  assert.equal(hostJoin.ok, true);
  assert.equal(hostJoin.state.levels[0].answer, 'Alpha', 'host sees answer key');

  const joined = await emit(player, 'player:join', { code, name: 'Mia' });
  assert.equal(joined.ok, true);
  assert.equal(joined.state.clue, null, 'no clue before the host starts');
  const { playerId } = joined;

  const early = await emit(player, 'player:answer', { code, playerId, guess: 'Alpha' });
  assert.equal(early.ok, false, 'cannot answer before start');

  const started = await emit(host, 'host:start', { code, hostToken });
  assert.equal(started.ok, true);
  assert.equal(started.state.status, 'live');

  const wrongToken = await emit(host, 'host:start', { code, hostToken: 'nope' });
  assert.equal(wrongToken.ok, false);

  const wrong = await emit(player, 'player:answer', { code, playerId, guess: 'Gamma' });
  assert.equal(wrong.result.correct, false);

  const right = await emit(player, 'player:answer', { code, playerId, guess: 'alpha' });
  assert.equal(right.result.correct, true);
  assert.equal(right.result.answer, 'Alpha');
  assert.equal(right.state.clue, 'Second clue');

  const finish = await emit(player, 'player:answer', { code, playerId, guess: 'Beta' });
  assert.equal(finish.result.finished, true);
  assert.equal(finish.state.finishPosition, 1);

  const returning = await open();
  const rejoin = await emit(returning, 'player:join', { code, name: 'Mia', playerId });
  assert.equal(rejoin.playerId, playerId, 'rejoining restores the same player');
  assert.equal(rejoin.state.finished, true);

  const roomInfo = await (await fetch(`${base}/api/rooms/${code}`)).json();
  assert.equal(roomInfo.status, 'live');
  assert.equal(roomInfo.playerCount, 1);

  host.close();
  player.close();
  returning.close();
  store.rooms.delete(code);
});

test('unknown rooms and bad input are rejected with clear messages', async () => {
  const missing = await fetch(`${base}/api/rooms/ZZZZZZ`);
  assert.equal(missing.status, 404);

  const bad = await fetch(`${base}/api/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ levels: [] }),
  });
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error, /at least one clue/);
});
