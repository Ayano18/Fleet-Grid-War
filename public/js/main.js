// App state, screen switching and Socket.IO wiring. The server owns the game:
// every `room:state` message is the full public picture, and this file draws it.
import { installArt } from './art.js';
import { coord, createBoard, shipFromCells } from './boardView.js';
import { captainLine } from './captain.js';
import { createChat } from './chat.js';
import { createCodeHoist } from './flags.js';
import { createPlacement } from './placement.js';
import { createScene } from './scene.js';
import { createShipElement } from './ships.js';
import * as sound from './sound.js';

const SESSION_KEY = 'bgw:session'; // sessionStorage, so two tabs are two players
const NAME_KEY = 'bgw:name';
const RESULT_DELAY_MS = 1600; // long enough to watch the last ship go down
const NOTICE_MS = 4500;
const LOG_LIMIT = 30;
const DIFFICULTIES = {
  easy: ['Easy', 'Fires at random, even after it hits something.'],
  normal: ['Normal', 'Searches at random, then chases a ship once it hits one.'],
  hard: ['Hard', 'Searches in a checkerboard so no ship slips through, then chases.'],
  brutal: ['Brutal', 'Works out where your ships could still fit and fires at the likeliest square.'],
  insane: ['Insane', 'Aims like Brutal and fires again after every hit. You still get one shot a turn.'],
};
const $ = (id) => document.getElementById(id);

installArt();
const socket = window.io();
let state = null; // latest room:state, plus `you` and `enemy`
let myShips = []; // from fleet:confirmed
let gameOver = null; // from game:over
let lastShot = null; // from shot:result, for the captain to talk about
let placementRoom = null; // room the placement screen was set up for
let firing = false;
let resultTimer = null;

// --- Talking to the server --------------------------------------------------

/**
 * Sends an event and resolves to the server's reply. Refusals also arrive as
 * `action:error`, which is what shows them to the player.
 */
function send(event, payload = {}) {
  const giveUp = (message) => {
    notify(message);
    return { ok: false, code: 'NO_REPLY', message };
  };
  if (!socket.connected) return Promise.resolve(giveUp('Not connected. Trying to reconnect…'));
  return new Promise((resolve) => {
    socket.timeout(5000).emit(event, payload, (timedOut, reply) => {
      resolve(timedOut ? giveUp('The server did not answer. Try again.') : reply);
    });
  });
}

function saveSession({ roomCode, playerToken, playerName }) {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({ roomCode, playerToken, playerName }));
}

function loadSession() {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY));
  } catch {
    return null;
  }
}

async function enterRoom(event, payload) {
  const playerName = $('player-name').value.trim();
  localStorage.setItem(NAME_KEY, playerName);
  const reply = await send(event, { playerName, ...payload });
  if (reply.ok) saveSession(reply);
}

function returnToLobby(message) {
  sessionStorage.removeItem(SESSION_KEY);
  state = null;
  gameOver = null;
  myShips = [];
  placementRoom = null;
  $('bot-form').reset(); // the difficulty is chosen afresh for every new game
  showDifficulty();
  trackOpponent(null);
  render(null);
  if (message) notify(message);
}

async function leaveGame() {
  if (state?.phase === 'BATTLE' && !window.confirm('Leave this game? It counts as a loss.')) return;
  if ((await send('room:leave')).ok) returnToLobby();
}

// --- Notices ----------------------------------------------------------------

let noticeTimer = null;
function notify(text) {
  clearTimeout(noticeTimer);
  $('notice').textContent = text;
  $('notice').hidden = false;
  noticeTimer = setTimeout(() => { $('notice').hidden = true; }, NOTICE_MS);
}

let offline = false;
let opponentDeadline = null; // when the opponent's seat is given up, on this device's clock
let countdown = null;

function showConnection() {
  clearInterval(countdown);
  const banner = $('connection-banner');
  banner.hidden = !offline && !opponentDeadline;
  if (offline) {
    banner.textContent = 'Connection lost. Reconnecting…';
  } else if (opponentDeadline) {
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((opponentDeadline - Date.now()) / 1000));
      banner.textContent = `${state?.enemy?.name ?? 'Your opponent'} lost connection. ${seconds}s left to come back.`;
    };
    tick();
    countdown = setInterval(tick, 250);
  }
}

