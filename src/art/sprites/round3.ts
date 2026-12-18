/**
 * Round 3 of the pixel art (v2, spec 6): sheep and the pen, the mill (body + separate sails) and
 * the dairy, potato / sunflower / strawberry, haflinger and appaloosa, the harvester and the new
 * icons. Same style as rounds 1-2 (see the header of round1.ts): PALETTE only, light from the
 * top-left, 1 px outline in a darker shade. Every map object has an `@winter` variant; the mill
 * sails turn, so they keep one look all year (white cloth on dark spars reads on snow too).
 *
 * Sizes: crops 32x24, buildings 64x48, sheep 16x16, horses 24x20 / foals 20x18, harvester 24x16
 * (toolbar icon like the tractor), icons 12x12, mill sails 35x35 (hub in the centre).
 */
import type { PixelSprite } from '../pixelmap';
import { get, grid, paint, put, sprite, stampAt, type Grid, type Mat } from './kit';
import { CLUMPS } from './round1';
import {
  APEX_X, barnDoor, blanketMask, building, crop, FOAL_MASK, HORSE_MASK, SNOW_ROOF, TRIM,
  type Breed, type BuildingSpec, type RoofLook,
} from './round2';

// ---------------------------------------------------------------------------------------------
// Crops 32x24 (stamps bottom-centre anchored; `@winter` = white tips, as in round 2)
// ---------------------------------------------------------------------------------------------

// potato: round dark-green bushes, white flowers; ripe = wilting tops and brown potatoes on the soil
const POTATO: string[][] = [
  ['.G.', 'GgG', '.D.'],
  ['.GG.', 'GggG', 'gDgD', '.DD.'],
  [
    '..w..w.',
    '.wyGwyw',
    'GgwgGwG',
    'gGgDgGg',
    '.gDgDg.',
    '..DDD..',
  ],
  [
    '...GaG...',
    '..aGAGa..',
    '...aOa...',
    '.BBB.....',
    'BstbBBBB.',
    '.BBBBstbB',
    '.....BBB.',
  ],
];

// sunflower: tall stalks; stage 2 a green bud, ripe = big yellow heads with brown seed centres
const SUNFLOWER: string[][] = [
  ['GG.GG', '..g..'],
  ['..G..', 'GGgGG', '.gDg.', '..D..', '..D..'],
  [
    '..gGg..',
    '..GgD..',
    '...D...',
    '.GgD...',
    'GggD...',
    '...DgG.',
    '...DggG',
    '.GgD...',
    '...D...',
    '...D...',
  ],
  [
    '..yoy..',
    '.yBBBo.',
    'yBbpbBy',
    'oBpbpBo',
    'yBbpbBy',
    '.oBBBy.',
    '..ygy..',
    '...D...',
    '.GgD...',
    'GggD...',
    '...DgG.',
    '...DggG',
    '.GgD...',
    '...D...',
    '...D...',
  ],
];
const SUNFLOWER_SPOTS: [number, number][] = [[11, 14], [21, 14], [6, 19], [16, 18], [26, 19], [11, 22], [21, 22]];

// strawberry: low leafy rosettes, white flowers, ripe = red berries with yellow seeds
const STRAWBERRY: string[][] = [
  ['G.G', 'GgG'],
  ['GG.GG', 'gGgGg', '.DgD.'],
  [
    '.w...w.',
    'wyw.wyw',
    '.wGGGw.',
    'GggGggG',
    '.gDgDg.',
    '..DDD..',
  ],
  [
    '..GG.GG..',
    '.GggGggG.',
    '..gDgDg..',
    '..g.D.g..',
    '.Ryr.Ryr.',
    '.rrr.rrr.',
    '..r...r..',
  ],
];

function cropSprites(): PixelSprite[] {
  const kinds: [string, string[][], [number, number][]][] = [
    ['potato', POTATO, CLUMPS],
    ['sunflower', SUNFLOWER, SUNFLOWER_SPOTS],
    ['strawberry', STRAWBERRY, CLUMPS],
  ];
  return kinds.flatMap(([name, stamps, spots]) =>
    [0, 1, 2, 3].flatMap((n) => [crop(name, n, stamps, spots, false), crop(name, n, stamps, spots, true)]));
}

