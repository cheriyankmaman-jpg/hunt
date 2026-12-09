'use strict';

const crypto = require('crypto');

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L
const CODE_LENGTH = 6;
const MAX_LEVELS = 50;
const MAX_TEXT = 300;
const MAX_NAME = 20;

class GameError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** Lower-cases, strips accents and punctuation so "  Río-Bravo! " matches "rio bravo". */
function normalize(text) {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** A level's answer may list alternatives separated by "|", e.g. "Taj Mahal|Taj". */
function isCorrectGuess(level, guess) {
  const given = normalize(guess);
  if (!given) return false;
  return level.answer
    .split('|')
    .map(normalize)
    .filter(Boolean)
    .includes(given);
}

function cleanText(value, field, max) {
  if (typeof value !== 'string') throw new GameError(`${field} must be text`);
  const text = value.trim();
  if (!text) throw new GameError(`${field} cannot be empty`);
  if (text.length > max) throw new GameError(`${field} must be at most ${max} characters`);
  return text;
}

function validateLevels(levels) {
  if (!Array.isArray(levels) || levels.length === 0) {
    throw new GameError('Add at least one clue before creating the room');
  }
  if (levels.length > MAX_LEVELS) {
    throw new GameError(`A hunt can have at most ${MAX_LEVELS} clues`);
  }
  return levels.map((level, i) => {
    const n = i + 1;
    const clue = cleanText(level?.clue, `Clue ${n}`, MAX_TEXT);
    const answer = cleanText(level?.answer, `Answer ${n}`, MAX_TEXT);
    if (!normalize(answer)) throw new GameError(`Answer ${n} must contain letters or numbers`);
    return { clue, answer };
  });
}

class RoomStore {
  constructor() {
    this.rooms = new Map();
  }

  generateCode() {
    for (let attempt = 0; attempt < 100; attempt++) {
      let code = '';
      const bytes = crypto.randomBytes(CODE_LENGTH);
      for (let i = 0; i < CODE_LENGTH; i++) code += CODE_CHARS[bytes[i] % CODE_CHARS.length];
      if (!this.rooms.has(code)) return code;
    }
    throw new GameError('Could not create a room code, please try again', 503);
  }

  /** Creates a room in the lobby state. The host's secret token is returned once, here. */
  create(levels) {
    const code = this.generateCode();
    const room = {
      code,
      hostToken: crypto.randomUUID(),
      levels: validateLevels(levels),
      status: 'lobby', // lobby -> live -> ended
      players: new Map(),
      finishCount: 0,
      createdAt: Date.now(),
      startedAt: null,
    };
    this.rooms.set(code, room);
    return room;
  }

  get(code) {
    const room = this.rooms.get(String(code ?? '').toUpperCase());
    if (!room) throw new GameError('No room with that code', 404);
    return room;
  }

  assertHost(room, hostToken) {
    if (!hostToken || hostToken !== room.hostToken) throw new GameError('Only the host can do that', 403);
  }

  /** Adds a player, or reattaches an existing player (e.g. after a page reload). */
  join(room, name, playerId = null) {
    if (playerId && room.players.has(playerId)) return room.players.get(playerId);
    if (room.status === 'ended') throw new GameError('This hunt has already ended', 409);
    const cleanName = cleanText(name, 'Name', MAX_NAME);
    const player = {
      id: crypto.randomUUID(),
      name: cleanName,
      levelIndex: 0, // index of the clue the player is currently solving
      solved: [], // { clue, answer, at }
      finishedAt: null,
      finishPosition: null,
      socketId: null,
      joinedAt: Date.now(),
    };
    room.players.set(player.id, player);
    return player;
  }

  start(room, hostToken) {
    this.assertHost(room, hostToken);
    if (room.status !== 'lobby') throw new GameError('The hunt has already started', 409);
    room.status = 'live';
    room.startedAt = Date.now();
    return room;
  }

  end(room, hostToken) {
    this.assertHost(room, hostToken);
    room.status = 'ended';
    return room;
  }

  /**
   * Checks a player's guess for their current clue.
   * Returns { correct, answer?, finished }. On a correct guess the answer is revealed
   * and the player advances to the next clue.
   */
  submit(room, playerId, guess) {
    const player = room.players.get(playerId);
    if (!player) throw new GameError('Unknown player, please rejoin the hunt', 404);
    if (room.status !== 'live') throw new GameError('The hunt is not running', 409);
    if (player.finishedAt) throw new GameError('You have already finished', 409);

    const level = room.levels[player.levelIndex];
    if (!isCorrectGuess(level, guess)) return { correct: false, finished: false };

    const now = Date.now();
    const revealed = level.answer.split('|')[0].trim();
    player.solved.push({ clue: level.clue, answer: revealed, at: now });
    player.levelIndex += 1;

    if (player.levelIndex >= room.levels.length) {
      room.finishCount += 1;
      player.finishedAt = now;
      player.finishPosition = room.finishCount;
      return { correct: true, answer: revealed, finished: true };
    }
    return { correct: true, answer: revealed, finished: false };
  }

  /** What one player is allowed to see: only the clue they are on, never the answers. */
  playerView(room, player) {
    const finished = Boolean(player.finishedAt);
    const clue = room.status === 'live' && !finished ? room.levels[player.levelIndex].clue : null;
    return {
      playerId: player.id,
      name: player.name,
      roomStatus: room.status,
      total: room.levels.length,
      currentLevel: finished ? room.levels.length : player.levelIndex + 1,
      clue,
      finished,
      finishPosition: player.finishPosition,
      solved: player.solved.map(({ clue: c, answer, at }) => ({ clue: c, answer, at })),
    };
  }

  /** Players ranked: finishers by finish order, then the rest by progress. */
  leaderboard(room) {
    return [...room.players.values()]
      .sort((a, b) => {
        if (a.finishedAt && b.finishedAt) return a.finishedAt - b.finishedAt;
        if (a.finishedAt) return -1;
        if (b.finishedAt) return 1;
        if (b.levelIndex !== a.levelIndex) return b.levelIndex - a.levelIndex;
        return a.joinedAt - b.joinedAt;
      })
      .map((p) => ({
        name: p.name,
        solved: p.solved.length,
        total: room.levels.length,
        finished: Boolean(p.finishedAt),
        finishPosition: p.finishPosition,
      }));
  }

  /** What the host sees: progress and the answer key, which players never receive. */
  hostView(room) {
    return {
      code: room.code,
      status: room.status,
      total: room.levels.length,
      levels: room.levels.map((l, i) => ({ n: i + 1, clue: l.clue, answer: l.answer })),
      leaderboard: this.leaderboard(room),
      playerCount: room.players.size,
    };
  }
}

module.exports = { RoomStore, GameError, normalize, isCorrectGuess, validateLevels, MAX_LEVELS };