function trackOpponent(connection) {
  const left = connection?.reconnectDeadlineMs ?? null;
  opponentDeadline = left === null ? null : Date.now() + left;
  showConnection();
}

// --- Screens ----------------------------------------------------------------

const placement = createPlacement({
  onRandomize: () => send('fleet:randomize'),
  onReady: (ships) => send('fleet:submit', { ships }),
  onPlace: () => sound.play('place'),
});
const chat = createChat({ send: (text) => send('chat:send', { text }) });
const radar = createBoard($('radar-board'), { label: 'Enemy waters', radar: true, onCell: fire });
const own = createBoard($('own-board'), { label: 'Your fleet' });
const resultEnemy = createBoard($('result-enemy-board'), { label: 'Enemy fleet, revealed' });
const resultOwn = createBoard($('result-own-board'), { label: 'Your fleet' });

const scene = createScene($('scene'), () => $(state ? 'lobby-waiting' : 'lobby-panel'));

const isMyTurn = () => state?.phase === 'BATTLE' && state.currentTurnId === state.youId;
const sunkIds = (player) => new Set(player.sunkShips.map((ship) => ship.id));

async function fire(row, col) {
  if (!isMyTurn() || firing) return;
  if (state.enemy.shotsReceived.some((s) => s.row === row && s.col === col)) return;
  firing = true;
  await send('shot:fire', { row, col });
  firing = false;
}

function show(name) {
  for (const screen of document.querySelectorAll('.screen')) screen.hidden = screen.id !== `screen-${name}`;
  document.body.dataset.screen = name;
  scene.setVisible(name === 'lobby');
  scene.refresh(); // the menu and the room code windows differ in size
}

/** The enemy's five ships, with the sunk ones crossed off. */
function renderRack(list, player) {
  const sunk = sunkIds(player);
  list.replaceChildren(...state.fleet.map(({ id, name, length }) => {
    const item = document.createElement('li');
    item.classList.toggle('sunk', sunk.has(id));
    const ship = createShipElement({ id, length, orientation: 'H' });
    ship.style.setProperty('--squares', length);
    const label = document.createElement('span');
    label.textContent = name;
    if (sunk.has(id)) label.setAttribute('aria-label', `${name}, sunk`);
    item.append(ship, label);
    return item;
  }));
}

const hits = (shots) => shots.filter((s) => s.outcome !== 'miss').length;
const accuracy = (shots) => (shots.length ? `${Math.round((hits(shots) / shots.length) * 100)}%` : '0%');
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** You against them, one row per figure. */
function renderScore(table, you, enemy) {
  const mine = enemy.shotsReceived;
  const theirs = you.shotsReceived;
  const rows = [
    ['', 'You', enemy.name],
    ['Shots', mine.length, theirs.length],
    ['Hits', hits(mine), hits(theirs)],
    ['Accuracy', accuracy(mine), accuracy(theirs)],
    ['Ships left', you.shipsRemaining, enemy.shipsRemaining],
  ];
  table.replaceChildren(...rows.map((cells, r) => {
    const row = document.createElement('tr');
    row.append(...cells.map((text, c) => {
      const cell = document.createElement(r && c ? 'td' : 'th');
      if (cell.tagName === 'TH') cell.scope = r ? 'row' : 'col';
      cell.textContent = text;
      return cell;
    }));
    return row;
  }));
}

function myShipsNow() {
  const sunk = sunkIds(state.you);
  return myShips.map((ship) => ({ ...ship, sunk: sunk.has(ship.id) }));
}

function renderBattle() {
  const { you, enemy } = state;
  const level = enemy.isBot ? ` (${DIFFICULTIES[state.difficulty][0]})` : '';
  $('radar-title').textContent = `${enemy.name}'s waters${level}`;
  radar.render({ ships: enemy.sunkShips.map((s) => ({ ...shipFromCells(s), sunk: true })), shots: enemy.shotsReceived });
  own.render({ ships: myShipsNow(), shots: you.shotsReceived });
  radar.setActive(isMyTurn());
  renderRack($('enemy-ships'), enemy);
  const shots = enemy.shotsReceived;
  $('counters').textContent = `${plural(shots.length, 'shot')}, ${plural(hits(shots), 'hit')}, ${accuracy(shots)} accuracy`;
  const turnText = isMyTurn() ? 'Your shot!' : `${enemy.name} is aiming`;
  $('turn').textContent = state.phase === 'FINISHED' ? 'Battle over' : turnText;
  $('turn').classList.toggle('mine', isMyTurn());
  $('captain-says').textContent = captainLine({ shot: lastShot, state, myShips, myTurn: isMyTurn() });
}

