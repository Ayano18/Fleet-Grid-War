// Fleet placement: drag ships, or tap a ship and then a square, or use the keyboard.
// These checks are for quick feedback only. The server validates the fleet again.
import { createBoard, shipCells } from './boardView.js';
import { createShipElement } from './ships.js';

const DRAG_THRESHOLD = 6;
const $ = (id) => document.getElementById(id);

export function createPlacement({ onRandomize, onReady, onPlace }) {
  let fleet = [];
  let gridSize = 10;
  let placed = new Map(); // ship id -> { row, col, orientation }
  let selectedId = null;
  let orientation = 'H';
  let locked = false;
  let drag = null;
  let hover = null; // square under the mouse or keyboard focus
  let ignoreClick = false;

  const dock = $('dock');
  const board = createBoard($('placement-board'), { label: 'Your fleet placement', onCell });

  const lengthOf = (id) => fleet.find((s) => s.id === id).length;
  const flip = (o) => (o === 'H' ? 'V' : 'H');
  const at = (id, pos) => shipCells(pos, lengthOf(id));
  const visible = () => board.root.offsetParent !== null;

  function shipAt(row, col) {
    for (const [id, pos] of placed) {
      if (at(id, pos).some((c) => c.row === row && c.col === col)) return id;
    }
    return null;
  }

  function fits(id, pos) {
    return at(id, pos).every(({ row, col }) => {
      if (row < 0 || col < 0 || row >= gridSize || col >= gridSize) return false;
      const other = shipAt(row, col);
      return !other || other === id;
    });
  }

  /** Slides a position back onto the grid if the ship would stick out. */
  function clamp(id, pos) {
    const max = gridSize - lengthOf(id);
    const limit = (value, high) => Math.min(Math.max(value, 0), high);
    const vertical = pos.orientation === 'V';
    return {
      ...pos,
      row: limit(pos.row, vertical ? max : gridSize - 1),
      col: limit(pos.col, vertical ? gridSize - 1 : max),
    };
  }

  const positions = (ships) => new Map(ships.map((s) => (
    [s.id, { row: s.row, col: s.col, orientation: s.orientation }]
  )));
  const nextUnplaced = () => fleet.find((s) => !placed.has(s.id))?.id ?? null;
  const say = (text) => { $('placement-hint').textContent = text; };

  function defaultHint() {
    if (locked) return 'Fleet locked in.';
    if (!nextUnplaced()) return 'All ships placed. Drag to adjust, tap a ship twice to rotate it, or lock in your fleet.';
    return 'Drag each ship onto the grid, or tap a ship and then a square.';
  }

  function render() {
    const lifted = drag?.active ? drag.id : null;
    board.render({
      ships: fleet.filter((s) => placed.has(s.id) && s.id !== lifted).map((s) => ({ ...s, ...placed.get(s.id) })),
      selectedId: locked ? null : selectedId,
    });
    for (const button of dock.children) {
      const { id } = button.dataset;
      button.classList.toggle('placed', placed.has(id));
      button.setAttribute('aria-pressed', String(id === selectedId && !locked));
      button.disabled = locked;
    }
    for (const id of ['rotate', 'randomize', 'reset']) $(id).disabled = locked;
    $('ready').disabled = locked || Boolean(nextUnplaced());
    $('ready').textContent = locked ? 'Locked in. Waiting…' : 'Ready / Lock In';
    showPreview();
  }

  function showPreview() {
    if (drag?.active) {
      const pos = dragPosition();
      board.preview(pos ? at(drag.id, pos) : [], pos && fits(drag.id, pos));
    } else if (!locked && hover && selectedId && !placed.has(selectedId) && !shipAt(hover.row, hover.col)) {
      const pos = clamp(selectedId, { ...hover, orientation });
      board.preview(at(selectedId, pos), fits(selectedId, pos));
    } else {
      board.preview([]);
    }
  }

  function select(id) {
    selectedId = id;
    if (placed.has(id)) orientation = placed.get(id).orientation;
    say(defaultHint());
    render();
  }

  function put(id, pos) {
    if (!fits(id, pos)) {
      say('Another ship is in the way.');
      return false;
    }
    placed.set(id, { row: pos.row, col: pos.col, orientation: pos.orientation });
    say(defaultHint());
    onPlace();
    return true;
  }

  function rotate() {
    if (locked) return;
    if (drag?.active) {
      drag.orientation = flip(drag.orientation);
      drag.ghost.remove();
      drag.ghost = createGhost();
      moveGhost();
    } else if (selectedId && placed.has(selectedId)) {
      const pos = placed.get(selectedId);
      const turned = clamp(selectedId, { ...pos, orientation: flip(pos.orientation) });
      if (put(selectedId, turned)) orientation = turned.orientation;
      else say('No room to rotate there. Move the ship first.');
    } else {
      orientation = flip(orientation);
      say(`Placing ships ${orientation === 'V' ? 'vertically' : 'horizontally'}.`);
    }
    render();
  }

  function onCell(row, col) {
    if (locked || ignoreClick) return;
    const existing = shipAt(row, col);
    if (existing) {
      if (existing === selectedId) rotate();
      else select(existing);
      return;
    }
    if (!selectedId) return;
    if (put(selectedId, clamp(selectedId, { row, col, orientation }))) {
      selectedId = nextUnplaced() ?? selectedId;
    }
    render();
  }

  function clear() {
    placed = new Map();
    orientation = 'H';
    selectedId = nextUnplaced();
    say(defaultHint());
    render();
  }

  // --- Dragging (pointer events cover mouse, pen and touch) ----------------

  function dragPosition() {
    const { row, col } = board.squareAt(drag.x, drag.y);
    // Off the board entirely: no position. Slightly over an edge: slide back on.
    if (row < -1 || col < -1 || row > gridSize || col > gridSize) return null;
    const vertical = drag.orientation === 'V';
    return clamp(drag.id, {
      row: vertical ? row - drag.grab : row,
      col: vertical ? col : col - drag.grab,
      orientation: drag.orientation,
    });
  }

  function createGhost() {
    const { id, orientation: direction } = drag;
    const ghost = createShipElement({ id, length: lengthOf(id), orientation: direction });
    ghost.classList.add('ghost');
    document.body.append(ghost);
    return ghost;
  }

  function moveGhost() {
    const { ghost, grab, x, y } = drag;
    const length = lengthOf(drag.id);
    const square = board.squareSize();
    const vertical = drag.orientation === 'V';
    ghost.style.width = `${square * (vertical ? 1 : length)}px`;
    ghost.style.height = `${square * (vertical ? length : 1)}px`;
    ghost.style.left = `${x - square * (vertical ? 0.5 : grab + 0.5)}px`;
    ghost.style.top = `${y - square * (vertical ? grab + 0.5 : 0.5)}px`;
  }

  function beginDrag(event, id, grab) {
    if (locked || drag || event.button !== 0) return;
    drag = {
      id,
      grab,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      orientation: placed.get(id)?.orientation ?? orientation,
      active: false,
    };
  }

  function endDrag(drop) {
    if (!drag) return;
    const { id, active, ghost } = drag;
    const pos = active && drop ? dragPosition() : null;
    drag = null;
    if (!active) return; // a tap: the click handler deals with it
    ghost.remove();
    ignoreClick = true;
    setTimeout(() => { ignoreClick = false; }, 50);
    selectedId = id;
    if (pos) {
      if (put(id, pos)) orientation = pos.orientation;
    } else if (drop) {
      placed.delete(id); // dropped outside the grid: back to the dock
      say(defaultHint());
    }
    render();
  }

  board.root.addEventListener('pointerdown', (event) => {
    const square = board.positionOf(event.target);
    const id = square && shipAt(square.row, square.col);
    if (!id) return;
    const pos = placed.get(id);
    beginDrag(event, id, square.row - pos.row + square.col - pos.col);
  });
  window.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (!drag.active) {
      if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < DRAG_THRESHOLD) return;
      drag.active = true;
      drag.ghost = createGhost();
      render();
    }
    moveGhost();
    showPreview();
  });
  window.addEventListener('pointerup', (event) => {
    if (event.pointerId === drag?.pointerId) endDrag(true);
  });
  window.addEventListener('pointercancel', (event) => {
    if (event.pointerId === drag?.pointerId) endDrag(false);
  });

  // --- Hover, keyboard and buttons -----------------------------------------

  const setHover = (event) => {
    if (event.pointerType === 'touch') return;
    hover = board.positionOf(event.target);
    showPreview();
  };
  const clearHover = () => { hover = null; showPreview(); };
  board.root.addEventListener('pointerover', setHover);
  board.root.addEventListener('focusin', setHover);
  board.root.addEventListener('pointerleave', clearHover);
  board.root.addEventListener('focusout', clearHover);
  window.addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() !== 'r' || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!visible() || event.target.matches?.('input')) return;
    rotate();
  });
  $('rotate').addEventListener('click', rotate);
  $('randomize').addEventListener('click', onRandomize);
  $('reset').addEventListener('click', clear);
  $('ready').addEventListener('click', () => {
    onReady([...placed].map(([id, pos]) => ({ id, ...pos })));
  });

  function buildDock() {
    dock.replaceChildren(...fleet.map(({ id, name, length }) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'dock-ship';
      button.dataset.id = id;
      const hull = createShipElement({ id, length, orientation: 'H' });
      hull.style.setProperty('--squares', length);
      const text = document.createElement('span');
      text.textContent = `${name}, ${length}`;
      button.append(hull, text);
      button.addEventListener('click', () => { if (!ignoreClick) select(id); });
      button.addEventListener('pointerdown', (event) => {
        const box = hull.getBoundingClientRect();
        const grab = Math.floor(((event.clientX - box.left) / box.width) * length);
        beginDrag(event, id, Math.min(Math.max(grab, 0), length - 1));
      });
      return button;
    }));
  }

  return {
    /** Start fresh for a new room. */
    reset(newFleet, newGridSize) {
      fleet = newFleet;
      gridSize = newGridSize;
      locked = false;
      buildDock();
      clear();
    },
    /** A layout suggested by the server. Still editable. */
    setLayout(ships) {
      if (locked) return;
      endDrag(false);
      placed = positions(ships);
      selectedId = null;
      say(defaultHint());
      onPlace();
      render();
    },
    /** `ships` is the fleet the server has locked in, or null while still editing. */
    sync(ships) {
      const wasLocked = locked;
      locked = Boolean(ships);
      if (ships) placed = positions(ships);
      if (wasLocked !== locked) {
        if (locked) endDrag(false);
        say(defaultHint());
        render();
      }
    },
  };
}