// ---------------------------------------------------------------------------------------------
// Sheep 16x16, facing left: fluffy white wool, black face and legs. Mask: W wool, c curl shade,
// F face, E ear, Y eye, L near legs, h far legs. Winter: a knitted orange scarf (S).
// ---------------------------------------------------------------------------------------------

const SHEEP_MASK = [
  '................',
  '................',
  '................',
  '................',
  '......W.W.W.....',
  '.....WWWWWWWW...',
  '..EFWWWcWWWWWW..',
  '.FFFFWWWWWcWWWW.',
  '.FYFFWWcWWWWWcW.',
  '.FFFWWWWWWcWWWW.',
  '..FFWWcWWWWWWWW.',
  '....WWWWWWcWWW..',
  '.....WWWWWWWW...',
  '.....L.h..L.h...',
  '.....L.h..L.h...',
  '................',
];

const LAMB_MASK = [
  '................',
  '................',
  '................',
  '................',
  '................',
  '................',
  '................',
  '.......W.W......',
  '..EF..WWWWW.....',
  '.FFFFWWWcWWW....',
  '.FYFFWWWWWcWW...',
  '..FFWWcWWWWWW...',
  '....WWWWWWWW....',
  '.....L.h.L.h....',
  '.....L.h.L.h....',
  '................',
];

const SHEEP_MATS: Record<string, Mat | string> = {
  W: { fill: 'w', shade: 'P', line: 'E' },
  c: 'P',
  F: { fill: 'M', light: 'm', line: 'n' },
  E: { fill: 'M', line: 'n' },
  Y: 'w',
  L: { fill: 'n', line: 'k' },
  h: { fill: 'k', line: 'k' },
  S: { fill: 'o', light: 'y', shade: 'r', line: 'p' },
};

function withCells(mask: string[], cells: [number, number][], ch: string): string[] {
  const out = mask.map((r) => [...r]);
  for (const [x, y] of cells) out[y][x] = ch;
  return out.map((r) => r.join(''));
}

function sheepSprites(): PixelSprite[] {
  return [
    paint('sheep', 16, SHEEP_MASK, SHEEP_MATS),
    paint('sheep-young', 16, LAMB_MASK, SHEEP_MATS),
    paint('sheep@winter', 16, withCells(SHEEP_MASK, [[4, 7], [5, 7], [4, 8], [5, 8], [4, 9], [4, 10], [4, 11]], 'S'), SHEEP_MATS),
    paint('sheep-young@winter', 16, withCells(LAMB_MASK, [[5, 9], [5, 10], [6, 10], [4, 11], [4, 12]], 'S'), SHEEP_MATS),
  ];
}

// ---------------------------------------------------------------------------------------------
// Horses 24x20 / foals 20x18 on the round-2 masks: golden haflinger with a flaxen mane, white
// appaloosa with dark leopard spots. Winter: a blanket like the other breeds.
// ---------------------------------------------------------------------------------------------

export const BREEDS: Record<string, Breed> = {
  haflinger: {
    H: { fill: 'o', light: 't', shade: 'b', line: 'B' },
    h: { fill: 'b', shade: 'B', line: 'B' },
    M: { fill: 'w', light: 'w', shade: 's', line: 't' },
    W: { fill: 'w', line: 'B' },
    N: 'b',
    F: { fill: 'B', line: 'p' },
    S: 't',
  },
  appaloosa: {
    H: { fill: 'w', light: 'w', shade: 'P', line: 'E' },
    h: { fill: 'e', shade: 'E', line: 'E' },
    M: { fill: 'M', light: 'E', line: 'n' },
    W: { fill: 'w', line: 'E' },
    N: 'M',
    F: { fill: 'M', line: 'n' },
    S: 'n',
  },
};

// leopard spots (x, y), denser on the rump; the round-2 dapple cells ('S') are cleared first
export const HORSE_SPOTS: [number, number][] = [
  [5, 6], [8, 5], [10, 8], [12, 10], [13, 12], [14, 9], [16, 8], [16, 11], [17, 10], [18, 12],
  [19, 8], [19, 9], [20, 11], [15, 13], [17, 15], [10, 15],
];
const FOAL_SPOTS: [number, number][] = [[4, 4], [9, 8], [11, 7], [12, 9], [14, 7], [14, 8], [15, 9], [13, 10], [14, 12]];

