// The title screen: a battleship at anchor in front of a dithered sunset. It is
// redrawn a few times a second, like an old console, and only while it is visible.
import { disc, PALETTE, seeded } from './art.js';

const FRAME_MS = 280;
const SHIP_WIDTH = 158;
const SKY = ['#3b3a67', '#6b4775', '#b2586f', '#e8786b', '#f5a45d', '#fbd47a'];
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]; // 4x4 dither order

/** `panel()` returns the visible menu window; the ship is placed to stay clear of it. */
export function createScene(canvas, panel) {
  const context = canvas.getContext('2d');
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  let backdrop = null; // everything that does not move
  let layout = null;
  let frame = 0;
  let timer = null;

  const penFor = (target) => (x, y, w, h, colour) => {
    target.fillStyle = PALETTE[colour] ?? colour;
    target.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  };
  const px = penFor(context);

  /** Works out the pixel size and where the horizon and ship go. */
  function measure() {
    const box = canvas.getBoundingClientRect();
    const menu = panel().getBoundingClientRect();
    if (!box.width || !box.height) return false;
    const beside = window.innerWidth >= 1000; // same breakpoint as styles.css
    const scale = beside ? 4 : 2;
    const width = Math.ceil(box.width / scale);
    const height = Math.ceil(box.height / scale);
    const menuRight = (menu.right - box.left) / scale;
    const horizon = beside
      ? Math.round(Math.min(height, window.innerHeight / scale) * 0.56)
      : Math.round((menu.top - box.top) / scale) - 26;
    const middle = beside ? (menuRight + width) / 2 : width / 2;
    layout = {
      width,
      height,
      horizon,
      shipX: Math.round(beside ? Math.max(menuRight + 8, middle - SHIP_WIDTH / 2) : middle - SHIP_WIDTH / 2),
    };
    return true;
  }

  function paintBackdrop() {
    const { width, height, horizon, shipX } = layout;
    backdrop = document.createElement('canvas');
    backdrop.width = width;
    backdrop.height = height;
    const target = backdrop.getContext('2d');
    const pen = penFor(target);

    // One four-pixel-wide strip of sky, repeated across
    const strip = document.createElement('canvas');
    strip.width = 4;
    strip.height = horizon;
    const stripPen = penFor(strip.getContext('2d'));
    for (let y = 0; y < horizon; y += 1) {
      const position = (y / horizon) * (SKY.length - 1);
      const band = Math.floor(position);
      for (let x = 0; x < 4; x += 1) {
        const next = (position - band) * 16 > BAYER[(y % 4) * 4 + x];
        stripPen(x, y, 1, 1, SKY[Math.min(SKY.length - 1, band + (next ? 1 : 0))]);
      }
    }
    target.fillStyle = target.createPattern(strip, 'repeat-x');
    target.fillRect(0, 0, width, horizon);

    disc(pen, shipX + 92, horizon - 4, 17, '#fdeeb0');
    const clouds = [[-24, 0.3, 44], [40, 0.24, 52], [56, 0.2, 28], [118, 0.5, 40], [170, 0.34, 34]];
    for (const [x, y, length] of clouds) {
      const [left, top] = [shipX + x, horizon * y];
      pen(left, top, length, 3, 'pink');
      pen(left + 4, top - 2, length - 12, 2, 'pink');
      pen(left + 6, top - 2, length - 22, 1, '#f5b08a');
    }

    const bands = [[0, '#d5735f'], [4, 'plum'], [10, '#3c4a78'], [32, 'deep']];
    for (const [top, colour] of bands) pen(0, horizon + top, width, height - horizon - top, colour);
    const random = seeded(9);
    const glints = Math.round((width * (height - horizon)) / 130);
    for (let i = 0; i < glints; i += 1) {
      const depth = random() * (height - horizon - 2);
      const colour = [[10, 'pink'], [34, '#56679a'], [Infinity, 'sea']].find(([limit]) => depth < limit)[1];
      pen(random() * width, horizon + 1 + depth, 3 + (random() * Math.min(depth, 90)) / 8, 1, colour);
    }
    paintShip((x, y, w, h, colour) => pen(shipX + x, horizon + y, w, h, colour));
  }

  /** Side view, bow to the right. y is measured from the horizon. */
  function paintShip(s) {
    // hull
    for (let i = 0; i < 16; i += 1) s(i * 0.6, 10 + i, 156 - i * 1.6, 1, i < 10 ? '#4b4a68' : '#7d2f45');
    s(0, 9, SHIP_WIDTH, 1, 'ink');
    s(6, 10, 142, 1, '#8a86a0');
    for (let x = 14; x < 140; x += 9) s(x, 14, 1, 1, 'yellow');
    s(146, 9, 2, 5, 'ink'); // anchor chain
    // superstructure
    s(46, -2, 54, 11, '#5f5d7e');
    s(46, -2, 54, 1, '#a9a3b8');
    s(54, -12, 32, 10, '#6f6d90');
    s(54, -12, 32, 1, '#a9a3b8');
    for (let x = 57; x < 83; x += 4) s(x, -9, 2, 2, 'yellow');
    s(62, -24, 14, 12, '#5f5d7e');
    s(58, -22, 22, 2, '#8a86a0');
    for (let x = 64; x < 74; x += 3) s(x, -18, 2, 1, 'yellow');
    s(66, -38, 6, 14, '#4b4a68');
    s(60, -34, 18, 1, 'ink');
    s(68, -52, 2, 14, 'ink');
    // funnel
    s(88, -16, 9, 14, '#4b4a68');
    s(88, -16, 9, 3, 'ink');
    s(88, -11, 9, 1, '#8a86a0');
    // guns
    for (const [x, y, aim] of [[104, 2, 1], [121, 2, 1], [104, -4, 1], [26, 2, -1]]) {
      s(x, y, 14, 7, '#6f6d90');
      s(x, y, 14, 1, '#a9a3b8');
      s(aim > 0 ? x + 14 : x - 15, y + 2, 15, 1, 'ink');
      s(aim > 0 ? x + 14 : x - 15, y + 4, 15, 1, 'ink');
    }
    s(12, 3, 1, 6, 'ink');
  }

  function paint() {
    const { shipX, horizon, width } = layout;
    context.drawImage(backdrop, 0, 0);
    // flag, waving
    const wave = frame % 2;
    px(shipX + 70, horizon - 52, 6, 6, 'red');
    px(shipX + 76, horizon - 52 + wave, 6, 6, 'red');
    px(shipX + 74, horizon - 50, 2, 2, 'white');
    px(shipX + 76, horizon - 50 + wave, 2, 2, 'white');
    // smoke, drifting the way the flag points
    for (let i = 0; i < 6; i += 1) {
      const age = (i + (frame % 8) / 8) / 6;
      disc(px, Math.round(shipX + 92 + age * age * 46), Math.round(horizon - 20 - age * 34), 2 + age * 6, age > 0.6 ? '#7a5674' : '#5a4a6e');
    }
    // foam along the hull, and the sun on the water
    const random = seeded(31 + (frame % 4));
    for (let i = 0; i < 34; i += 1) px(shipX + 4 + random() * 146, horizon + 24 + random() * 3, 4, 1, 'foam');
    for (let i = 0; i < 16; i += 1) px(shipX + 78 + random() * 22, horizon + 29 + i * 2, 6 + random() * 12, 1, '#fbd47a');
    for (let i = 0; i < 12; i += 1) px(random() * width, horizon + 34 + random() * 60, 4, 1, 'lite');
  }

  function refresh() {
    if (!timer || !measure()) return;
    canvas.width = layout.width;
    canvas.height = layout.height;
    paintBackdrop();
    paint();
  }

  new ResizeObserver(refresh).observe(canvas);

  return {
    refresh,
    setVisible(visible) {
      canvas.hidden = !visible;
      if (visible === Boolean(timer)) return;
      clearInterval(timer);
      timer = null;
      if (!visible) return;
      timer = setInterval(() => {
        if (!backdrop || still.matches || document.hidden) return;
        frame += 1;
        paint();
      }, FRAME_MS);
      refresh();
    },
  };
}
