/**
 * Round 5 of the pixel art (v3b, spec 6): the barracks, hired workers, their need bubbles, the
 * job icons and the farmer's field marker. Same style as rounds 1-4 (PALETTE only, light from the
 * top-left, 1 px outline in a darker shade of each material).
 *
 * Sizes: barracks 64x48 (+@winter, built with the round-2 `building`); workers 12x20, facing
 * right (the renderer flips them for left), feet on the bottom row's outline; bubbles 12x12 (a
 * white speech bubble, tail down in the middle, drawn above the worker's head); icons and the
 * field marker 12x12.
 *
 * Workers: four looks that differ by headwear, hair and clothes (hat = straw hat, red shirt,
 * denim overalls; scarf = ginger ponytail, red striped scarf, green sweater; cap = blue cap,
 * blond, orange shirt; beret = purple beret, black hair, Breton stripes) x four frames (idle,
 * walk0 = near leg forward, walk1 = near leg back, work = bent over a hoe).
 */
import type { WorkerLook, WorkerNeed } from '../../core/types';
import type { PixelSprite } from '../pixelmap';
import { get, paint, put, type Mat } from './kit';
import { building, SNOW_ROOF, type BuildingSpec, type RoofLook } from './round2';

// ---------------------------------------------------------------------------------------------
// Barracks 64x48: a half-timbered bunkhouse (cream plaster, dark beams), a terracotta tiled roof
// with a stone chimney, a plank door with a lantern, curtained windows with flower boxes and a
// woodpile by the side wall.
// ---------------------------------------------------------------------------------------------

const BARRACKS_WALL_H = 12;

function barracksSpec(winter: boolean): BuildingSpec {
  const flowers = winter ? 'wwwwwww' : 'qGyGqGy';
  const box = winter ? 'PPPPPPP' : 'gDgDgDg';
  return {
    wallH: BARRACKS_WALL_H,
    gable: (d) => Math.max(0, 11 - (d * 11) / 14),
    knee: null,
    // lit gable end: stone plinth, beams (sill, middle rail, top plate, posts), cream plaster
    front: (x, k) => {
      if (k <= 1) return x % 3 === 0 ? 'E' : 'e';
      if (x === 31) return 'b';
      if (k === 2 || k === 7 || k === BARRACKS_WALL_H) return 'B';
      if (x === 9 || x === 25) return 'B';
      if (k > BARRACKS_WALL_H && x === 18) return 'B'; // king post in the gable
      // braces in the outer lower panels
      if (k > 2 && k < 7 && ((x >= 5 && x <= 8 && x - 4 === k - 2) || (x >= 26 && x <= 30 && 30 - x === k - 3))) return 'B';
      return 's';
    },
    // shaded long wall: same frame in darker wood, plaster in shade
    side: (x, k) => {
      if (k <= 1) return x % 3 === 0 ? 'm' : 'E';
      if (x === 32) return 'b';
      if (k === 2 || k === 8 || k === BARRACKS_WALL_H) return 'p';
      if (x === 42 || x === 51 || x === 60) return 'p';
      return 't';
    },
    wallOutline: 'p',
    details: ({ front, side, g, apexY }) => {
      // plank door with a little window and a brass knob
      front(14, 2, [
        'ppppppp',
        'pbtbtbp',
        'pbLuLbp',
        'pbuLubp',
        'pbtbtbp',
        'pbtbtyp',
        'pbtbtbp',
        'pbtbtbp',
        'pbtbtbp',
      ]);
      // lantern beside the door
      front(23, 6, ['.p.', 'pyp', 'pop', '.p.']);
      // small window in the gable, under the ridge
      ['BBBBB', 'BLuLB', 'BuLuB', 'BBBBB'].forEach((row, dy) => [...row].forEach((ch, dx) => put(g, 16 + dx, apexY + 4 + dy, ch)));
      // two curtained windows (red curtains) with flower boxes under them
      for (const x0 of [35, 44]) {
        side(x0, 4, ['ppppppp', 'prLuLrp', 'pruLurp', 'ppppppp']);
        side(x0, 2, [flowers, box]);
      }
      // woodpile at the back corner: log ends (light rings) stacked by the wall
      side(53, 0, [
        '..BtB..',
        '.BtBtB.',
        'BtBtBtB',
        'BtBtBtB',
      ]);
      if (winter) side(53, 4, ['..www..', '.wwwww.']);
    },
  };
}