const spotted = (mask: string[], spots: [number, number][]): string[] => {
  const out = mask.map((r) => [...r.replace(/S/g, 'H')]);
  for (const [x, y] of spots) if (out[y][x] === 'H') out[y][x] = 'S';
  return out.map((r) => r.join(''));
};

const BLANKETS: Record<string, Mat> = {
  haflinger: { fill: 'v', light: 'q', shade: 'p', line: 'p' },
  appaloosa: { fill: 'o', light: 'y', shade: 'b', line: 'B' },
};

function horseSprites(): PixelSprite[] {
  const out: PixelSprite[] = [];
  for (const [breed, b] of Object.entries(BREEDS)) {
    const mats = { ...b, k: 'k', K: BLANKETS[breed], T: TRIM };
    const adult = breed === 'appaloosa' ? spotted(HORSE_MASK, HORSE_SPOTS) : HORSE_MASK;
    const foal = breed === 'appaloosa' ? spotted(FOAL_MASK, FOAL_SPOTS) : FOAL_MASK;
    out.push(paint(`horse-${breed}`, 24, adult, mats));
    out.push(paint(`foal-${breed}`, 20, foal, mats));
    out.push(paint(`horse-${breed}@winter`, 24, blanketMask(adult, 7, 12, 10, 19), mats));
    out.push(paint(`foal-${breed}@winter`, 20, blanketMask(foal, 6, 9, 9, 15), mats));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Pen 64x48: low fieldstone walls, a golden thatched roof, a sheep looking over the half-door and
// a wooden hurdle along the side wall.
// ---------------------------------------------------------------------------------------------

/** Fieldstone courses 3 px high, joints offset every course; a lit pixel on some stones. */
function stone(x: number, k: number, base: string, joint: string, lit: string): string {
  const course = Math.floor(k / 3);
  const off = (x + course * 3) % 6;
  if (k % 3 === 0 || off === 0) return joint;
  return k % 3 === 2 && off === 1 ? lit : base;
}

const PEN: BuildingSpec = {
  wallH: 10,
  gable: (d) => Math.max(0, 10 - (d * 10) / 14),
  knee: null,
  front: (x, k) => (x === 31 ? 'e' : stone(x, k, 'e', 'E', 'w')),
  side: (x, k) => (x === 32 ? 'm' : stone(x, k, 'E', 'm', 'e')),
  wallOutline: 'M',
  details: ({ front, side }) => {
    // wooden door frame; a black-faced sheep looks over the closed bottom half
    front(13, 1, [
      'ppppppppp',
      'pBBBBBBBp',
      'pBBwwwBBp',
      'pBwwwwwBp',
      'pnnMMMnnp',
      'pBBMwMBBp',
      'pBBMMMBBp',
      'pBwwwwwBp',
      'pssssssst',
      'ptbtbtbtp',
      'pbtbtbtbp',
      'ppppppppp',
    ]);
    // small window in the gable (hay loft)
    front(16, 13, ['BBBBB', 'BnAnB', 'ByyyB', 'BBBBB']);
    // hurdle (two rails, posts) along the side wall
    side(35, 0, [
      't....t....t....t....t.',
      'ssssssssssssssssssssss',
      't....t....t....t....t.',
      'ssssssssssssssssssssss',
      'b....b....b....b....b.',
    ]);
    // shuttered window above the hurdle
    side(45, 6, ['BBBBBBB', 'BbnnnbB', 'BbnLnbB', 'BBBBBBB']);
  },
};
const PEN_ROOF: RoofLook = { face: 'y', line: 't', ridge: 's', trim: 'A', under: 'A', outline: 'O' };

// ---------------------------------------------------------------------------------------------
// Dairy 64x48: white plaster, blue roof and door, a cheese sign in the gable, milk cans outside.
// ---------------------------------------------------------------------------------------------

const MILK_CAN = ['.EE.', 'EwPE', '.wP.', 'ewPE', 'ewPE', 'ewPE', 'EEEE'];

const DAIRY: BuildingSpec = {
  wallH: 12,
  gable: (d) => Math.max(0, 10 - (d * 10) / 14),
  knee: null,
  front: (x, k) => (k <= 1 ? (x % 3 === 0 ? 'E' : 'e') : x === 31 ? 'P' : 'w'),
  side: (x, k) => (k <= 1 ? (x % 3 === 0 ? 'm' : 'E') : x === 32 ? 'w' : k % 4 === 0 ? 'e' : 'P'),
  wallOutline: 'E',
  details: ({ front, side, g, apexY }) => {
    front(10, 2, barnDoor(11, 9, 'i', 'l', 'L'));
    // cheese wedge sign in the gable: lit top, holes, ochre outline
    stampAt(g, APEX_X - 5, apexY + 3, [
      '.......AA.',
      '.....AAyyA',
      '...AAyyyyA',
      '.AAyyyyyyA',
      'AyysyyyyyA',
      'AyyytyyyyA',
      'AtyyyyytyA',
      'AyyyytyyyA',
      'AAAAAAAAAA',
    ]);
    // two windows with blue frames, milk cans under them
    side(37, 5, ['uuuuu', 'uLCLu', 'uCLCu', 'uuuuu']);
    side(50, 5, ['uuuuu', 'uLCLu', 'uCLCu', 'uuuuu']);
    side(44, 0, MILK_CAN);
    side(55, 0, MILK_CAN);
  },
};
const DAIRY_ROOF: RoofLook = { face: 'l', line: 'u', ridge: 'L', trim: 'L', under: 'u', outline: 'i' };

// ---------------------------------------------------------------------------------------------
// Mill 64x48: a tapered plastered tower on a stone plinth with a red boat-shaped cap, a door and
// flour sacks. The sails are a separate sprite (`mill-sails`, 35x35, hub in the centre) so the
// scene can turn them; their hub sits at (MILL_HUB) in the body sprite.
// ---------------------------------------------------------------------------------------------

export const MILL_HUB = { x: 32, y: 14 } as const;

function millBody(key: string, winter: boolean): PixelSprite {
  const W = 64;
  const H = 48;
  const g = grid(W, H);
  const mat = grid(W, H); // 't' tower, 's' stone, 'c' cap, 'x' detail: outline colour
  const cx = 32;
  const TOP = 12; // tower top (under the cap)
  const BASE = 35; // centre of the base ellipse
  const hwAt = (y: number) => 9 + ((y - TOP) * 6) / (BASE - TOP); // half width 9 -> 15
  const RY = 7; // base ellipse half height
  const bottomAt = (x: number) => BASE + Math.floor(RY * Math.sqrt(Math.max(0, 1 - ((x - cx + 0.5) / 15) ** 2)));
  for (let y = TOP; y <= BASE + RY; y++) {
    const hw = hwAt(Math.min(y, BASE));
    for (let x = Math.ceil(cx - hw); x < cx + hw; x++) {
      if (y > bottomAt(x)) continue;
      const u = (x - (cx - hw)) / (2 * hw); // 0 left (lit) .. 1 right (shade)
      const plinth = y >= bottomAt(x) - 3;
      let ch: string;
      if (plinth) {
        ch = stone(x, bottomAt(x) - y, u < 0.5 ? 'e' : 'E', u < 0.5 ? 'E' : 'm', 'w');
        put(mat, x, y, 's');
      } else {
        ch = u < 0.18 ? 's' : u < 0.62 ? 't' : u < 0.86 ? 'b' : 'B';
        put(mat, x, y, 't');
      }
      put(g, x, y, ch);
    }
  }
  // arched door at the front, dark inside, with a step
  const door = ['.BBBB.', 'BnnnnB', 'BnnnnB', 'BnbnnB', 'BnnnnB', 'BnnnnB', 'BnnnnB', 'BBBBBB'];
  door.forEach((row, dy) => [...row].forEach((ch, dx) => {
    if (ch === '.') return;
    put(g, 27 + dx, 33 + dy, ch); put(mat, 27 + dx, 33 + dy, 'x');
  }));
  // small windows on the tower (below the sails' reach on the right, one above the door)
  for (const [x0, y0] of [[39, 23], [22, 25]] as [number, number][]) {
    stampAt(g, x0, y0, ['BBB', 'BnB', 'BnB', 'BBB']);
  }
  // flour sacks by the door
  const SACK = ['..t..', '.wwP.', 'wwwPE', 'wywPE', '.EEE.'];
  for (const [x0, y0] of [[36, 38], [40, 39]] as [number, number][]) {
    SACK.forEach((row, dy) => [...row].forEach((ch, dx) => {
      if (ch === '.') return;
      put(g, x0 + dx, y0 + dy, ch); put(mat, x0 + dx, y0 + dy, 'x');
    }));
  }
  // cap: half ellipse over the tower top, shingle rows, brown curb ring at the bottom
  const CAP_Y = 13; // cap bottom (curb)
  const CAP_RX = 12.5;
  const CAP_RY = 11;
  for (let y = CAP_Y - CAP_RY; y <= CAP_Y + 1; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (x + 0.5 - cx) / CAP_RX;
      const dy = (y + 0.5 - CAP_Y) / CAP_RY;
      if (y <= CAP_Y && dx * dx + dy * dy > 1) continue;
      if (y > CAP_Y && Math.abs(dx) > 0.95) continue;
      const u = (dx + 1) / 2;
      let ch: string;
      if (y >= CAP_Y) ch = u < 0.3 ? 'b' : u < 0.8 ? 'B' : 'p'; // curb
      else if (winter) ch = (CAP_Y - y) % 3 === 0 ? 'P' : u < 0.7 ? 'w' : 'P';
      else ch = (CAP_Y - y) % 3 === 0 ? (u < 0.45 ? 'r' : 'p') : u < 0.35 ? 'R' : u < 0.8 ? 'r' : 'p';
      put(g, x, y, ch); put(mat, x, y, y >= CAP_Y ? 'x' : 'c');
    }
  }
  put(g, cx - 1, CAP_Y - CAP_RY - 1, 'B'); put(g, cx, CAP_Y - CAP_RY - 1, 'B'); // finial
  put(mat, cx - 1, CAP_Y - CAP_RY - 1, 'x'); put(mat, cx, CAP_Y - CAP_RY - 1, 'x');
  // hub socket (the sails sprite covers it while they turn)
  stampAt(g, MILL_HUB.x - 2, MILL_HUB.y - 2, ['.ppp.', 'pBBBp', 'pBnBp', 'pBBBp', '.ppp.']);
  if (winter) {
    // snow on the plinth ledge and the sacks
    for (let x = 0; x < W; x++) {
      for (let y = 0; y < H; y++) {
        if (get(mat, x, y) === 's' && get(mat, x, y - 1) === 't') { put(g, x, y, 'w'); break; }
      }
    }
  }
  // outline: opaque pixels touching transparency
  const opaque = (x: number, y: number) => get(g, x, y) !== '.';
  const edges: [number, number][] = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (opaque(x, y) && (!opaque(x - 1, y) || !opaque(x + 1, y) || !opaque(x, y - 1) || !opaque(x, y + 1))) edges.push([x, y]);
    }
  }
  const LINE: Record<string, string> = { t: 'p', s: 'M', c: winter ? 'E' : 'p', x: 'p' };
  for (const [x, y] of edges) put(g, x, y, LINE[get(mat, x, y)] ?? 'p');
  return sprite(key, g);
}

