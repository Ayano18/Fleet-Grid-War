import { FLEET, GRID_SIZE } from './config.js';

export const fail = (code, message) => ({ ok: false, code, message });
export const cellKey = (row, col) => row * GRID_SIZE + col;

export function inBounds(row, col) {
  return Number.isInteger(row) && Number.isInteger(col)
    && row >= 0 && row < GRID_SIZE && col >= 0 && col < GRID_SIZE;
}

export function shipCells({ row, col, orientation }, length) {
  return Array.from({ length }, (_, i) => (
    orientation === 'V' ? { row: row + i, col } : { row, col: col + i }
  ));
}

// Never trust the client here: names and lengths come from FLEET, not from what was sent.
// Touching ships are fine, overlapping ones are not.
export function validateFleet(ships) {
  if (!Array.isArray(ships) || ships.length !== FLEET.length) {
    return fail('BAD_FLEET', 'Place every ship exactly once.');
  }
  const occupied = new Set();
  const valid = [];
  for (const { id, name, length } of FLEET) {
    const matches = ships.filter((ship) => ship?.id === id);
    if (matches.length !== 1) return fail('BAD_FLEET', 'Place every ship exactly once.');

    const { row, col, orientation, length: claimed = length } = matches[0];
    if (claimed !== length) return fail('WRONG_LENGTH', `${name} must be ${length} squares long.`);
    if (orientation !== 'H' && orientation !== 'V') {
      return fail('BAD_ORIENTATION', `${name} must be horizontal or vertical.`);
    }
    // Checked before building cells, so strings and fractions never reach the maths.
    if (!inBounds(row, col)) return fail('OUT_OF_BOUNDS', `${name} is off the grid.`);
    const cells = shipCells({ row, col, orientation }, length);
    const last = cells.at(-1);
    if (!inBounds(last.row, last.col)) return fail('OUT_OF_BOUNDS', `${name} is off the grid.`);

    for (const cell of cells) {
      const key = cellKey(cell.row, cell.col);
      if (occupied.has(key)) return fail('OVERLAP', `${name} overlaps another ship.`);
      occupied.add(key);
    }
    valid.push({ id, name, length, row, col, orientation, cells });
  }
  return { ok: true, ships: valid };
}

export function generateRandomFleet(rng = Math.random) {
  const pick = (n) => Math.floor(rng() * n);
  const occupied = new Set();
  return FLEET.map(({ id, name, length }) => {
    // Retries until the ship fits, so an rng that always returns the same number hangs here.
    for (;;) {
      const orientation = pick(2) ? 'V' : 'H';
      const along = pick(GRID_SIZE - length + 1);
      const across = pick(GRID_SIZE);
      const [row, col] = orientation === 'V' ? [along, across] : [across, along];
      const cells = shipCells({ row, col, orientation }, length);
      if (cells.some((c) => occupied.has(cellKey(c.row, c.col)))) continue;
      for (const c of cells) occupied.add(cellKey(c.row, c.col));
      return { id, name, length, row, col, orientation, cells };
    }
  });
}

export function createDefenderState(ships) {
  return {
    ships: ships.map((ship) => ({ ...ship, hits: 0 })),
    shots: new Map(), // cellKey -> { row, col, outcome }
  };
}

export const isSunk = (ship) => ship.hits >= ship.length;
// All the other player is ever allowed to know about a ship.
export const revealShip = ({ id, name, length, cells }) => ({ id, name, length, cells });

export function resolveShot(defenderState, row, col) {
  if (!inBounds(row, col)) return fail('OUT_OF_BOUNDS', 'That square is off the grid.');
  const { ships, shots } = defenderState;
  const key = cellKey(row, col);
  if (shots.has(key)) return fail('ALREADY_SHOT', 'You already fired there.');

  const ship = ships.find((s) => s.cells.some((c) => c.row === row && c.col === col));
  shots.set(key, { row, col, outcome: ship ? 'hit' : 'miss' });
  if (!ship) return { ok: true, outcome: 'miss', allSunk: false };

  ship.hits += 1;
  if (!isSunk(ship)) return { ok: true, outcome: 'hit', allSunk: false };

  // its earlier hits turn into 'sunk' as well
  for (const c of ship.cells) shots.get(cellKey(c.row, c.col)).outcome = 'sunk';
  return { ok: true, outcome: 'sunk', sunkShip: revealShip(ship), allSunk: ships.every(isSunk) };
}
