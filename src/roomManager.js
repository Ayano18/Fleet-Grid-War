// In-memory rooms and the game's state machine:
//   WAITING -> PLACEMENT -> BATTLE -> FINISHED -> (rematch) PLACEMENT
//
// Emits events instead of touching sockets, so it can be tested on its own:
//   state(room)              connection(room, player)   shot(room, shot)
//   fleet(player, fleet)     over(room)                 closed(room)
//   replaced(socketId)
import { EventEmitter } from 'node:events';
import { randomInt, randomUUID } from 'node:crypto';
import * as config from './config.js';
import {
  createDefenderState, fail, generateRandomFleet, isSunk, resolveShot, revealShip, validateFleet,
} from './gameLogic.js';
import { BOT_DIFFICULTIES, BotAI } from './botAI.js';

const NOT_IN_ROOM = fail('NOT_IN_ROOM', 'You are not in a room.');
const ownShip = ({ id, name, length, row, col, orientation }) => ({ id, name, length, row, col, orientation });

export function cleanName(name) {
  const text = typeof name === 'string' ? name.replace(/[\p{C}\s]+/gu, ' ').trim() : '';
  return [...text].slice(0, config.NAME_MAX_LENGTH).join('') || 'Player';
}

export class RoomManager extends EventEmitter {
  #sweeper;

  constructor({
    graceMs = config.RECONNECT_GRACE_MS,
    idleTtlMs = config.IDLE_ROOM_TTL_MS,
    finishedTtlMs = config.FINISHED_ROOM_TTL_MS,
    sweepMs = config.SWEEP_INTERVAL_MS,
    maxRooms = config.MAX_ROOMS,
    botDelay = () => randomInt(config.BOT_DELAY_MIN_MS, config.BOT_DELAY_MAX_MS + 1),
    rng = Math.random,
  } = {}) {
    super();
    Object.assign(this, { graceMs, idleTtlMs, finishedTtlMs, maxRooms, botDelay, rng });
    this.rooms = new Map(); // room code -> room
    this.sockets = new Map(); // socket id -> { room, player }
    this.#sweeper = setInterval(() => this.sweep(), sweepMs).unref();
  }

  // --- Joining and leaving -------------------------------------------------

  createRoom({ socketId, playerName }) {
    const refusal = this.#refuseNewRoom(socketId);
    if (refusal) return refusal;
    const room = this.#newRoom();
    const player = this.#addHuman(room, socketId, playerName);
    this.emit('state', room);
    return this.#seat(room, player);
  }

