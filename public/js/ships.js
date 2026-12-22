// Pixel ships seen from above, 12 pixels per square, bow to the right or bow up.
import { sprite } from './art.js';

const SQUARE = 12;
const AFLOAT = { deck: 'pale', side: 'grey', dark: 'dark', mark: 'white', centre: 'red', steel: 'ink' };
const WRECK = { deck: '#5a3d4a', side: '#46303f', dark: '#3a2735', mark: '#6b4a55', centre: 'plum', steel: 'ink' };

/** A pointed hull, `half` pixels either side of the middle line. */
function hull(px, long, half, c) {
  const top = 6 - half;
  px(1, top, long - 6, half * 2, 'ink');
  px(long - 5, top + 1, 2, half * 2 - 2, 'ink');
  px(long - 3, top + 2, 1, half * 2 - 4, 'ink');
  px(long - 2, 5, 1, 2, 'ink');
  px(2, top + 1, long - 8, half * 2 - 2, c.deck);
  px(long - 6, top + 2, 2, half * 2 - 4, c.deck);
  px(long - 4, 5, 1, 2, c.deck);
  px(2, 4 + half, long - 8, 1, c.side);
}

/** A gun turret; `aim` is 1 for forward, -1 for aft. */
function turret(px, x, aim, c) {
  px(x - 2, 4, 4, 4, c.dark);
  px(x - 1, 5, 2, 1, c.deck);
  px(aim > 0 ? x + 2 : x - 5, 5, 3, 1, c.steel);
}

const DRAWINGS = {
  carrier(px, long, c) {
    px(1, 1, long - 2, 10, 'ink');
    px(22, 0, 24, 1, 'ink');
    px(2, 2, long - 4, 8, c.dark);
    px(23, 1, 22, 1, c.dark);
    for (let x = 4; x < long - 5; x += 5) px(x, 6, 3, 1, c.mark);
    px(33, 8, 10, 2, c.deck);
    px(36, 8, 3, 1, c.centre);
    for (const x of [6, 13, 20]) { // aircraft waiting on deck
      px(x, 3, 3, 1, c.mark);
      px(x + 1, 2, 1, 3, c.mark);
    }
  },
  battleship(px, long, c) {
    hull(px, long, 5, c);
    px(18, 3, 13, 6, c.side);
    px(27, 4, 4, 4, c.mark);
    px(28, 5, 2, 2, c.centre);
    turret(px, 8, -1, c);
    turret(px, 20, -1, c);
    turret(px, 35, 1, c);
  },
  cruiser(px, long, c) {
    hull(px, long, 4, c);
    px(15, 4, 6, 4, c.mark);
    px(17, 5, 2, 2, c.centre);
    turret(px, 10, -1, c);
    turret(px, 24, 1, c);
  },
  submarine(px, long, c) {
    hull(px, long, 3, { ...c, deck: c.dark, side: c.steel });
    px(17, 5, 7, 2, c.steel);
    px(18, 5, 2, 1, c.side);
    px(1, 2, 2, 8, 'ink');
  },
  destroyer(px, long, c) {
    hull(px, long, 3, c);
    px(5, 5, 4, 2, c.side);
    turret(px, 13, 1, c);
  },
};

export function createShipElement({ id, length, orientation, sunk = false }) {
  const long = length * SQUARE;
  const vertical = orientation === 'V';
  const el = document.createElement('div');
  el.className = `ship ${vertical ? 'vertical' : 'horizontal'}${sunk ? ' sunk' : ''}`;
  el.append(sprite(vertical ? SQUARE : long, vertical ? long : SQUARE, (px) => {
    const turned = (x, y, w, h, colour) => px(y, long - x - w, h, w, colour);
    DRAWINGS[id](vertical ? turned : px, long, sunk ? WRECK : AFLOAT);
  }));
  return el;
}
