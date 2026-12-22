import {
  afterEach, beforeEach, describe, it, mock,
} from 'node:test';
import assert from 'node:assert/strict';
import { FLEET } from '../src/config.js';
import { validateFleet } from '../src/gameLogic.js';
import { RoomManager, cleanName } from '../src/roomManager.js';

const GRACE = 1_000;
const IDLE = 10_000;
const FINISHED = 4_000;
const BOT_DELAY = 500;
const ships = () => FLEET.map(({ id }, row) => ({ id, row, col: 0, orientation: 'H' }));
const shipSquares = FLEET.flatMap(({ length }, row) => Array.from({ length }, (_, col) => [row, col]));

let manager;
let events; // everything the manager emitted, as [name, ...args]
beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  manager = new RoomManager({
    graceMs: GRACE, idleTtlMs: IDLE, finishedTtlMs: FINISHED, botDelay: () => BOT_DELAY,
  });
  events = [];
  for (const name of ['connection', 'fleet', 'shot', 'over', 'closed', 'replaced']) {
    manager.on(name, (...args) => events.push([name, ...args]));
  }
});
afterEach(() => {
  manager.close();
  mock.timers.reset();
});

const session = (socketId) => manager.sockets.get(socketId);
const view = (socketId) => {
  const { room, player } = session(socketId);
  const state = manager.snapshot(room, player);
  return {
    ...state,
    you: state.players.find((p) => p.id === state.youId),
    enemy: state.players.find((p) => p.id !== state.youId),
  };
};
const emitted = (name) => events.filter(([n]) => n === name).map(([, ...args]) => args);

function pair() {
  const a = manager.createRoom({ socketId: 'a', playerName: 'Ann' });
  const b = manager.joinRoom({ socketId: 'b', playerName: 'Ben', roomCode: a.roomCode });
  return { a, b, room: manager.rooms.get(a.roomCode) };
}

/** Two players in battle. `first` and `second` are socket ids in turn order. */
function battle() {
  const game = pair();
  manager.submitFleet('a', ships());
  manager.submitFleet('b', ships());
  const [first, second] = game.room.turn === 0 ? ['a', 'b'] : ['b', 'a'];
  return { ...game, first, second };
}

/** Plays until `first` has sunk everything. */
function playToWin({ room, first, second }) {
  shipSquares.forEach(([row, col], i) => {
    assert.ok(manager.fire(first, row, col).ok);
    if (room.phase === 'BATTLE') assert.ok(manager.fire(second, 9 - Math.floor(i / 10), i % 10).ok);
  });
}

describe('rooms', () => {
  it('uses unique 4-character codes without ambiguous characters', () => {
    const codes = new Set();
    for (let i = 0; i < 300; i += 1) {
      const { roomCode } = manager.createRoom({ socketId: `s${i}` });
      assert.match(roomCode, /^[A-HJ-NP-Z2-9]{4}$/);
      codes.add(roomCode);
    }
    assert.equal(codes.size, 300);
  });

  it('gives each seat its own secret token', () => {
    const { a, b } = pair();
    assert.match(a.playerToken, /^[0-9a-f-]{36}$/);
    assert.notEqual(a.playerToken, b.playerToken);
    assert.notEqual(a.playerToken, a.playerId);
  });

  it('moves from WAITING to PLACEMENT on join, with the code in any case', () => {
    const { roomCode } = manager.createRoom({ socketId: 'a' });
    assert.equal(view('a').phase, 'WAITING');
    assert.ok(manager.joinRoom({ socketId: 'b', roomCode: ` ${roomCode.toLowerCase()} ` }).ok);
    assert.equal(view('a').phase, 'PLACEMENT');
  });

  it('refuses unknown codes, a third player, and a socket that is already seated', () => {
    const { a } = pair();
    for (const roomCode of ['NOPE', '', undefined, null, 7, { evil: 1 }]) {
      assert.equal(manager.joinRoom({ socketId: 'c', roomCode }).code, 'ROOM_NOT_FOUND');
    }
    assert.equal(manager.joinRoom({ socketId: 'c', roomCode: a.roomCode }).code, 'ROOM_FULL');
    assert.equal(manager.joinRoom({ socketId: 'a', roomCode: a.roomCode }).code, 'ALREADY_IN_ROOM');
    assert.equal(manager.createRoom({ socketId: 'a' }).code, 'ALREADY_IN_ROOM');
  });

  it('stops creating rooms at the limit', () => {
    manager.maxRooms = 1;
    assert.ok(manager.createRoom({ socketId: 'a' }).ok);
    assert.equal(manager.createRoom({ socketId: 'b' }).code, 'SERVER_FULL');
  });

  it('cleans player names', () => {
    assert.equal(cleanName('  Ann \n Lee '), 'Ann Lee');
    assert.equal(cleanName('x'.repeat(50)).length, 20);
    assert.equal(cleanName({}), 'Player');
  });
});