/** Four sails round a hub: a dark spar, a white cloth panel in a lattice frame on one side. */
function millSails(): PixelSprite {
  const N = 35;
  const C = 17;
  const g: Grid = grid(N, N);
  // the "up" arm; the others are exact 90-degree turns of it about the hub
  const arm = grid(N, N);
  for (let y = 0; y <= C - 3; y++) put(arm, C, y, 'B'); // spar
  for (let y = 1; y <= 12; y++) {
    for (let x = 10; x <= 16; x++) {
      const frame = x === 10 || y === 1 || y === 12;
      let ch = frame ? 'p' : (y - 1) % 3 === 0 ? 'e' : x === 13 ? 'P' : 'w';
      if (!frame && x === 16) ch = 'P';
      put(arm, x, y, ch);
    }
  }
  for (let y = 13; y <= C - 3; y++) put(arm, C - 1, y, 'p'); // stock
  for (let turn = 0; turn < 4; turn++) {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const ch = arm[y][x];
        if (ch === '.') continue;
        // rotate (x, y) by turn * 90 degrees clockwise about (C, C)
        let rx = x;
        let ry = y;
        for (let t = 0; t < turn; t++) { const nx = 2 * C - ry; ry = rx; rx = nx; }
        put(g, rx, ry, ch);
      }
    }
  }
  stampAt(g, C - 2, C - 2, ['.ppp.', 'pbtbp', 'ptBbp', 'pbbBp', '.ppp.']);
  return sprite('mill-sails', g);
}