const BARRACKS_ROOF: RoofLook = { face: 'o', line: 'b', ridge: 't', trim: 't', under: 'B', outline: 'B' };

/** Stone chimney with a dark cap, drawn over the finished roof (with its own outline). */
function addChimney(sp: PixelSprite, winter: boolean): PixelSprite {
  const g = sp.rows.map((r) => [...r]);
  const CHIMNEY = winter
    ? ['MwwwwM', 'MwwwwM', 'MMMMMM', 'MeEeEM', 'MEeEeM', 'MeEeEM', 'MEeEeM', 'MeEeEM']
    : ['MMMMMM', 'MmnnmM', 'MMMMMM', 'MeEeEM', 'MEeEeM', 'MeEeEM', 'MEeEeM', 'MeEeEM'];
  const x0 = 38;
  const y0 = 3;
  CHIMNEY.forEach((row, dy) => [...row].forEach((ch, dx) => { if (ch !== '.') put(g, x0 + dx, y0 + dy, ch); }));
  // the chimney's foot sits in the roof: shade one row of tiles under it
  for (let dx = 0; dx < 6; dx++) if (get(g, x0 + dx, y0 + CHIMNEY.length) !== '.') put(g, x0 + dx, y0 + CHIMNEY.length, winter ? 'P' : 'b');
  return { ...sp, rows: g.map((r) => r.join('')) };
}

function barracks(winter: boolean): PixelSprite {
  const key = `bld-barracks${winter ? '@winter' : ''}`;
  return addChimney(building(key, barracksSpec(winter), winter ? SNOW_ROOF : BARRACKS_ROOF, winter), winter);
}

// ---------------------------------------------------------------------------------------------
// Workers 12x20, facing right. A frame is a body mask (torso, arm, legs; head rows left empty),
// then the head stamped at its origin, then the look's headwear on top. Mask chars:
// F skin, k eye, A hair, S shirt, s near arm (sleeve), Q hand, X overalls bib / shirt,
// P near leg, p far leg, O near boot, o far boot, T hoe handle, M hoe blade,
// H/h/r headwear materials, Z/z scarf.
// ---------------------------------------------------------------------------------------------

export const WORKER_LOOKS = ['hat', 'scarf', 'cap', 'beret'] as const satisfies readonly WorkerLook[];
export const WORKER_FRAMES = ['idle', 'walk0', 'walk1', 'work'] as const;
export type WorkerFrame = (typeof WORKER_FRAMES)[number];
export const WORKER_SIZE = { w: 12, h: 20 } as const;

const HEAD = [
  'AAAA..',
  'AFFFF.',
  'AFFkF.',
  'AFFFFF',
  '.FFFF.',
];

interface Frame { body: string[]; head: [number, number] }

const FRAMES: Record<WorkerFrame, Frame> = {
  idle: {
    head: [4, 3],
    body: [
      '............',
      '............',
      '............',
      '............',
      '............',
      '............',
      '............',
      '............',
      '....SSSSS...',
      '....SSssS...',
      '....SSssS...',
      '....XXssX...',
      '....XXssX...',
      '....PPQQP...',
      '....PPPPP...',
      '.....PPP....',
      '.....PPP....',
      '.....PPP....',
      '.....OOOO...',
      '............',
    ],
  },
  // near leg forward (right), near arm swung back
  walk0: {
    head: [4, 3],
    body: [
      '............',
      '............',
      '............',
      '............',
      '............',
      '............',
      '............',
      '............',
      '....SSSSS...',
      '....SsSSS...',
      '....sSSSS...',
      '...ssXXXX...',
      '...QXXXXX...',
      '....PPPPP...',
      '....ppPPP...',
      '...pp..PP...',
      '...pp...PP..',
      '..pp....PP..',
      '..oo....OOO.',
      '............',
    ],
  },
  // near leg back, near arm swung forward
  walk1: {
    head: [4, 3],
    body: [
      '............',
      '............',
      '............',
      '............',
      '............',
      '............',
      '............',
      '............',
      '....SSSSS...',
      '....SSSsS...',
      '....SSSSs...',
      '....XXXXss..',
      '....XXXXXQ..',
      '....PPPPP...',
      '....PPPpp...',
      '...PP..pp...',
      '...PP...pp..',
      '..PP....pp..',
      '..OO....ooo.',
      '............',
    ],
  },
  // bent over a hoe: back rounded, head forward and down, both hands on the handle, blade on the ground
  work: {
    head: [5, 5],
    body: [
      '............',
      '............',
      '............',
      '............',
      '............',
      '............',
      '............',
      '............',
      '............',
      '............',
      '..SSSSSS..T.',
      '..SSSSSssQ..',
      '..XXXXX..Q..',
      '...PPPP..T..',
      '...PPPP..T..',
      '..pPPPP..T..',
      '..pp.PP..T..',
      '..pp.PP..T..',
      '..oo.OOOMMM.',
      '............',
    ],
  },
};