describe('placement', () => {
  it('starts the battle only when both fleets are locked in', () => {
    const { room } = pair();
    assert.equal(manager.fire('a', 0, 0).code, 'WRONG_PHASE');
    assert.ok(manager.submitFleet('a', ships()).ok);
    assert.equal(manager.submitFleet('a', ships()).code, 'ALREADY_READY');
    assert.equal(manager.submitFleet('b', []).code, 'BAD_FLEET');
    assert.equal(room.phase, 'PLACEMENT');
    manager.submitFleet('b', ships());
    assert.equal(room.phase, 'BATTLE');
  });

  it('randomizes without locking in, and only for the player who asked', () => {
    pair();
    assert.ok(manager.randomizeFleet('a').ok);
    const [[player, fleet]] = emitted('fleet');
    assert.equal(player, session('a').player);
    assert.equal(fleet.ready, false);
    assert.ok(validateFleet(fleet.ships).ok);
    assert.equal(view('a').you.ready, false);
    manager.submitFleet('a', fleet.ships);
    assert.equal(manager.randomizeFleet('a').code, 'ALREADY_READY');
  });

  it('refuses fleets outside PLACEMENT', () => {
    manager.createRoom({ socketId: 'a' });
    assert.equal(manager.submitFleet('a', ships()).code, 'WRONG_PHASE');
    assert.equal(manager.submitFleet('stranger', ships()).code, 'NOT_IN_ROOM');
  });
});

describe('turns', () => {
  it('alternates after hits and misses alike', () => {
    const { first, second } = battle();
    assert.equal(manager.fire(second, 0, 0).code, 'NOT_YOUR_TURN');
    assert.ok(manager.fire(first, 0, 0).ok); // hit
    assert.equal(manager.fire(first, 0, 1).code, 'NOT_YOUR_TURN');
    assert.ok(manager.fire(second, 9, 9).ok); // miss
    assert.ok(manager.fire(first, 0, 1).ok);
    assert.deepEqual(emitted('shot').map(([, s]) => s.outcome), ['hit', 'miss', 'hit']);
  });

  it('does not spend the turn on a duplicate or illegal shot', () => {
    const { first, second } = battle();
    manager.fire(first, 9, 9);
    manager.fire(second, 9, 9);
    assert.equal(manager.fire(first, 9, 9).code, 'ALREADY_SHOT');
    assert.equal(manager.fire(first, -1, 0).code, 'OUT_OF_BOUNDS');
    assert.equal(manager.fire(first, '0', 0).code, 'OUT_OF_BOUNDS');
    assert.equal(view(first).currentTurnId, view(first).youId);
    assert.ok(manager.fire(first, 0, 0).ok);
  });
});

describe('winning and rematch', () => {
  it('finishes when the last ship sinks', () => {
    const game = battle();
    playToWin(game);
    const winner = session(game.first).player;
    assert.equal(game.room.phase, 'FINISHED');
    assert.equal(emitted('over').length, 1);
    const over = manager.gameOver(game.room, winner);
    assert.equal(over.winnerId, winner.id);
    assert.equal(over.reason, 'fleet_sunk');
    assert.equal(over.enemyFleet.length, FLEET.length);
    assert.equal(manager.fire(game.second, 5, 5).code, 'WRONG_PHASE');
  });

  it('resets everything once both players ask for a rematch', () => {
    const game = battle();
    assert.equal(manager.requestRematch('a').code, 'WRONG_PHASE');
    playToWin(game);
    manager.requestRematch('a');
    assert.equal(game.room.phase, 'FINISHED');
    assert.equal(view('b').enemy.rematchRequested, true);
    manager.requestRematch('b');

    const state = view('a');
    assert.equal(state.phase, 'PLACEMENT');
    assert.equal(state.winnerId, null);
    for (const player of state.players) {
      assert.equal(player.ready, false);
      assert.equal(player.rematchRequested, false);
      assert.equal(player.shipsRemaining, FLEET.length);
      assert.deepEqual(player.shotsReceived, []);
      assert.deepEqual(player.sunkShips, []);
    }
    manager.submitFleet('a', ships());
    manager.submitFleet('b', ships());
    assert.equal(game.room.phase, 'BATTLE');
  });
});