function renderResult() {
  const { you, enemy } = state;
  const won = state.winnerId === you.id;
  $('screen-result').classList.toggle('lost', !won);
  $('result-title').textContent = won ? 'Victory' : 'Defeat';
  $('result-reason').textContent = {
    fleet_sunk: won ? 'You sank all five ships.' : 'All five of your ships were sunk.',
    forfeit: `${enemy.name} left the game.`,
    disconnect: `${enemy.name} lost connection and did not come back.`,
  }[gameOver.reason];
  renderScore($('result-score'), you, enemy);

  const sunk = sunkIds(enemy);
  $('result-enemy-title').textContent = `${enemy.name}'s fleet`;
  resultEnemy.render({
    ships: gameOver.enemyFleet.map((s) => ({ ...shipFromCells(s), sunk: sunk.has(s.id) })),
    shots: enemy.shotsReceived,
  });
  resultOwn.render({ ships: myShipsNow(), shots: you.shotsReceived });

  $('rematch').disabled = enemy.left || you.rematchRequested;
  let status = '';
  if (enemy.left) status = `${enemy.name} has left.`;
  else if (you.rematchRequested) status = `Waiting for ${enemy.name}…`;
  else if (enemy.rematchRequested) status = `${enemy.name} wants to play again.`;
  $('rematch-status').textContent = status;
}

function addToLog(outcome, ...parts) {
  const entry = document.createElement('li');
  entry.dataset.outcome = outcome;
  entry.append(...parts.flatMap((text) => {
    const part = document.createElement('span');
    part.textContent = text;
    return [part, ' '];
  }));
  $('battle-log').prepend(entry); // newest first
  while ($('battle-log').childElementCount > LOG_LIMIT) $('battle-log').lastElementChild.remove();
}

function render(previous) {
  const phase = state?.phase;
  $('leave').hidden = !state;
  $('lobby-menu').hidden = phase === 'WAITING';
  $('lobby-waiting').hidden = phase !== 'WAITING';
  chat.sync(state);
  if (phase !== 'FINISHED') {
    clearTimeout(resultTimer);
    resultTimer = null;
  }

  if (!state) {
    show('lobby');
  } else if (phase === 'WAITING') {
    if ($('room-code').dataset.code !== state.roomCode) {
      $('room-code').dataset.code = state.roomCode;
      $('room-code').replaceChildren(...createCodeHoist(state.roomCode));
    }
    if (previous?.enemy) notify(`${previous.enemy.name} left. The room is open again.`);
    show('lobby');
  } else if (phase === 'PLACEMENT') {
    if (placementRoom !== state.roomCode) {
      placementRoom = state.roomCode;
      placement.reset(state.fleet, state.gridSize);
    }
    placement.sync(state.you.ready ? myShips : null);
    const { name, ready, isBot } = state.enemy;
    const progress = ready ? `${name} is ready.` : `${name} is placing ships.`;
    $('placement-opponent').textContent = isBot ? `Bot difficulty: ${DIFFICULTIES[state.difficulty][0]}` : progress;
    show('placement');
  } else if (phase === 'BATTLE') {
    if (previous?.phase !== 'BATTLE') {
      $('battle-log').replaceChildren();
      lastShot = null;
      addToLog('note', previous ? 'The battle begins' : 'You are back in the battle');
    }
    renderBattle();
    show('battle');
    if (isMyTurn() && previous?.currentTurnId !== state.currentTurnId) sound.play('turn');
  } else {
    renderBattle();
    renderResult();
    const showResult = () => {
      resultTimer = null;
      show('result');
      $('result-title').focus({ preventScroll: true });
      window.scrollTo(0, 0);
    };
    if (previous?.phase === 'BATTLE') resultTimer = setTimeout(showResult, RESULT_DELAY_MS);
    else if (previous?.phase !== 'FINISHED') showResult();
  }
}