interface Look {
  hair: Mat;
  shirt: Mat;
  pants: Mat;
  overalls: boolean; // bib X in the pants colour (else shirt)
  stripes?: Mat; // Breton stripes: every other shirt row
  wear: [number, number, string][]; // headwear / scarf cells relative to the head origin
  wearMats: Record<string, Mat | string>;
}

const SKIN: Mat = { fill: 's', shade: 't', line: 'b' };
const BOOT: Mat = { fill: 'B', light: 'b', line: 'p' };
const BOOT_FAR: Mat = { fill: 'p', line: 'n' };
const HANDLE: Mat = { fill: 't', light: 's', line: 'B' };
const BLADE: Mat = { fill: 'e', light: 'w', shade: 'E', line: 'M' };

/** Row strings -> [dx, dy, ch] cells, with the top-left of `src` at (dx0, dy0). */
const cellsOf = (dx0: number, dy0: number, src: string[]): [number, number, string][] =>
  src.flatMap((row, dy) => [...row].flatMap((ch, dx) => (ch === '.' ? [] : [[dx0 + dx, dy0 + dy, ch] as [number, number, string]])));

const LOOKS: Record<WorkerLook, Look> = {
  // wide-brimmed straw hat with a red band
  hat: {
    hair: { fill: 'B', light: 'b', line: 'p' },
    shirt: { fill: 'R', shade: 'r', line: 'p' },
    pants: { fill: 'l', light: 'L', shade: 'u', line: 'i' },
    overalls: true,
    wear: cellsOf(-2, -2, [
      '...HHH...',
      '..HrrrH..',
      'HHHHHHHH.',
    ]),
    wearMats: { H: { fill: 'y', shade: 't', line: 'A' }, r: 'r' },
  },
  // no hat: a ginger ponytail and a red-and-white scarf with its end blowing back
  scarf: {
    hair: { fill: 'o', light: 't', shade: 'b', line: 'B' },
    shirt: { fill: 'g', light: 'G', shade: 'D', line: 'c' },
    pants: { fill: 'b', light: 't', shade: 'B', line: 'p' },
    overalls: false,
    wear: [
      [-1, 1, 'A'], [-1, 2, 'A'], [-2, 2, 'A'], // ponytail
      ...cellsOf(-2, 4, [
        '...ZzZZ',
        '.ZzZZzZ',
        'Zz.....',
        'z......',
      ]),
    ],
    wearMats: { Z: { fill: 'R', shade: 'r', line: 'p' }, z: { fill: 'w', shade: 'P', line: 'p' } },
  },
  // blue baseball cap, bill to the front
  cap: {
    hair: { fill: 'y', shade: 't', line: 'A' },
    shirt: { fill: 'o', light: 't', shade: 'b', line: 'B' },
    pants: { fill: 'E', light: 'e', shade: 'm', line: 'M' },
    overalls: false,
    wear: cellsOf(0, -1, [
      '.HHH...',
      'HHHHHhh',
    ]),
    wearMats: { H: { fill: 'l', light: 'L', shade: 'u', line: 'i' }, h: { fill: 'u', line: 'i' } },
  },
  // flat purple beret tilted back, with a little stalk
  beret: {
    hair: { fill: 'n', line: 'k' },
    shirt: { fill: 'w', shade: 'P', line: 'i' },
    stripes: { fill: 'l', shade: 'u', line: 'i' },
    pants: { fill: 'i', light: 'u', line: 'n' },
    overalls: false,
    wear: cellsOf(-2, -2, [
      '....H..',
      '.HHHHHH',
      'HHHHHH.',
    ]),
    wearMats: { H: { fill: 'v', light: 'q', line: 'p' } },
  },
};