describe('secrecy', () => {
  it('reveals ship squares only for sunk ships', () => {
    const { first, second } = battle();
    assert.deepEqual(view(first).enemy.sunkShips, []);
    manager.fire(first, 4, 0);
    manager.fire(second, 9, 9);
    assert.deepEqual(view(first).enemy.sunkShips, [], 'a hit reveals nothing more');
    assert.equal(emitted('shot')[0][1].sunkShip, undefined);
    manager.fire(first, 4, 1);
    assert.equal(emitted('shot')[2][1].sunkShip.id, 'destroyer');
    const { enemy } = view(first);
    assert.deepEqual(enemy.sunkShips.map((s) => s.id), ['destroyer']);
    assert.equal(enemy.shipsRemaining, 4);
  });

  it('never puts tokens or socket ids in a snapshot', () => {
    const { a, b } = battle();
    const text = JSON.stringify(view('a'));
    assert.equal(text.includes(a.playerToken) || text.includes(b.playerToken), false);
    assert.equal(/token|socket/i.test(text), false);
  });
});

describe('disconnects', () => {
  it('holds the seat, reports the deadline, and restores the game on rejoin', () => {
    const { a, room, first, second } = battle();
    manager.fire(first, 0, 0);
    manager.fire(second, 0, 0);
    manager.disconnect('a');
    mock.timers.tick(400);
    assert.equal(view('b').enemy.connected, false);
    assert.equal(view('b').enemy.reconnectDeadlineMs, GRACE - 400);

    mock.timers.tick(GRACE - 401);
    events.length = 0;
    assert.ok(manager.rejoin({ socketId: 'a2', roomCode: a.roomCode, playerToken: a.playerToken }).ok);
    const [[player, fleet]] = emitted('fleet');
    assert.equal(player.socketId, 'a2');
    assert.equal(fleet.ready, true);
    assert.deepEqual(fleet.ships.map((s) => s.id), FLEET.map((s) => s.id));

    mock.timers.tick(GRACE * 2);
    assert.equal(room.phase, 'BATTLE');
    assert.equal(view('a2').you.shotsReceived.length, 1);
    assert.equal(view('b').enemy.connected, true);
    assert.equal(view('b').enemy.reconnectDeadlineMs, null);
  });

  it('refuses a rejoin with the wrong token or room', () => {
    const { a } = battle();
    manager.disconnect('a');
    const attempts = [
      { roomCode: a.roomCode, playerToken: 'wrong' },
      { roomCode: a.roomCode, playerToken: a.playerId },
      { roomCode: a.roomCode },
      { roomCode: a.roomCode, playerToken: null },
      { roomCode: 'NOPE', playerToken: a.playerToken },
      {},
    ];
    for (const attempt of attempts) {
      assert.equal(manager.rejoin({ socketId: 'x', ...attempt }).code, 'REJOIN_FAILED');
    }
  });

  it('awards the win when the grace period runs out', () => {
    const { a, b, room } = battle();
    manager.disconnect('a');
    mock.timers.tick(GRACE - 1);
    assert.equal(room.phase, 'BATTLE');
    mock.timers.tick(1);
    assert.equal(room.winnerId, b.playerId);
    assert.equal(room.finishReason, 'disconnect');
    const late = manager.rejoin({ socketId: 'a2', roomCode: a.roomCode, playerToken: a.playerToken });
    assert.equal(late.code, 'REJOIN_FAILED');
    assert.equal(manager.requestRematch('b').code, 'OPPONENT_LEFT');
  });

  it('forfeits at once when a player leaves mid-battle', () => {
    const { b, room } = battle();
    manager.leave('a');
    assert.equal(room.phase, 'FINISHED');
    assert.equal(room.winnerId, b.playerId);
    assert.equal(room.finishReason, 'forfeit');
  });

  it('repeats game over to a player who rejoins a finished game', () => {
    const game = battle();
    playToWin(game);
    manager.disconnect('a');
    events.length = 0;
    manager.rejoin({ socketId: 'a2', roomCode: game.a.roomCode, playerToken: game.a.playerToken });
    assert.deepEqual(emitted('over'), [[game.room, session('a2').player]]);
  });

  it('ignores the late disconnect of a socket that was replaced', () => {
    const { a, room } = battle();
    manager.rejoin({ socketId: 'a2', roomCode: a.roomCode, playerToken: a.playerToken });
    manager.disconnect('a');
    mock.timers.tick(GRACE * 2);
    assert.deepEqual(emitted('replaced'), [['a']]);
    assert.equal(room.phase, 'BATTLE');
    assert.equal(manager.fire('a', 0, 0).code, 'NOT_IN_ROOM');
  });

  it('goes back to WAITING when someone leaves during placement', () => {
    const { a, room } = pair();
    manager.submitFleet('a', ships());
    manager.leave('b');
    assert.equal(room.phase, 'WAITING');
    assert.ok(manager.joinRoom({ socketId: 'c', roomCode: a.roomCode }).ok);
    assert.equal(view('a').you.ready, false);
  });

  it('deletes the room once everyone is gone', () => {
    battle();
    manager.disconnect('a');
    manager.disconnect('b');
    mock.timers.tick(GRACE);
    assert.equal(manager.rooms.size, 0);
    assert.equal(manager.sockets.size, 0);
  });
});