// ---------------------------------------------------------------------------------------------
// Harvester 24x16 (toolbar icon), facing left: green combine, yellow reel, cab, unloading pipe.
// ---------------------------------------------------------------------------------------------

function harvesterSprite(): PixelSprite {
  const m = Array.from({ length: 16 }, () => new Array<string>(24).fill('.'));
  const fill = (x0: number, y0: number, x1: number, y1: number, ch: string) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) m[y][x] = ch;
  };
  const disc = (cx: number, cy: number, r: number, ch: string) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 24; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) m[y][x] = ch;
  };
  fill(6, 4, 21, 10, 'G'); // body
  fill(7, 1, 12, 4, 'G'); // cab
  fill(8, 2, 11, 4, 'C'); // window
  fill(15, 3, 18, 3, 'X'); // unloading pipe, folded back
  fill(18, 1, 19, 3, 'X');
  fill(3, 8, 6, 9, 'G'); // feeder
  disc(4, 6, 3.4, 'Y'); // reel with slats
  for (const [x, y] of [[4, 3], [4, 9], [1, 6], [7, 6], [4, 6]]) m[y][x] = 'A';
  fill(1, 10, 7, 11, 'Q'); // cutter bar
  disc(10.5, 11.5, 3.3, 'K'); // big front wheel
  disc(10.5, 11.5, 1.2, 'y');
  disc(19, 12.5, 2.3, 'K'); // rear wheel
  m[12][19] = 'y';
  return paint('harvester', 24, m.map((r) => r.join('')), {
    G: { fill: 'g', light: 'G', shade: 'D', line: 'c' },
    C: { fill: 'C', light: 'P', line: 'u' },
    Y: { fill: 'y', light: 'w', shade: 't', line: 'A' },
    Q: { fill: 'e', light: 'w', shade: 'E', line: 'm' },
    X: { fill: 'D', light: 'g', line: 'c' },
    K: { fill: 'n', light: 'M', line: 'k' },
    y: 'y',
    A: 'A',
  });
}

