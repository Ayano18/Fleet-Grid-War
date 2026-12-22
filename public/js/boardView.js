// Draws one 10x10 board. Used for placement, your fleet, the enemy's waters and
// the result screen. It only ever shows what the server sent.
import { createShipElement } from './ships.js';

const SIZE = 10;
const ARROWS = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

export const coord = (row, col) => `${'ABCDEFGHIJ'[row]}${col + 1}`;

export function shipCells({ row, col, orientation }, length) {
  return Array.from({ length }, (_, i) => (
    orientation === 'V' ? { row: row + i, col } : { row, col: col + i }
  ));
}

/** The server describes revealed enemy ships by their squares alone. */
export function shipFromCells({ id, length, cells }) {
  const [first, second] = cells;
  return { id, length, ...first, orientation: first.col === second.col ? 'V' : 'H' };
}

/** onCell(row, col) makes the board interactive (mouse, touch and keyboard). */
export function createBoard(root, { label, onCell = null, radar = false }) {
  root.classList.add('board');
  root.classList.toggle('radar', radar);
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', label);

  const place = (el, row, col) => {
    el.style.gridArea = `${row + 2} / ${col + 2}`;
    root.append(el);
  };
  const axis = { row: [], col: [] };
  for (let i = 0; i < SIZE; i += 1) {
    for (const [text, row, col, list] of [[i + 1, -1, i, axis.col], ['ABCDEFGHIJ'[i], i, -1, axis.row]]) {
      const mark = document.createElement('span');
      mark.className = 'axis';
      mark.textContent = text;
      mark.setAttribute('aria-hidden', 'true');
      list.push(mark);
      place(mark, row, col);
    }
  }

  const cells = [];
  for (let row = 0; row < SIZE; row += 1) {
    cells.push([]);
    for (let col = 0; col < SIZE; col += 1) {
      const cell = document.createElement(onCell ? 'button' : 'div');
      cell.className = 'cell';
      cell.dataset.row = row;
      cell.dataset.col = col;
      if (onCell) {
        cell.type = 'button';
        cell.tabIndex = row === 0 && col === 0 ? 0 : -1; // one tab stop, then arrow keys
        cell.setAttribute('aria-label', coord(row, col));
      }
      cells[row].push(cell);
      place(cell, row, col);
    }
  }
  const all = cells.flat();
  let drawn = new Map(); // ship elements on the board, by everything that affects their look

  const positionOf = (target) => {
    const cell = target.closest?.('.cell');
    return cell ? { row: Number(cell.dataset.row), col: Number(cell.dataset.col) } : null;
  };

  /** Lights up the letter and number of the square being aimed at. */
  const aim = (at) => {
    axis.row.forEach((mark, i) => mark.classList.toggle('on', i === at?.row));
    axis.col.forEach((mark, i) => mark.classList.toggle('on', i === at?.col));
  };

  if (onCell) {
    root.addEventListener('pointerover', (event) => {
      if (event.pointerType !== 'touch') aim(positionOf(event.target));
    });
    root.addEventListener('pointerleave', () => aim(null));
    root.addEventListener('focusout', () => aim(null));
    root.addEventListener('click', (event) => {
      const at = positionOf(event.target);
      if (at) onCell(at.row, at.col);
    });
    root.addEventListener('focusin', (event) => {
      const cell = event.target.closest('.cell');
      if (!cell) return;
      aim(positionOf(cell));
      for (const c of all) c.tabIndex = c === cell ? 0 : -1;
    });
    root.addEventListener('keydown', (event) => {
      const step = ARROWS[event.key];
      const at = positionOf(event.target);
      if (!step || !at) return;
      event.preventDefault();
      cells[at.row + step[0]]?.[at.col + step[1]]?.focus();
    });
  }

  return {
    root,
    positionOf,

    /** Which square is under a screen position, even outside the grid. */
    squareAt(x, y) {
      const box = cells[0][0].getBoundingClientRect();
      return { row: Math.floor((y - box.top) / box.height), col: Math.floor((x - box.left) / box.width) };
    },
    squareSize: () => cells[0][0].getBoundingClientRect().width,

    render({ ships = [], shots = [], selectedId = null }) {
      const occupied = new Set();
      const next = new Map();
      for (const ship of ships) {
        const selected = ship.id === selectedId;
        const key = [ship.id, ship.row, ship.col, ship.orientation, Boolean(ship.sunk), selected].join();
        // Unchanged ships keep their element, so the sinking flash plays only once.
        let el = drawn.get(key);
        if (!el) {
          el = createShipElement(ship);
          const vertical = ship.orientation === 'V';
          el.classList.toggle('selected', selected);
          el.style.gridArea = `${ship.row + 2} / ${ship.col + 2} / span ${vertical ? ship.length : 1} / span ${vertical ? 1 : ship.length}`;
          root.append(el);
        }
        next.set(key, el);
        for (const c of shipCells(ship, ship.length)) occupied.add(cells[c.row][c.col]);
      }
      for (const [key, el] of drawn) if (!next.has(key)) el.remove();
      drawn = next;

      const outcomes = new Map(shots.map((s) => [cells[s.row][s.col], s.outcome]));
      for (const cell of all) {
        const outcome = outcomes.get(cell);
        if (outcome) cell.dataset.outcome = outcome;
        else delete cell.dataset.outcome;
        cell.classList.toggle('has-ship', occupied.has(cell));
        if (onCell) {
          const { row, col } = positionOf(cell);
          cell.setAttribute('aria-label', outcome ? `${coord(row, col)}, ${outcome}` : coord(row, col));
        }
      }
    },

    preview(squares, valid) {
      for (const cell of all) delete cell.dataset.preview;
      for (const { row, col } of squares) {
        const cell = cells[row]?.[col];
        if (cell) cell.dataset.preview = valid ? 'ok' : 'bad';
      }
    },

    /** Plays the splash or explosion on squares that were just resolved. */
    impact(squares) {
      for (const { row, col } of squares) {
        const cell = cells[row][col];
        cell.classList.remove('impact');
        void cell.offsetWidth; // restart the animation
        cell.classList.add('impact');
      }
    },

    setActive(active) {
      root.classList.toggle('active', active);
      for (const cell of all) {
        if (onCell) cell.setAttribute('aria-disabled', String(!active || Boolean(cell.dataset.outcome)));
      }
    },
  };
}