describe('cleanup', () => {
  it('removes idle rooms but keeps active ones', () => {
    const { roomCode } = manager.createRoom({ socketId: 'idle' });
    manager.createRoom({ socketId: 'busy' });
    mock.timers.tick(IDLE - 1);
    manager.activeSession('busy');
    mock.timers.tick(1);
    manager.sweep();
    assert.equal(manager.rooms.has(roomCode), false);
    assert.equal(manager.rooms.size, 1);
    assert.equal(emitted('closed').length, 1);
  });

  it('removes finished rooms sooner', () => {
    battle();
    manager.leave('a');
    mock.timers.tick(FINISHED - 1);
    manager.sweep();
    assert.equal(manager.rooms.size, 1);
    mock.timers.tick(1);
    manager.sweep();
    assert.equal(manager.rooms.size, 0);
  });
});

describe('bot rooms', () => {
  function botBattle({ botStarts }) {
    manager.createBotRoom({ socketId: 'a', playerName: 'Ann', difficulty: 'hard' });
    manager.rng = () => (botStarts ? 0.9 : 0.1);
    manager.submitFleet('a', ships());
    manager.rng = Math.random; // a constant would make random fleets retry forever
    return session('a').room;
  }

  it('goes straight to placement with the bot ready and its fleet hidden', () => {
    assert.ok(manager.createBotRoom({ socketId: 'a', difficulty: 'easy' }).ok);
    const { phase, enemy } = view('a');
    assert.equal(phase, 'PLACEMENT');
    assert.equal(enemy.isBot && enemy.ready && enemy.connected, true);
    assert.deepEqual(enemy.sunkShips, []);
  });

  it('refuses unknown difficulties and does not leave a room behind', () => {
    for (const difficulty of ['godlike', 'Easy', undefined, null, {}]) {
      assert.equal(manager.createBotRoom({ socketId: 'a', difficulty }).code, 'BAD_DIFFICULTY');
    }
    assert.equal(manager.rooms.size, 0);
  });

  it('cannot be joined by someone else', () => {
    const { roomCode } = manager.createBotRoom({ socketId: 'a', difficulty: 'hard' });
    assert.equal(manager.joinRoom({ socketId: 'b', roomCode }).code, 'ROOM_FULL');
  });

  it('fires once after the delay, then hands the turn back', () => {
    const room = botBattle({ botStarts: true });
    mock.timers.tick(BOT_DELAY - 1);
    assert.equal(view('a').you.shotsReceived.length, 0);
    mock.timers.tick(1);
    assert.equal(view('a').you.shotsReceived.length, 1);
    assert.equal(room.turn, 0);
    mock.timers.tick(BOT_DELAY * 5);
    assert.equal(view('a').you.shotsReceived.length, 1);
  });

  it('plays a full game and grants a rematch at once', () => {
    const room = botBattle({ botStarts: false });
    for (const { row, col } of room.players[1].defence.ships.flatMap((s) => s.cells)) {
      if (room.phase !== 'BATTLE') break;
      assert.ok(manager.fire('a', row, col).ok);
      mock.timers.tick(BOT_DELAY);
    }
    assert.equal(room.phase, 'FINISHED');
    manager.requestRematch('a');
    assert.equal(room.phase, 'PLACEMENT');
    assert.deepEqual(view('a').enemy.sunkShips, []);
  });

  it('accepts all five difficulties and reports the one chosen', () => {
    for (const difficulty of ['easy', 'normal', 'hard', 'brutal', 'insane']) {
      assert.ok(manager.createBotRoom({ socketId: difficulty, difficulty }).ok);
      assert.equal(view(difficulty).difficulty, difficulty);
    }
  });

  for (const [difficulty, shotsInARow] of [['brutal', 1], ['insane', 3]]) {
    it(`${difficulty} takes ${shotsInARow} shot(s) when it hits twice and then misses`, () => {
      manager.createBotRoom({ socketId: 'a', difficulty });
      manager.rng = () => 0.9; // the bot starts
      manager.submitFleet('a', ships());
      const { room } = session('a');
      const plan = [{ row: 0, col: 0 }, { row: 0, col: 1 }, { row: 9, col: 9 }];
      room.players[1].ai.nextShot = () => plan.shift();
      for (let i = 0; i < 5; i += 1) mock.timers.tick(BOT_DELAY);
      assert.equal(view('a').you.shotsReceived.length, shotsInARow);
      assert.equal(view('a').currentTurnId, view('a').youId);
    });
  }

  it('is deleted, bot timer included, when the player leaves', () => {
    botBattle({ botStarts: true });
    manager.leave('a');
    mock.timers.tick(BOT_DELAY * 2);
    assert.equal(manager.rooms.size, 0);
    assert.equal(emitted('shot').length, 0);
  });
});