function worker(look: WorkerLook, frame: WorkerFrame): PixelSprite {
  const L = LOOKS[look];
  const f = FRAMES[frame];
  const m = f.body.map((r) => [...r]);
  const set = (x: number, y: number, ch: string) => { if (y >= 0 && y < m.length && x >= 0 && x < m[0].length) m[y][x] = ch; };
  const [hx, hy] = f.head;
  HEAD.forEach((row, dy) => [...row].forEach((ch, dx) => { if (ch !== '.') set(hx + dx, hy + dy, ch); }));
  for (const [dx, dy, ch] of L.wear) set(hx + dx, hy + dy, ch);
  if (L.stripes) {
    m.forEach((row, y) => row.forEach((ch, x) => { if ((ch === 'S' || ch === 'X') && y % 2 === 1) row[x] = 'Y'; }));
  }
  const shirtShade: Mat = { fill: L.shirt.shade ?? L.shirt.fill, line: L.shirt.line };
  const pantsFar: Mat = { fill: L.pants.shade ?? L.pants.fill, line: L.pants.line };
  return paint(`worker-${look}-${frame}`, WORKER_SIZE.w, m.map((r) => r.join('')), {
    F: SKIN, Q: SKIN, k: 'k', A: L.hair,
    S: L.shirt, s: L.stripes ? { fill: 'u', line: 'i' } : shirtShade, X: L.overalls ? L.pants : L.shirt, Y: L.stripes ?? L.shirt,
    P: L.pants, p: pantsFar, O: BOOT, o: BOOT_FAR, T: HANDLE, M: BLADE,
    ...L.wearMats,
  });
}

// ---------------------------------------------------------------------------------------------
// Need bubbles 12x12: a white speech bubble (tail down, centred) with a tiny picture inside.
// The picture area is 8x7 at (2, 1).
// ---------------------------------------------------------------------------------------------

export const BUBBLES = ['feed', 'input', 'coins', 'sick', 'sleep', 'contract'] as const satisfies readonly WorkerNeed[];
type BubbleKind = (typeof BUBBLES)[number];

const BUBBLE = [
  '............',
  '..WWWWWWWW..',
  '.WWWWWWWWWW.',
  '.WWWWWWWWWW.',
  '.WWWWWWWWWW.',
  '.WWWWWWWWWW.',
  '.WWWWWWWWWW.',
  '..WWWWWWWW..',
  '....WWW.....',
  '.....W......',
  '............',
  '............',
];

const PICTURES: Record<BubbleKind, string[]> = {
  // wheat sheaf: three ears, a red band, stalks spread at the foot
  feed: [
    '........',
    '..yyyy..',
    '.yyAyyy.',
    'yyyyyAyy',
    'bbbbbbbb',
    'bBBBBBBb',
    '.bbbbbb.',
  ],
  // grain sack, tied at the top, a few grains spilt
  input: [
    '..b..b..',
    '...bb...',
    '..bttb..',
    '.bttttb.',
    '.btyytb.',
    '.bttttb.',
    '..bbbb..',
  ],
  coins: [
    '..AAAA..',
    '.AyyyyA.',
    'AywttyyA',
    'AytyyyyA',
    'AytyyyyA',
    '.AyttyA.',
    '..AAAA..',
  ],
  sick: [
    '...rr...',
    '...rr...',
    '.rrrrrr.',
    '.rrrrrr.',
    '...rr...',
    '...rr...',
    '........',
  ],
  sleep: [
    '.....lll',
    '......l.',
    'llll.lll',
    '...l....',
    '..l.....',
    '.l......',
    'llll....',
  ],
  contract: [
    '..iiii..',
    '.ii..ii.',
    '.....ii.',
    '....ii..',
    '...ii...',
    '........',
    '...ii...',
  ],
};

const BUBBLE_MAT: Mat = { fill: 'w', shade: 'P', line: 'M' };
const FIXED: Record<string, string> = Object.fromEntries([...'yAtrbBliw'].map((c) => [c, c]));