  createBotRoom({ socketId, playerName, difficulty }) {
    const refusal = this.#refuseNewRoom(socketId);
    if (refusal) return refusal;
    if (!BOT_DIFFICULTIES.includes(difficulty)) return fail('BAD_DIFFICULTY', 'Pick a bot difficulty.');
    const room = this.#newRoom();
    room.difficulty = difficulty;
    const player = this.#addHuman(room, socketId, playerName);
    room.players.push(this.#newPlayer({ name: 'Bot', isBot: true }));
    this.#startPlacement(room);
    this.emit('state', room);
    return this.#seat(room, player);
  }

  joinRoom({ socketId, roomCode, playerName }) {
    if (this.sockets.has(socketId)) return fail('ALREADY_IN_ROOM', 'You are already in a room.');
    const room = this.#findRoom(roomCode);
    if (!room) return fail('ROOM_NOT_FOUND', 'No room has that code.');
    if (room.phase !== 'WAITING' || room.players.length !== 1) return fail('ROOM_FULL', 'That room is full.');
    const player = this.#addHuman(room, socketId, playerName);
    this.#startPlacement(room);
    this.#touch(room);
    this.emit('state', room);
    return this.#seat(room, player);
  }

  /** Puts a player back in their seat after a refresh or a dropped connection. */
  rejoin({ socketId, roomCode, playerToken }) {
    if (this.sockets.has(socketId)) return fail('ALREADY_IN_ROOM', 'You are already in a room.');
    const room = this.#findRoom(roomCode);
    const player = typeof playerToken === 'string'
      && room?.players.find((p) => p.token === playerToken && !p.left);
    if (!player) return fail('REJOIN_FAILED', 'That game is no longer available.');

    if (player.socketId) {
      this.sockets.delete(player.socketId);
      this.emit('replaced', player.socketId);
    }
    this.#clearGrace(player);
    player.socketId = socketId;
    this.sockets.set(socketId, { room, player });
    this.#touch(room);
    this.emit('connection', room, player);
    if (player.defence) this.emit('fleet', player, this.#lockedFleet(player));
    if (room.phase === 'FINISHED') this.emit('over', room, player);
    this.emit('state', room);
    return this.#seat(room, player);
  }

  /** A deliberate exit. During a battle this forfeits at once. */
  leave(socketId) {
    const session = this.sockets.get(socketId);
    if (!session) return NOT_IN_ROOM;
    this.#removePlayer(session.room, session.player, 'forfeit');
    return { ok: true };
  }

  /** Connection lost. The seat is held until the grace period runs out. */
  disconnect(socketId) {
    const session = this.sockets.get(socketId);
    if (!session) return; // never joined, or already replaced by a newer socket
    const { room, player } = session;
    this.sockets.delete(socketId);
    player.socketId = null;
    player.graceEndsAt = Date.now() + this.graceMs;
    player.graceTimer = setTimeout(() => this.#removePlayer(room, player, 'disconnect'), this.graceMs);
    this.emit('connection', room, player);
    this.emit('state', room);
  }

  // --- Playing -------------------------------------------------------------

  /** Suggests a layout. Nothing is locked in until submitFleet. */
  randomizeFleet(socketId) {
    const session = this.sockets.get(socketId);
    const refusal = this.#refusePlacement(session);
    if (refusal) return refusal;
    this.emit('fleet', session.player, { ships: generateRandomFleet(this.rng).map(ownShip), ready: false });
    return { ok: true };
  }

  submitFleet(socketId, ships) {
    const session = this.sockets.get(socketId);
    const refusal = this.#refusePlacement(session);
    if (refusal) return refusal;
    const fleet = validateFleet(ships);
    if (!fleet.ok) return fleet;

    const { room, player } = session;
    player.defence = createDefenderState(fleet.ships);
    this.#touch(room);
    this.emit('fleet', player, this.#lockedFleet(player));
    if (room.players.every((p) => p.defence)) {
      room.phase = 'BATTLE';
      room.turn = this.rng() < 0.5 ? 0 : 1;
      this.#scheduleBot(room);
    }
    this.emit('state', room);
    return { ok: true };
  }

  fire(socketId, row, col) {
    const session = this.sockets.get(socketId);
    if (!session) return NOT_IN_ROOM;
    const { room, player } = session;
    if (room.phase !== 'BATTLE') return fail('WRONG_PHASE', 'There is no battle in progress.');
    if (room.players[room.turn] !== player) return fail('NOT_YOUR_TURN', 'Wait for your turn.');
    this.#touch(room);
    return this.#shoot(room, player, row, col);
  }

  requestRematch(socketId) {
    const session = this.sockets.get(socketId);
    if (!session) return NOT_IN_ROOM;
    const { room, player } = session;
    if (room.phase !== 'FINISHED') return fail('WRONG_PHASE', 'The game is not over yet.');
    if (this.opponentOf(room, player).left) return fail('OPPONENT_LEFT', 'Your opponent has left.');
    player.rematch = true;
    this.#touch(room);
    if (room.players.every((p) => p.rematch || p.isBot)) this.#startPlacement(room);
    this.emit('state', room);
    return { ok: true };
  }

  // --- Views ---------------------------------------------------------------

  /** Who is on this socket, or undefined. Counts as activity in the room. */
  activeSession(socketId) {
    const session = this.sockets.get(socketId);
    if (session) this.#touch(session.room);
    return session;
  }

  opponentOf(room, player) {
    return room.players.find((p) => p !== player) ?? null;
  }

  /**
   * The public state of a room. It holds nothing that either player may not
   * see, so it is the same for both apart from `youId`.
   */
  snapshot(room, viewer) {
    return {
      roomCode: room.code,
      phase: room.phase,
      youId: viewer.id,
      gridSize: config.GRID_SIZE,
      fleet: config.FLEET,
      difficulty: room.difficulty,
      currentTurnId: room.phase === 'BATTLE' ? room.players[room.turn].id : null,
      winnerId: room.winnerId,
      players: room.players.map((player) => {
        const { ships, shots } = player.defence ?? { ships: [], shots: new Map() };
        return {
          id: player.id,
          name: player.name,
          isBot: player.isBot,
          left: player.left,
          ...this.connectionOf(player),
          ready: Boolean(player.defence),
          rematchRequested: player.rematch,
          shipsRemaining: player.defence ? ships.filter((s) => !isSunk(s)).length : config.FLEET.length,
          sunkShips: ships.filter(isSunk).map(revealShip),
          shotsReceived: [...shots.values()],
        };
      }),
    };
  }

  /** `reconnectDeadlineMs` is time left, not a clock time, so clocks need not agree. */
  connectionOf(player) {
    return {
      connected: player.isBot || Boolean(player.socketId),
      reconnectDeadlineMs: player.graceEndsAt ? Math.max(0, player.graceEndsAt - Date.now()) : null,
    };
  }

  /** What `player` is told when the game ends. The only full reveal there is. */
  gameOver(room, player) {
    return {
      winnerId: room.winnerId,
      reason: room.finishReason,
      enemyFleet: this.opponentOf(room, player).defence.ships.map(revealShip),
    };
  }

  // --- Housekeeping --------------------------------------------------------

  /** Drops rooms nobody has touched for a while, finished ones sooner. */
  sweep() {
    for (const room of [...this.rooms.values()]) {
      const ttl = room.phase === 'FINISHED' ? this.finishedTtlMs : this.idleTtlMs;
      if (Date.now() - room.lastActivity < ttl) continue;
      this.emit('closed', room);
      this.#deleteRoom(room);
    }
  }

  close() {
    clearInterval(this.#sweeper);
    for (const room of [...this.rooms.values()]) this.#deleteRoom(room);
  }

  // --- Internals -----------------------------------------------------------

  #findRoom(roomCode) {
    return typeof roomCode === 'string' ? this.rooms.get(roomCode.trim().toUpperCase()) : undefined;
  }

  #refuseNewRoom(socketId) {
    if (this.sockets.has(socketId)) return fail('ALREADY_IN_ROOM', 'You are already in a room.');
    if (this.rooms.size >= this.maxRooms) return fail('SERVER_FULL', 'The server is full. Try again soon.');
    return null;
  }

  #refusePlacement(session) {
    if (!session) return NOT_IN_ROOM;
    if (session.room.phase !== 'PLACEMENT') return fail('WRONG_PHASE', 'You cannot place ships right now.');
    if (session.player.defence) return fail('ALREADY_READY', 'Your fleet is already locked in.');
    return null;
  }

  #newRoom() {
    const letter = () => config.ROOM_CODE_ALPHABET[randomInt(config.ROOM_CODE_ALPHABET.length)];
    let code;
    do {
      code = Array.from({ length: config.ROOM_CODE_LENGTH }, letter).join('');
    } while (this.rooms.has(code));
    const room = {
      code,
      phase: 'WAITING',
      players: [],
      turn: 0,
      winnerId: null,
      finishReason: null,
      difficulty: null, // set only in bot rooms
      botTimer: null,
      lastActivity: Date.now(),
    };
    this.rooms.set(code, room);
    return room;
  }

  #newPlayer(fields) {
    return {
      id: randomUUID(), // public
      token: null, // secret, people only
      socketId: null,
      isBot: false,
      ai: null,
      defence: null, // ships and shots received, once the fleet is locked in
      rematch: false,
      left: false,
      graceTimer: null,
      graceEndsAt: null,
      ...fields,
    };
  }