// ---------------------------------------------------------------------------------------------
// Icons 12x12 (painted from masks, outline outside)
// ---------------------------------------------------------------------------------------------

const SPEAKER = [
  '............',
  '............',
  '.....S......',
  '....SS......',
  '.KKSSS......',
  '.KKSSS......',
  '.KKSSS......',
  '.KKSSS......',
  '....SS......',
  '.....S......',
  '............',
  '............',
];
const SPEAKER_MATS: Record<string, Mat | string> = {
  K: { fill: 'M', light: 'E', line: 'n' },
  S: { fill: 'e', light: 'w', shade: 'E', line: 'n' },
};
const overlay = (base: string[], top: string[]): string[] =>
  base.map((row, y) => [...row].map((ch, x) => (top[y][x] !== '.' ? top[y][x] : ch)).join(''));

const ICONS: [string, string[], Record<string, Mat | string>][] = [
  ['icon-potato', [
    '............',
    '............',
    '.....G......',
    '....PGPP....',
    '..PPPPPPPP..',
    '.PPPPPPPkPP.',
    '.PkPPPPPPPP.',
    '.PPPPPkPPPP.',
    '..PPPPPPPkP.',
    '...PPPPPPP..',
    '............',
    '............',
  ], { P: { fill: 't', light: 's', shade: 'b', line: 'B' }, k: 'b', G: { fill: 'g', line: 'D' } }],
  ['icon-sunflower', [
    '............',
    '.....YY.....',
    '..Y.YYYY.Y..',
    '...YYYYYY...',
    '..YYCCCCYY..',
    '.YYYCpCpYYY.',
    '.YYYCCpCYYY.',
    '..YYCpCCYY..',
    '...YYYYYY...',
    '..Y.YYYY.Y..',
    '.....YY.....',
    '............',
  ], { Y: { fill: 'y', light: 'w', shade: 'o', line: 'A' }, C: { fill: 'B', light: 'b' }, p: 'p' }],
  ['icon-strawberry', [
    '............',
    '.....GG.....',
    '...GGGGGG...',
    '..RRGGGGRR..',
    '.RRwRRRRRRR.',
    '.RRRRyRRyRR.',
    '.RyRRRRRRRR.',
    '..RRRyRRyR..',
    '...RRRRRR...',
    '....RyRR....',
    '.....RR.....',
    '............',
  ], { R: { fill: 'r', light: 'R', shade: 'r', line: 'p' }, y: 'y', w: 'w', G: { fill: 'g', light: 'G', shade: 'D', line: 'c' } }],
  ['icon-wool', [
    '............',
    '....WWWW....',
    '..WWWWllWW..',
    '..WWWllWlW..',
    '.WWWlWWlWlW.',
    '.WWlWWlWWlW.',
    '.WlWWlWWlWW.',
    '.WlWlWWlWWW.',
    '..lWlWlWWW..',
    '..WlWlWWWWL.',
    '....WWWW.L..',
    '.......LL...',
  ], { W: { fill: 'w', shade: 'P', line: 'E' }, l: 'E', L: 'E' }],
  ['icon-flour', [
    '............',
    '....T..T....',
    '.....TT.....',
    '....WWWW....',
    '...WWWWWW...',
    '..WWWWWWWW..',
    '..WWWAyWWW..',
    '..WWAyAWWW..',
    '..WWWAWWWW..',
    '..WWWWWWWW..',
    '...WWWWWW...',
    '............',
  ], { W: { fill: 'w', light: 'w', shade: 'P', line: 'E' }, T: { fill: 't', line: 'b' }, A: 'A', y: 'y' }],
  ['icon-cheese', [
    '............',
    '............',
    '.........TT.',
    '.......TTTT.',
    '.....TTTTTT.',
    '...TTTTTTTT.',
    '.TTTTTTTTTT.',
    '.FFhFFFFFFF.',
    '.FFFFFFhFFF.',
    '.FhFFFFFFhF.',
    '.FFFFhFFFFF.',
    '............',
  ], { T: { fill: 'y', light: 's', line: 'A' }, F: { fill: 'y', shade: 't', line: 'A' }, h: 't' }],
  ['icon-orders', [
    '............',
    '....BBBB....',
    '.TTTBBBBTTT.',
    '.TPPPPPPPPT.',
    '.TPkkkkPPPT.',
    '.TPPPPPPPPT.',
    '.TPkkkkkPPT.',
    '.TPPPPPPPPT.',
    '.TPkkkPPPPT.',
    '.TPPPPPPPPT.',
    '.TTTTTTTTTT.',
    '............',
  ], { T: { fill: 'b', light: 't', shade: 'B', line: 'p' }, P: 'w', k: 'E', B: { fill: 'e', light: 'w', line: 'm' } }],
  ['icon-music-on', overlay(SPEAKER, [
    '............',
    '.........W..',
    '.......W..W.',
    '........W.W.',
    '.......W.W.W',
    '.......W.W.W',
    '.......W.W.W',
    '.......W.W.W',
    '........W.W.',
    '.......W..W.',
    '.........W..',
    '............',
  ]), { ...SPEAKER_MATS, W: 'l' }],
  ['icon-music-off', overlay(SPEAKER, [
    '............',
    '............',
    '............',
    '.......XX.XX',
    '........XXX.',
    '.........X..',
    '........XXX.',
    '.......XX.XX',
    '............',
    '............',
    '............',
    '............',
  ]), { ...SPEAKER_MATS, X: 'r' }],
];

function iconSprites(): PixelSprite[] {
  return ICONS.map(([key, mask, mats]) => paint(key, 12, mask, mats));
}

// ---------------------------------------------------------------------------------------------

export const ROUND3: PixelSprite[] = [
  ...cropSprites(),
  ...sheepSprites(),
  ...horseSprites(),
  building('bld-pen', PEN, PEN_ROOF, false),
  building('bld-pen@winter', PEN, SNOW_ROOF, true),
  building('bld-dairy', DAIRY, DAIRY_ROOF, false),
  building('bld-dairy@winter', DAIRY, SNOW_ROOF, true),
  millBody('bld-mill', false),
  millBody('bld-mill@winter', true),
  millSails(),
  harvesterSprite(),
  ...iconSprites(),
];

