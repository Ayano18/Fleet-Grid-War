// The bot plays by the same rules as a person: it is told the outcome of its own
// shots and nothing else. It is never handed the opponent's board, at any level.
import { FLEET, GRID_SIZE } from './config.js';
import { cellKey, inBounds, shipCells } from './gameLogic.js';

/**
 * easy    random shots, never follows up a hit
 * normal  random search, then chases a ship once it hits one
 * hard    checkerboard search, then chases (Hunt/Target)
 * brutal  fires where the remaining ships have the most ways to fit
 * insane  aims like brutal, and fires again after every hit
 *
 * Insane differs by rule, not by aim: brutal already gets nearly all there is from
 * what it is allowed to know, and simulating whole fleets measured no better.
 */
export const BOT_DIFFICULTIES = Object.freeze(['easy', 'normal', 'hard', 'brutal', 'insane']);

const TOTAL = GRID_SIZE * GRID_SIZE;
const AXES = [
  { row: 0, col: 1 },
  { row: 1, col: 0 },
];
const fromKey = (key) => ({ row: Math.floor(key / GRID_SIZE), col: key % GRID_SIZE });

/** Every way a ship of each length can lie on an empty grid, as lists of cell keys. */
const PLACEMENTS = new Map([...new Set(FLEET.map((s) => s.length))].map((length) => {
  const list = [];
  for (let key = 0; key < TOTAL; key += 1) {
    for (const orientation of ['H', 'V']) {
      const cells = shipCells({ ...fromKey(key), orientation }, length);
      if (inBounds(cells.at(-1).row, cells.at(-1).col)) list.push(cells.map((c) => cellKey(c.row, c.col)));
    }
  }
  return [length, list];
}));

export class BotAI {
  constructor({ difficulty = 'hard', rng = Math.random } = {}) {
    this.difficulty = difficulty;
    this.firesAgainAfterHit = difficulty === 'insane';
    this.rng = rng;
    this.tried = new Set();
    this.openHits = []; // hits on ships that are still afloat
    this.afloat = FLEET.map(({ id, length }) => ({ id, length }));
    this.queue = []; // normal and hard: squares worth trying next; empty means hunting
    this.parity = rng() < 0.5 ? 0 : 1; // hard: which checkerboard colour to hunt on
  }

  /** Picks an untried square, or null once the whole grid has been used. */
  nextShot() {
    const shot = this.#choose();
    if (shot) this.tried.add(cellKey(shot.row, shot.col));
    return shot;
  }

  /** Feeds back what the server announced: { row, col, outcome, sunkShip }. */
  recordResult({ row, col, outcome, sunkShip }) {
    this.tried.add(cellKey(row, col));
    if (outcome !== 'miss') this.openHits.push({ row, col });
    if (sunkShip) {
      const gone = new Set(sunkShip.cells.map((c) => cellKey(c.row, c.col)));
      this.openHits = this.openHits.filter((c) => !gone.has(cellKey(c.row, c.col)));
      this.afloat = this.afloat.filter((ship) => ship.id !== sunkShip.id);
    }
    // Sinking a ship leaves no open hits, so this clears the queue. The exception
    // is a hit on a second, touching ship, which is still worth chasing.
    if (this.difficulty === 'normal' || this.difficulty === 'hard') this.queue = this.#targetCells();
  }

  #choose() {
    const open = this.#openCells();
    if (this.difficulty === 'brutal' || this.difficulty === 'insane') {
      return this.#best(this.#countFits()) ?? this.#pick(open);
    }
    if (this.queue.length) return this.#pick(this.queue);
    const sameColour = open.filter((c) => (c.row + c.col) % 2 === this.parity);
    return this.#pick(this.difficulty === 'hard' && sameColour.length ? sameColour : open);
  }

  #pick(cells) {
    return cells.length ? cells[Math.floor(this.rng() * cells.length)] : null;
  }

  /** The untried square with the highest score, ties broken at random. */
  #best(scores) {
    let top = 0;
    let keys = [];
    for (let key = 0; key < TOTAL; key += 1) {
      if (scores[key] <= 0 || this.tried.has(key) || scores[key] < top) continue;
      if (scores[key] > top) keys = [];
      top = scores[key];
      keys.push(key);
    }
    return this.#pick(keys.map(fromKey));
  }

  #isOpen({ row, col }) {
    return inBounds(row, col) && !this.tried.has(cellKey(row, col));
  }

  #openCells() {
    return Array.from({ length: TOTAL }, (_, key) => fromKey(key)).filter((c) => this.#isOpen(c));
  }

  // --- normal and hard -----------------------------------------------------

  #targetCells() {
    const hitKeys = new Set(this.openHits.map((c) => cellKey(c.row, c.col)));
    const isHit = (c) => inBounds(c.row, c.col) && hitKeys.has(cellKey(c.row, c.col));

    // Two or more hits in a line: lock onto that axis and try its open ends.
    let best = { length: 1, ends: [] };
    for (const start of this.openHits) {
      for (const d of AXES) {
        const before = { row: start.row - d.row, col: start.col - d.col };
        if (isHit(before)) continue; // not the first hit of this line
        let end = start;
        let length = 0;
        while (isHit(end)) {
          length += 1;
          end = { row: end.row + d.row, col: end.col + d.col };
        }
        const ends = [before, end].filter((c) => this.#isOpen(c));
        if (length > best.length && ends.length) best = { length, ends };
      }
    }
    if (best.ends.length) return best.ends;

    // A lone hit, or a line blocked at both ends (touching ships): try neighbours.
    const neighbours = new Map();
    for (const { row, col } of this.openHits) {
      for (const d of AXES) {
        for (const sign of [-1, 1]) {
          const c = { row: row + sign * d.row, col: col + sign * d.col };
          if (this.#isOpen(c)) neighbours.set(cellKey(c.row, c.col), c);
        }
      }
    }
    return [...neighbours.values()];
  }

  // --- brutal and insane ---------------------------------------------------

  /**
   * For each ship still afloat, every position that fits the results so far. A
   * position made only of hits is ruled out: that ship would have been called sunk.
   */
  #possiblePositions(hits) {
    const isPossible = (keys) => {
      let hitCount = 0;
      for (const key of keys) {
        if (hits.has(key)) hitCount += 1;
        else if (this.tried.has(key)) return false; // a miss, or part of a wreck
      }
      return hitCount < keys.length;
    };
    return this.afloat.map(({ length }) => PLACEMENTS.get(length).filter(isPossible));
  }

  /** Scores each square by how many positions cover it, one ship at a time. */
  #countFits() {
    const scores = new Float64Array(TOTAL);
    const hits = new Set(this.openHits.map((c) => cellKey(c.row, c.col)));
    for (const list of this.#possiblePositions(hits)) {
      for (const keys of list) {
        const covered = keys.filter((key) => hits.has(key)).length;
        if (hits.size && !covered) continue; // finish the damaged ship first
        const weight = 10 ** Math.max(0, covered - 1);
        for (const key of keys) scores[key] += weight;
      }
    }
    return scores;
  }
}