// --- Socket events ----------------------------------------------------------

socket.on('connect', async () => {
  offline = false;
  showConnection();
  const session = loadSession();
  if (!session) return;
  const { roomCode, playerToken } = session;
  const reply = await send('room:rejoin', { roomCode, playerToken });
  if (reply.code === 'REJOIN_FAILED') returnToLobby(reply.message);
});
socket.on('disconnect', () => {
  offline = true;
  showConnection();
});

socket.on('room:state', (next) => {
  const previous = state;
  state = {
    ...next,
    you: next.players.find((p) => p.id === next.youId),
    enemy: next.players.find((p) => p.id !== next.youId) ?? null,
  };
  trackOpponent(state.enemy);
  render(previous);
});
socket.on('player:connection', (connection) => {
  if (connection.playerId === state?.enemy?.id) trackOpponent(connection);
});
socket.on('fleet:confirmed', ({ ships, ready }) => {
  if (ready) myShips = ships; // room:state follows and locks the board
  else placement.setLayout(ships);
});
socket.on('shot:result', (shot) => {
  const { shooterId, row, col, outcome, sunkShip } = shot;
  lastShot = shot; // room:state follows and redraws the captain
  const mine = shooterId === state.youId;
  (mine ? radar : own).impact(sunkShip ? sunkShip.cells : [{ row, col }]);
  sound.play(outcome);
  const what = sunkShip ? `${sunkShip.name} sunk` : outcome;
  addToLog(outcome, mine ? 'You' : state.enemy.name, coord(row, col), what);
});
socket.on('game:over', (result) => {
  gameOver = result; // room:state follows and draws the result
  if (state?.phase === 'BATTLE') sound.play(result.winnerId === state.youId ? 'win' : 'lose');
});
socket.on('action:error', ({ code, message }) => {
  if (code.startsWith('CHAT_')) chat.showError(message);
  else notify(message);
});
socket.on('chat:message', (message) => chat.receive(message));
socket.on('room:closed', () => returnToLobby('The room was closed because nobody was playing.'));
socket.on('session:replaced', () => returnToLobby('This game was opened in another tab.'));

// --- Lobby and header controls ----------------------------------------------

show('lobby');

$('player-name').value = loadSession()?.playerName ?? localStorage.getItem(NAME_KEY) ?? '';
const invited = new URLSearchParams(window.location.search).get('room');
if (invited) {
  $('room-code-input').value = invited.slice(0, 4).toUpperCase();
  window.history.replaceState(null, '', window.location.pathname);
}

const chosenDifficulty = () => new FormData($('bot-form')).get('difficulty');
function showDifficulty() {
  const chosen = chosenDifficulty();
  $('difficulty-hint').textContent = chosen ? DIFFICULTIES[chosen][1] : '';
  $('difficulty-hint').classList.remove('missing');
}
$('bot-form').addEventListener('change', showDifficulty);
$('bot-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const difficulty = chosenDifficulty();
  if (difficulty) {
    enterRoom('room:create-bot', { difficulty });
    return;
  }
  $('difficulty-hint').textContent = 'Pick a difficulty before you set sail.';
  $('difficulty-hint').classList.add('missing');
  $('difficulty-easy').focus();
});
$('create').addEventListener('click', () => enterRoom('room:create'));
$('join-form').addEventListener('submit', (event) => {
  event.preventDefault();
  enterRoom('room:join', { roomCode: $('room-code-input').value });
});
$('copy-link').addEventListener('click', async () => {
  const link = `${window.location.origin}/?room=${state.roomCode}`;
  try {
    await navigator.clipboard.writeText(link); // only available on localhost or HTTPS
    notify('Invite link copied.');
  } catch {
    window.prompt('Copy this link:', link);
  }
});
$('leave').addEventListener('click', leaveGame);
$('result-leave').addEventListener('click', leaveGame);
$('rematch').addEventListener('click', () => send('rematch:request'));

const labelSound = () => { $('sound-toggle').textContent = sound.isMuted() ? 'Sound off' : 'Sound on'; };
$('sound-toggle').addEventListener('click', () => {
  sound.setMuted(!sound.isMuted());
  labelSound();
});
labelSound();
