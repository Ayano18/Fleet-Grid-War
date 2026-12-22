// The pixel art kit: one palette, a helper for drawing on small canvases, and the
// small pictures the stylesheet uses. Everything is drawn here, so there are no
// image files. styles.css shows each art pixel as a block of screen pixels.
export const PALETTE = {
  ink: '#2b2137', navy: '#183453', deep: '#20456b', sea: '#2b6a94', lite: '#3f8bb0', foam: '#c9ead9',
  white: '#fbf3dc', sand: '#eccf96', tan: '#c99a5b', grey: '#8d98a3', pale: '#c3cbc9', dark: '#566173',
  red: '#d1403a', orange: '#f08a3c', yellow: '#fbd45a', pink: '#e8786b', plum: '#7b3f61', skin: '#efb58a',
};

/** Makes a canvas and hands `draw` a pen: px(x, y, width, height, colour). */
export function sprite(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.setAttribute('aria-hidden', 'true');
  const context = canvas.getContext('2d');
  draw((x, y, w, h, colour) => {
    context.fillStyle = PALETTE[colour] ?? colour;
    context.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  });
  return canvas;
}

/** The same "random" numbers every time, so the sea does not change between visits. */
export function seeded(seed) {
  let value = seed;
  return () => {
    value = (value * 16807) % 2147483647;
    return value / 2147483647;
  };
}

/** A filled circle, or a ring when `inner` is given. */
export function disc(px, cx, cy, radius, colour, inner = -1) {
  for (let y = Math.floor(-radius); y <= radius; y += 1) {
    for (let x = Math.floor(-radius); x <= radius; x += 1) {
      const distance = Math.hypot(x + 0.5, y + 0.5);
      if (distance <= radius && distance > inner) px(cx + x, cy + y, 1, 1, colour);
    }
  }
}

/** Draws rows of text where each letter stands for one coloured pixel. */
function stencil(rows, colours) {
  return sprite(rows[0].length, rows.length, (px) => rows.forEach((row, y) => {
    [...row].forEach((letter, x) => { if (colours[letter]) px(x, y, 1, 1, colours[letter]); });
  }));
}

// --- The sea under a board: 12 pixels a square, lightly chequered ------------

function water(even, odd, ripple, seed) {
  const random = seeded(seed);
  return sprite(120, 120, (px) => {
    for (let i = 0; i < 100; i += 1) {
      const x = (i % 10) * 12;
      const y = Math.floor(i / 10) * 12;
      px(x, y, 12, 12, (i + Math.floor(i / 10)) % 2 ? odd : even);
      if (random() < 0.45) continue;
      const left = x + 1 + Math.floor(random() * 5);
      const top = y + 2 + Math.floor(random() * 8);
      px(left, top, 3, 1, ripple);
      px(left + 3, top - 1, 2, 1, ripple);
    }
  });
}

const openSea = () => {
  const random = seeded(9);
  return sprite(160, 160, (px) => {
    for (let i = 0; i < 40; i += 1) px(random() * 156, random() * 159, 3, 1, '#1f4163');
  });
};

// --- What a shot leaves behind -----------------------------------------------

const FLAME = [
  ['............', '....r..r....', '....rr.r....', '...rrrrrr...', '..rrrorrrr..', '..rroooorr..',
    '.rrrooyorrr.', '.rrooyyoorr.', '.rrooyyoorr.', '..rroyyorr..', '...rrrrrr...', '............'],
  ['............', '.....r......', '...r.rr.r...', '...rrrrrr...', '..rrrrorrr..', '..rroooorr..',
    '.rrroyoorrr.', '.rrooyyoorr.', '.rrooyyoorr.', '..rroyyorr..', '...rrrrrr...', '............'],
];
const fire = () => stencil(
  FLAME[0].map((row, i) => row + FLAME[1][i]),
  { r: 'red', o: 'orange', y: 'yellow' },
);

const splash = () => sprite(12, 12, (px) => {
  disc(px, 6, 6, 4, 'foam', 3);
  px(5, 5, 2, 2, 'foam');
});

/** Four frames, 24 pixels each: a flash that swells, reddens and breaks up. */
const burst = () => sprite(96, 24, (px) => {
  disc(px, 12, 12, 4, 'white');
  disc(px, 36, 12, 8, 'orange');
  disc(px, 36, 12, 5, 'yellow');
  disc(px, 60, 12, 11, 'red', 6);
  disc(px, 60, 12, 8, 'orange', 5);
  for (const [x, y, size] of [[2, 4, 3], [17, 2, 4], [10, 0, 2], [20, 13, 3], [1, 14, 4], [15, 19, 3], [7, 20, 2]]) px(72 + x, y, size, size, 'dark');
});

/** Four frames: a column of water goes up, falls back and leaves a ring. */
const plume = () => sprite(96, 24, (px) => {
  px(11, 9, 2, 5, 'foam');
  px(34, 2, 4, 12, 'foam');
  px(33, 5, 1, 7, 'lite');
  px(31, 12, 10, 2, 'foam');
  disc(px, 60, 12, 7, 'foam', 5.6);
  for (const [x, y] of [[54, 3], [65, 2], [51, 7], [68, 6]]) px(x, y, 2, 2, 'foam');
  for (let i = 0; i < 12; i += 1) px(84 + Math.cos(i * 0.524) * 10, 12 + Math.sin(i * 0.524) * 10, 1, 1, 'foam');
});

// --- The captain. Left half only; the right half is its mirror image ---------

const FACE = [
  '......kkkkkk',
  '....kkwwwwww',
  '..kkwwwwwwww',
  '.kwwwwwwwwyy',
  '.kwwwwwwwyyy',
  '.kwwwwwwwwyy',
  '..kttwwwwwwy',
  '..kbbbbbbbbb',
  '..kyyyyyyyyy',
  '..kkkkkkkkkk',
  '..khnkkkkkkk',
  '..khhnnnnnnn',
  '.ksshshhhsss',
  '.kssssskksss',
  '.kshsssskssk',
  '..khhssssssn',
  '..khhwwsssnn',
  '...khwwwwwww',
  '...kwwwwwwww',
  '...kwwwwkkkk',
  '....kwwwwwww',
  '..kkkkwwwwww',
  'kkbbbbkkwwww',
  'bbybbbbbkkkk',
];
const LOSING = { 12: '.ksshsssshhs', 13: '.kssssssssss', 14: '.kshssskkkss', 19: '...kwwwkwwww', 18: '...kwwwwkkkk' };
const captain = (changes = {}) => stencil(
  FACE.map((row, i) => changes[i] ?? row).map((row) => row + [...row].reverse().join('')),
  { k: 'ink', w: 'white', y: 'yellow', t: 'sand', b: 'deep', h: 'pale', n: 'tan', s: 'skin' },
);

/** Hands the pictures to the stylesheet as custom properties. */
export function installArt() {
  const pictures = {
    'open-sea': openSea(),
    'water-dark': water('#1f4469', '#28527b', '#34719a', 5),
    'water-light': water('#3a83a9', '#4590b4', '#6bb0c9', 11),
    fire: fire(),
    splash: splash(),
    burst: burst(),
    plume: plume(),
    captain: captain(),
    'captain-losing': captain(LOSING),
  };
  for (const [name, canvas] of Object.entries(pictures)) {
    document.documentElement.style.setProperty(`--${name}`, `url(${canvas.toDataURL()})`);
  }
}