function bubble(kind: BubbleKind): PixelSprite {
  const m = BUBBLE.map((r) => [...r]);
  PICTURES[kind].forEach((row, dy) => [...row].forEach((ch, dx) => { if (ch !== '.') m[1 + dy][2 + dx] = ch; }));
  return paint(`bubble-${kind}`, 12, m.map((r) => r.join('')), { W: BUBBLE_MAT, ...FIXED });
}

// ---------------------------------------------------------------------------------------------
// Icons 12x12: worker (head in a straw hat), jobs (animals = cow face, farmer = sprout in a furrow,
// miller = windmill), and the farmer's field marker (a stake with a yellow pennant).
// ---------------------------------------------------------------------------------------------

const ICONS: [string, string[], Record<string, Mat | string>][] = [
  ['icon-worker', [
    '............',
    '....HHHH....',
    '...HrrrrH...',
    '.HHHHHHHHHH.',
    '...AFFFFA...',
    '...FkFFkF...',
    '...FFFFFF...',
    '....FqqF....',
    '...SSFFSS...',
    '..SSSSSSSS..',
    '..SSSSSSSS..',
    '............',
  ], { H: { fill: 'y', shade: 't', line: 'A' }, r: 'r', A: 'B', F: SKIN, k: 'k', q: 'R', S: { fill: 'R', shade: 'r', line: 'p' } }],
  ['icon-job-animals', [
    '............',
    '.hh......hh.',
    '..hWWWWWWh..',
    '.EWWkWWkWWE.',
    '..WWWWWWWW..',
    '..WKKWWWWW..',
    '..WKKWWWWW..',
    '...NNNNNN...',
    '...NnNNnN...',
    '...NNNNNN...',
    '............',
    '............',
  ], {
    W: { fill: 'w', shade: 'P', line: 'M' }, K: 'n', k: 'k', h: { fill: 's', shade: 't', line: 'b' },
    E: { fill: 'e', line: 'M' }, N: { fill: 'q', light: 'R', shade: 'R', line: 'r' }, n: 'r',
  }],
  ['icon-job-farmer', [
    '............',
    '.......GGG..',
    '..GG..GGGG..',
    '.GGGG.GGG...',
    '..GGGgGG....',
    '.....g......',
    '.....g......',
    '..SSSSSSSS..',
    '.SsSSsSSsSS.',
    '.SSSSSSSSSS.',
    '............',
    '............',
  ], { G: { fill: 'G', shade: 'g', line: 'D' }, g: 'D', S: { fill: 'b', light: 't', shade: 'B', line: 'p' }, s: 'B' }],
  ['icon-job-miller', [
    '.X.......X..',
    '..X.....X...',
    '...X.R.X....',
    '....XRX.....',
    '.....C......',
    '....XWX.....',
    '...XWWWX....',
    '..X.WdW.X...',
    '.X.WWWWW.X..',
    '...WWnWW....',
    '...WWnWW....',
    '............',
  ], { X: { fill: 'b', light: 't', line: 'p' }, C: { fill: 'e', line: 'M' }, R: { fill: 'R', shade: 'r', line: 'p' }, W: { fill: 'w', shade: 'P', line: 'E' }, d: 'L', n: 'B' }],
  ['mark-farmer', [
    '............',
    '...PYYYY....',
    '...PYYyY....',
    '...PYYY.....',
    '...PYY......',
    '...P........',
    '...P........',
    '...P........',
    '...P........',
    '...P........',
    '..ggg.......',
    '............',
  ], { P: { fill: 'b', light: 't', line: 'p' }, Y: { fill: 'y', light: 'w', shade: 'o', line: 'r' }, y: 'g', g: { fill: 'g', light: 'G', line: 'D' } }],
];

function iconSprites(): PixelSprite[] {
  return ICONS.map(([key, mask, mats]) => paint(key, 12, mask, mats));
}

// ---------------------------------------------------------------------------------------------

export const ROUND5: PixelSprite[] = [
  barracks(false),
  barracks(true),
  ...WORKER_LOOKS.flatMap((look) => WORKER_FRAMES.map((frame) => worker(look, frame))),
  ...BUBBLES.map((k) => bubble(k)),
  ...iconSprites(),
];