  #addHuman(room, socketId, playerName) {
    const player = this.#newPlayer({ name: cleanName(playerName), socketId, token: randomUUID() });
    room.players.push(player);
    this.sockets.set(socketId, { room, player });
    return player;
  }

  /** Private to the player who asked. Never broadcast. */
  #seat(room, player) {
    return {
      ok: true, roomCode: room.code, playerId: player.id, playerToken: player.token, playerName: player.name,
    };
  }

  #lockedFleet(player) {
    return { ships: player.defence.ships.map(ownShip), ready: true };
  }

  #touch(room) {
    room.lastActivity = Date.now();
  }

  #clearGrace(player) {
    clearTimeout(player.graceTimer);
    player.graceTimer = null;
    player.graceEndsAt = null;
  }

  #startPlacement(room) {
    Object.assign(room, { phase: 'PLACEMENT', winnerId: null, finishReason: null });
    for (const player of room.players) {
      player.defence = null;
      player.rematch = false;
      if (player.isBot) {
        player.ai = new BotAI({ difficulty: room.difficulty, rng: this.rng });
        player.defence = createDefenderState(generateRandomFleet(this.rng));
      }
    }
  }

  /** The one path every shot takes, whoever fired it. */
  #shoot(room, shooter, row, col) {
    const result = resolveShot(this.opponentOf(room, shooter).defence, row, col);
    if (!result.ok) return result;

    const { outcome, sunkShip, allSunk } = result;
    const shot = { shooterId: shooter.id, row, col, outcome, ...(sunkShip && { sunkShip }) };
    shooter.ai?.recordResult(shot);
    this.emit('shot', room, shot);
    if (allSunk) {
      this.#finish(room, shooter, 'fleet_sunk');
    } else {
      // Turns alternate after every shot. The one exception is the insane bot.
      const keepsTurn = shooter.ai?.firesAgainAfterHit && outcome !== 'miss';
      if (!keepsTurn) room.turn = 1 - room.turn;
      this.#scheduleBot(room);
      this.emit('state', room);
    }
    return { ok: true };
  }

  #scheduleBot(room) {
    const bot = room.players[room.turn];
    if (!bot.isBot) return;
    room.botTimer = setTimeout(() => {
      const { row, col } = bot.ai.nextShot();
      this.#shoot(room, bot, row, col);
    }, this.botDelay());
  }

  #finish(room, winner, reason) {
    clearTimeout(room.botTimer);
    Object.assign(room, { phase: 'FINISHED', winnerId: winner.id, finishReason: reason });
    this.emit('over', room);
    this.emit('state', room);
  }

  #removePlayer(room, player, reason) {
    this.#clearGrace(player);
    this.sockets.delete(player.socketId);
    player.socketId = null;
    player.left = true;

    const opponent = this.opponentOf(room, player);
    if (!opponent || opponent.isBot || opponent.left) {
      this.#deleteRoom(room);
      return;
    }
    this.emit('connection', room, player);
    if (room.phase === 'BATTLE') {
      this.#finish(room, opponent, reason);
      return;
    }
    if (room.phase === 'PLACEMENT') {
      // Nothing has been played yet, so reopen the room under the same code.
      room.players = [opponent];
      room.phase = 'WAITING';
      opponent.defence = null;
    }
    this.emit('state', room);
  }

  #deleteRoom(room) {
    clearTimeout(room.botTimer);
    for (const player of room.players) {
      this.#clearGrace(player);
      this.sockets.delete(player.socketId);
    }
    this.rooms.delete(room.code);
  }
}
