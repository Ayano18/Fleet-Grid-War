// International maritime signal flags, used to spell out a room code. The spoken
// names help when the code is read out over a call. Room codes never use O, 0, I or 1.
// Each flag is a rule that gives the colour of one pixel on a 30 by 24 grid.
import { sprite } from './art.js';

const [WIDTH, HEIGHT] = [30, 24];
const [R, B, Y, W, K] = ['#d1403a', '#28548f', '#fbd45a', '#fbf3dc', '#2b2137'];

const all = (colour) => () => colour;
const rows = (...colours) => (x, y) => colours[Math.floor((y * colours.length) / HEIGHT)];
const columns = (...colours) => (x) => colours[Math.floor((x * colours.length) / WIDTH)];
const quarters = (a, b, c, d) => (x, y) => (y < 12 ? [a, b] : [c, d])[x < 15 ? 0 : 1];
const box = (left, top, right, bottom, colour, under) => (x, y) => (
  x >= left && x < right && y >= top && y < bottom ? colour : under(x, y)
);
const upright = (colour, under, middle = 15) => (x, y) => (
  Math.abs(x + 0.5 - middle) < 3 || Math.abs(y + 0.5 - 12) < 3 ? colour : under
);
/** How far down each diagonal is at this column, to compare with y. */
const falling = (x) => (x + 0.5) * 0.8;
const rising = (x) => HEIGHT - falling(x);
const saltire = (colour, under) => (x, y) => (
  Math.min(Math.abs(y + 0.5 - falling(x)), Math.abs(y + 0.5 - rising(x))) < 3 ? colour : under
);

const FLAGS = {
  A: ['Alfa', columns(W, B), 'swallowtail'],
  B: ['Bravo', all(R), 'swallowtail'],
  C: ['Charlie', (x, y) => [B, W, R, W, B][Math.min(4, Math.floor(y / 4.8))]],
  D: ['Delta', box(0, 5, 30, 19, B, all(Y))],
  E: ['Echo', rows(B, R)],
  F: ['Foxtrot', (x, y) => (Math.abs(x + 0.5 - 15) * 0.8 + Math.abs(y + 0.5 - 12) < 12 ? R : W)],
  G: ['Golf', columns(Y, B, Y, B, Y, B)],
  H: ['Hotel', columns(W, R)],
  J: ['Juliett', rows(B, W, B)],
  K: ['Kilo', columns(Y, B)],
  L: ['Lima', quarters(Y, K, K, Y)],
  M: ['Mike', saltire(W, B)],
  N: ['November', (x, y) => ((Math.floor(x / 7.5) + Math.floor(y / 6)) % 2 ? W : B)],
  P: ['Papa', box(10, 8, 20, 16, W, all(B))],
  Q: ['Quebec', all(Y)],
  R: ['Romeo', upright(Y, R)],
  S: ['Sierra', box(10, 8, 20, 16, B, all(W))],
  T: ['Tango', columns(R, W, B)],
  U: ['Uniform', quarters(R, W, W, R)],
  V: ['Victor', saltire(R, W)],
  W: ['Whiskey', box(10, 8, 20, 16, R, box(5, 4, 25, 20, W, all(B)))],
  X: ['X-ray', upright(B, W)],
  Y: ['Yankee', (x, y) => ((x + y) % 10 < 5 ? Y : R)],
  Z: ['Zulu', (x, y) => {
    const underFalling = y + 0.5 > falling(x);
    const underRising = y + 0.5 > rising(x);
    if (underFalling) return underRising ? R : K;
    return underRising ? B : Y;
  }],
  2: ['Two', (x, y) => (Math.hypot(x + 0.5 - 11, y + 0.5 - 12) < 4 ? W : B), 'pennant'],
  3: ['Three', columns(R, W, B), 'pennant'],
  4: ['Four', upright(W, R, 11), 'pennant'],
  5: ['Five', columns(Y, B), 'pennant'],
  6: ['Six', rows(K, W), 'pennant'],
  7: ['Seven', rows(Y, R), 'pennant'],
  8: ['Eight', upright(R, W, 11), 'pennant'],
  9: ['Nine', quarters(W, K, R, Y), 'pennant'],
};

/** Whether a pixel is part of the cloth, `edge` pixels in from the outline. */
const SHAPES = {
  square: (x, y, edge) => x >= edge && x < WIDTH - edge && y >= edge && y < HEIGHT - edge,
  swallowtail: (x, y, edge) => SHAPES.square(x, y, edge)
    && x + edge * 2 < 22 + Math.abs(y + 0.5 - 12) * 0.67,
  pennant: (x, y, edge) => x >= edge && x < WIDTH - edge
    && Math.abs(y + 0.5 - 12) < 11.5 - x * 0.24 - edge,
};

function drawFlag(colourAt, shape) {
  return sprite(WIDTH, HEIGHT, (px) => {
    for (let y = 0; y < HEIGHT; y += 1) {
      for (let x = 0; x < WIDTH; x += 1) {
        if (SHAPES[shape](x, y, 0)) px(x, y, 1, 1, SHAPES[shape](x, y, 1) ? colourAt(x, y) : 'ink');
      }
    }
  });
}

/** One column per character: flag, character, spoken name. */
export function createCodeHoist(code) {
  return [...code].map((character) => {
    const [name, colourAt, shape = 'square'] = FLAGS[character];
    const item = document.createElement('li');
    const flag = drawFlag(colourAt, shape);
    flag.classList.add('flag');
    const letter = document.createElement('b');
    letter.textContent = character;
    const spoken = document.createElement('span');
    spoken.textContent = name;
    item.append(flag, letter, spoken);
    return item;
  });
}
