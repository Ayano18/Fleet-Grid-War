import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FLEET } from '../src/config.js';
import {
  createDefenderState, generateRandomFleet, inBounds, resolveShot, validateFleet,
} from '../src/gameLogic.js';

// Every ship horizontal, one per row, starting at column 0.
const fleet = () => FLEET.map(({ id }, row) => ({ id, row, col: 0, orientation: 'H' }));
const defender = () => createDefenderState(validateFleet(fleet()).ships);
/** A legal fleet with one ship changed. */
const withShip = (index, changes) => fleet().map((s, i) => (i === index ? { ...s, ...changes } : s));
const codeOf = (ships) => validateFleet(ships).code;

describe('inBounds', () => {
  it('accepts whole numbers from 0 to 9 only', () => {
    assert.ok(inBounds(0, 0));
    assert.ok(inBounds(9, 9));
    for (const bad of [-1, 10, 1.5, '1', NaN, Infinity, null, undefined, {}, [1]]) {
      assert.equal(inBounds(bad, 0), false);
      assert.equal(inBounds(0, bad), false);
    }
  });
});

describe('validateFleet', () => {
  it('accepts a legal fleet, including ships that touch', () => {
    const result = validateFleet(fleet());
    assert.ok(result.ok);
    assert.deepEqual(result.ships.map((s) => s.cells.length), [5, 4, 3, 3, 2]);
  });

  it('accepts ships that end exactly on the edge', () => {
    assert.ok(validateFleet(withShip(0, { col: 5 })).ok);
    assert.ok(validateFleet(withShip(4, { row: 8, col: 9, orientation: 'V' })).ok);
  });

  it('rejects ships that run off the grid', () => {
    assert.equal(codeOf(withShip(0, { col: 6 })), 'OUT_OF_BOUNDS');
    assert.equal(codeOf(withShip(4, { row: 9, col: 9, orientation: 'V' })), 'OUT_OF_BOUNDS');
    assert.equal(codeOf(withShip(0, { row: -1 })), 'OUT_OF_BOUNDS');
  });

  it('rejects positions that are not whole numbers', () => {
    for (const row of ['0', 1.5, null, undefined, NaN, {}]) {
      assert.equal(codeOf(withShip(0, { row })), 'OUT_OF_BOUNDS');
    }
  });

  it('rejects overlaps', () => {
    assert.equal(codeOf(withShip(4, { row: 0, col: 4, orientation: 'V' })), 'OVERLAP');
  });

  it('rejects wrong lengths but accepts the right one', () => {
    assert.equal(codeOf(withShip(0, { length: 1 })), 'WRONG_LENGTH');
    assert.equal(codeOf(withShip(0, { length: '5' })), 'WRONG_LENGTH');
    assert.ok(validateFleet(withShip(0, { length: 5 })).ok);
  });

  it('rejects unknown orientations', () => {
    for (const orientation of ['h', 'horizontal', '', null, undefined]) {
      assert.equal(codeOf(withShip(0, { orientation })), 'BAD_ORIENTATION');
    }
  });

  it('rejects missing, duplicate, extra and unknown ships', () => {
    assert.equal(codeOf(fleet().slice(1)), 'BAD_FLEET');
    assert.equal(codeOf(withShip(1, { id: 'carrier' })), 'BAD_FLEET');
    assert.equal(codeOf([...fleet(), { id: 'destroyer', row: 9, col: 0, orientation: 'H' }]), 'BAD_FLEET');
    assert.equal(codeOf(withShip(0, { id: 'rowboat' })), 'BAD_FLEET');
  });

  it('rejects malformed payloads without throwing', () => {
    for (const bad of [undefined, null, 5, 'x', {}, { length: 5 }, [], Array(5).fill(null), Array(5).fill('x')]) {
      assert.equal(codeOf(bad), 'BAD_FLEET');
    }
  });
});

describe('generateRandomFleet', () => {
  it('always produces a valid fleet', () => {
    for (let i = 0; i < 500; i += 1) assert.ok(validateFleet(generateRandomFleet()).ok);
  });
});

describe('resolveShot', () => {
  it('reports a miss, and a hit without saying what was hit', () => {
    const state = defender();
    assert.deepEqual(resolveShot(state, 9, 9), { ok: true, outcome: 'miss', allSunk: false });
    assert.deepEqual(resolveShot(state, 0, 0), { ok: true, outcome: 'hit', allSunk: false });
  });

  it('rejects illegal and repeat shots without changing anything', () => {
    const state = defender();
    for (const [row, col] of [[10, 0], [0, -1], [0.5, 0], ['0', 0], [undefined, undefined]]) {
      assert.equal(resolveShot(state, row, col).code, 'OUT_OF_BOUNDS');
    }
    resolveShot(state, 0, 0);
    assert.equal(resolveShot(state, 0, 0).code, 'ALREADY_SHOT');
    assert.equal(state.shots.size, 1);
    assert.equal(state.ships[0].hits, 1);
  });

  it('reveals a ship on its last square and marks all of it as sunk', () => {
    const state = defender();
    assert.equal(resolveShot(state, 4, 0).outcome, 'hit');
    assert.deepEqual(resolveShot(state, 4, 1), {
      ok: true,
      outcome: 'sunk',
      sunkShip: {
        id: 'destroyer', name: 'Destroyer', length: 2, cells: [{ row: 4, col: 0 }, { row: 4, col: 1 }],
      },
      allSunk: false,
    });
    assert.deepEqual([...state.shots.values()].map((s) => s.outcome), ['sunk', 'sunk']);
  });

  it('reports allSunk only when the last ship goes down', () => {
    const state = defender();
    const results = state.ships.flatMap((s) => s.cells).map((c) => resolveShot(state, c.row, c.col).allSunk);
    assert.equal(results.pop(), true);
    assert.ok(results.every((won) => won === false));
  });
});
