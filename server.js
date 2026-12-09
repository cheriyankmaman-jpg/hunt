'use strict';

const http = require('http');
const path = require('path');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const { RoomStore, GameError } = require('./lib/game');

const PORT = Number(process.env.PORT) || 3000;
// Set PUBLIC_URL (e.g. https://hunt.example.com) so QR codes point at the public address.
const PUBLIC_URL = process.env.PUBLIC_URL ? process.env.PUBLIC_URL.replace(/\/$/, '') : null;

const app = express();
app.use(express.json({ limit: '200kb' }));
app.use(express.static(path.join(__dirname, 'public')));

const server = http.createServer(app);
const io = new Server(server);
const store = new RoomStore();

function baseUrl(req) {
  return PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
}

function handleError(res, err) {
  if (err instanceof GameError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  return res.status(500).json({ error: 'Something went wrong' });
}

async function joinInfo(req, code) {
  const joinUrl = `${baseUrl(req)}/?join=${code}`;
  const qr = await QRCode.toDataURL(joinUrl, { margin: 2, width: 320 });
  return { joinUrl, qr };
}

app.post('/api/rooms', async (req, res) => {
  try {
    const room = store.create(req.body?.levels);
    res.status(201).json({ code: room.code, hostToken: room.hostToken });
  } catch (err) {
    handleError(res, err);
  }
});

app.get('/api/rooms/:code', (req, res) => {
  try {
    const room = store.get(req.params.code);
    res.json({ code: room.code, status: room.status, playerCount: room.players.size });
  } catch (err) {
    handleError(res, err);
  }
});

/** The join link and its QR code. Anyone with the room code may join, so this is public. */
app.get('/api/rooms/:code/join', async (req, res) => {
  try {
    const room = store.get(req.params.code);
    res.json(await joinInfo(req, room.code));
  } catch (err) {
    handleError(res, err);
  }
});

// Rooms are kept in memory, so they are dropped after 12 hours to keep memory bounded.
const ROOM_TTL_MS = 12 * 60 * 60 * 1000;
setInterval(() => {
  const cutoff = Date.now() - ROOM_TTL_MS;
  for (const [code, room] of store.rooms) {
    if (room.createdAt < cutoff) store.rooms.delete(code);
  }
}, 10 * 60 * 1000).unref();

/** Sends every connected player their own view and the host the full dashboard. */
function broadcast(room) {
  for (const player of room.players.values()) {
    if (player.socketId) io.to(player.socketId).emit('player:state', store.playerView(room, player));
  }
  io.to(`host:${room.code}`).emit('host:state', store.hostView(room));
}

/** Runs a socket handler and always answers through the ack callback. */
function safe(ack, fn) {
  try {
    const result = fn();
    if (typeof ack === 'function') ack({ ok: true, ...result });
  } catch (err) {
    if (!(err instanceof GameError)) console.error(err);
    if (typeof ack === 'function') ack({ ok: false, error: err instanceof GameError ? err.message : 'Something went wrong' });
  }
}

io.on('connection', (socket) => {
  socket.on('host:join', ({ code, hostToken } = {}, ack) =>
    safe(ack, () => {
      const room = store.get(code);
      store.assertHost(room, hostToken);
      socket.join(`host:${room.code}`);
      return { state: store.hostView(room) };
    }),
  );

  socket.on('host:start', ({ code, hostToken } = {}, ack) =>
    safe(ack, () => {
      const room = store.start(store.get(code), hostToken);
      broadcast(room);
      return { state: store.hostView(room) };
    }),
  );

  socket.on('host:end', ({ code, hostToken } = {}, ack) =>
    safe(ack, () => {
      const room = store.end(store.get(code), hostToken);
      broadcast(room);
      return { state: store.hostView(room) };
    }),
  );

  socket.on('player:join', ({ code, name, playerId } = {}, ack) =>
    safe(ack, () => {
      const room = store.get(code);
      const player = store.join(room, name, playerId);
      player.socketId = socket.id;
      socket.join(room.code);
      broadcast(room);
      return { playerId: player.id, state: store.playerView(room, player) };
    }),
  );

  socket.on('player:answer', ({ code, playerId, guess } = {}, ack) =>
    safe(ack, () => {
      const room = store.get(code);
      const result = store.submit(room, playerId, guess);
      broadcast(room);
      return { result, state: store.playerView(room, room.players.get(playerId)) };
    }),
  );

  socket.on('disconnect', () => {
    for (const room of store.rooms.values()) {
      for (const player of room.players.values()) {
        if (player.socketId === socket.id) player.socketId = null;
      }
    }
  });
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Hunt server running on http://localhost:${PORT}`);
  });
}

module.exports = { app, server, io, store };
