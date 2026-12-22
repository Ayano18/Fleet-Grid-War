import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { createRateLimiter, validateChatText } from './chat.js';
import {
  CHAT_RATE, CLIENT_ORIGIN, EVENT_RATE, HOST, JOIN_RATE, PORT,
} from './config.js';
import { fail } from './gameLogic.js';
import { RoomManager } from './roomManager.js';

const PUBLIC_DIR = fileURLToPath(new URL('../public', import.meta.url));
// The page may load only what this server hosts, so it works without internet.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self' ws: wss:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function createGameServer(managerOptions) {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    maxHttpBufferSize: 10_000, // the largest real message is well under 1 KB
    ...(CLIENT_ORIGIN && { cors: { origin: CLIENT_ORIGIN } }),
  });
  const manager = new RoomManager(managerOptions);

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': CONTENT_SECURITY_POLICY,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    next();
  });
  app.get('/healthz', (req, res) => res.json({ ok: true, rooms: manager.rooms.size }));
  app.use(express.static(PUBLIC_DIR));

  // --- Room manager events -> sockets --------------------------------------

  const toPlayer = (player, event, payload) => {
    if (player.socketId) io.to(player.socketId).emit(event, payload);
  };
  const toRoom = (room, event, payload) => {
    for (const player of room.players) toPlayer(player, event, payload);
  };

  manager.on('state', (room) => {
    for (const player of room.players) toPlayer(player, 'room:state', manager.snapshot(room, player));
  });
  manager.on('fleet', (player, fleet) => toPlayer(player, 'fleet:confirmed', fleet));
  manager.on('shot', (room, shot) => toRoom(room, 'shot:result', shot));
  manager.on('connection', (room, player) => toRoom(room, 'player:connection', {
    playerId: player.id, ...manager.connectionOf(player),
  }));
  manager.on('over', (room, onlyPlayer) => {
    for (const player of onlyPlayer ? [onlyPlayer] : room.players) {
      toPlayer(player, 'game:over', manager.gameOver(room, player));
    }
  });
  manager.on('closed', (room) => toRoom(room, 'room:closed', {}));
  manager.on('replaced', (socketId) => io.to(socketId).emit('session:replaced', {}));

  // --- Sockets -> room manager ---------------------------------------------

  io.on('connection', (socket) => {
    const socketId = socket.id;
    const allowEvent = createRateLimiter(EVENT_RATE);
    const allowJoin = createRateLimiter(JOIN_RATE);
    const allowChat = createRateLimiter(CHAT_RATE);
    const tooFast = () => fail('RATE_LIMITED', 'Too many requests. Wait a moment and try again.');

    /**
     * Every client event comes through here. Refusals go out as action:error;
     * the acknowledgement, if the client asked for one, carries the same reply.
     */
    const on = (event, handler, { payload: needsPayload = true } = {}) => {
      socket.on(event, (...args) => {
        const ack = typeof args.at(-1) === 'function' ? args.pop() : null;
        const [payload] = args;
        let reply;
        try {
          if (!allowEvent()) reply = tooFast();
          else if (needsPayload && !isObject(payload)) reply = fail('BAD_PAYLOAD', 'That request was not valid.');
          else reply = handler(payload);
        } catch (error) {
          console.error(`${event} failed:`, error);
          reply = fail('SERVER_ERROR', 'Something went wrong. Try again.');
        }
        if (!reply.ok) socket.emit('action:error', { code: reply.code, message: reply.message });
        ack?.(reply);
      });
    };

    on('room:create', ({ playerName }) => manager.createRoom({ socketId, playerName }));
    on('room:create-bot', ({ playerName, difficulty }) => (
      manager.createBotRoom({ socketId, playerName, difficulty })
    ));
    on('room:join', ({ roomCode, playerName }) => (
      allowJoin() ? manager.joinRoom({ socketId, roomCode, playerName }) : tooFast()
    ));
    on('room:rejoin', ({ roomCode, playerToken }) => (
      allowJoin() ? manager.rejoin({ socketId, roomCode, playerToken }) : tooFast()
    ));
    on('room:leave', () => manager.leave(socketId), { payload: false });
    on('fleet:submit', ({ ships }) => manager.submitFleet(socketId, ships));
    on('fleet:randomize', () => manager.randomizeFleet(socketId), { payload: false });
    on('shot:fire', ({ row, col }) => manager.fire(socketId, row, col));
    on('rematch:request', () => manager.requestRematch(socketId), { payload: false });
    on('chat:send', ({ text }) => {
      const session = manager.activeSession(socketId);
      if (!session) return fail('NOT_IN_ROOM', 'You are not in a room.');
      const message = validateChatText(text);
      if (!message.ok) return message;
      if (!allowChat()) return fail('CHAT_RATE_LIMITED', 'Slow down a little, then try again.');
      toRoom(session.room, 'chat:message', {
        senderId: session.player.id,
        senderName: session.player.name,
        text: message.text,
        timestamp: Date.now(),
      });
      return { ok: true };
    });

    socket.on('disconnect', () => manager.disconnect(socketId));
  });

  const close = async () => {
    await io.close(); // disconnects every client and closes the HTTP server
    manager.close(); // after the disconnects, so no grace timer outlives us
  };

  return { httpServer, manager, close };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { httpServer, close } = createGameServer();
  httpServer.on('error', (error) => {
    console.error(error.code === 'EADDRINUSE'
      ? `Port ${PORT} is already in use. Set PORT to another number.`
      : error);
    process.exit(1);
  });
  httpServer.listen(PORT, HOST, () => {
    console.log(`Fleet Grid War: http://localhost:${PORT} (listening on ${HOST})`);
  });

  let closing = false;
  const shutdown = () => {
    if (closing) return;
    closing = true;
    setTimeout(() => process.exit(1), 5_000).unref();
    close().then(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
