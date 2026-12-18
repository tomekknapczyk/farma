/**
 * Round 4 of the real pixel art (v3a, spec 6): the riding arena, the jump mini-game (side-view
 * horses, fences, season backgrounds), horse gear overlays and the horse-care icons. Same style
 * as rounds 1-3 (PALETTE only, light from the top-left, 1 px darker outline).
 *
 * Sizes: arena 64x48 (+@winter); side-view horse frames 32x24; fences 16x18 / 24x18;
 * backgrounds 320x120 (tile horizontally); gear overlays 24x20 (map, on the adult horse sprite)
 * and 32x24 (side view, on any frame); icons 12x12. See `../sideView.ts` for the mini-game
 * manifest (ground line, hoof rows, fence pole rows).
 *
 * Gear overlays are greyscale templates (w fill, e shade, M/E dark lines): the scene tints them
 * with the GEAR colour (multiply), so white becomes the full colour and grey a darker shade.
 */
import type { PixelSprite } from '../pixelmap';
import { SIDE_BREEDS, SIDE_VIEW } from '../sideView';
import { get, grid, paint, put, sprite, type Grid, type Mat } from './kit';
import { BLANKETS as BLANKETS2, BREEDS as BREEDS2, FRIESIAN_MASK, HORSE_MASK, TRIM, type Breed } from './round2';
import { BREEDS as BREEDS3 } from './round3';

// ---------------------------------------------------------------------------------------------
// Arena 64x48: a sand riding ring (2x2 footprint) with a white fence, bunting on the back rails,
// a pennant on the back corner post and a red-and-white jump with flower boxes in the middle.
// ---------------------------------------------------------------------------------------------

/** Diamond "radius" of a pixel centre in the 2x2 footprint (top corner at y 16, bottom at 48): 1 = edge. */
const footR = (x: number, y: number): number => Math.abs(x + 0.5 - 32) / 32 + Math.abs(y + 0.5 - 32) / 16;

const FENCE_R = 0.86;
const fenceCorners = {
  top: [32, 32 - 16 * FENCE_R], left: [32 - 32 * FENCE_R, 32], right: [32 + 32 * FENCE_R, 32], bottom: [32, 32 + 16 * FENCE_R],
} as const;

/** Ground y of the fence line at column x on one of the four edges. */
function edgeY(edge: 'tl' | 'tr' | 'bl' | 'br', x: number): number {
  const { top, left, right, bottom } = fenceCorners;
  const lerp = (a: readonly number[], b: readonly number[]) => a[1] + ((x + 0.5 - a[0]) * (b[1] - a[1])) / (b[0] - a[0]);
  if (edge === 'tl') return Math.round(lerp(left, top));
  if (edge === 'tr') return Math.round(lerp(top, right));
  if (edge === 'bl') return Math.round(lerp(left, bottom));
  return Math.round(lerp(bottom, right));
}

interface ArenaLook { sand: string; sandLight: string; rake: string; speck: string; track: string; rim: string; snow: boolean }
const ARENA_SUMMER: ArenaLook = { sand: 't', sandLight: 's', rake: 's', speck: 'A', track: 'A', rim: 'b', snow: false };
const ARENA_WINTER: ArenaLook = { sand: 'P', sandLight: 'w', rake: 'w', speck: 'e', track: 'e', rim: 'E', snow: true };

const BUNTING = ['R', 'y', 'L', 'q', 'G'];

function fenceEdge(g: Grid, edge: 'tl' | 'tr' | 'bl' | 'br', x0: number, x1: number, look: ArenaLook, gate?: [number, number]): void {
  for (let x = x0; x <= x1; x++) {
    if (gate && x >= gate[0] && x <= gate[1]) continue;
    const y = edgeY(edge, x);
    // two rails (white, grey shadow under each) and a 2 px post every 7 px
    put(g, x, y - 4, 'w'); put(g, x, y - 3, 'e');
    put(g, x, y - 1, 'w'); put(g, x, y, 'e');
    if (look.snow) put(g, x, y - 5, 'w');
  }
  const posts: number[] = [];
  for (let x = x0; x <= x1; x += 10) posts.push(x);
  if (posts[posts.length - 1] !== x1) posts.push(x1);
  if (gate) posts.push(gate[0] - 1, gate[1] + 1);
  for (const x of posts) {
    if (gate && x >= gate[0] && x <= gate[1]) continue;
    const y = edgeY(edge, x);
    for (let k = 0; k <= 6; k++) { put(g, x, y - k, k === 6 ? (look.snow ? 'w' : 'e') : 'w'); put(g, x + 1, y - k, k === 6 ? (look.snow ? 'w' : 'E') : 'e'); }
    put(g, x, y + 1, 'E'); put(g, x + 1, y + 1, 'm'); // foot shadow
  }
}

function bunting(g: Grid, edge: 'tl' | 'tr', x0: number, x1: number): void {
  let i = 0;
  for (let x = x0; x <= x1; x++) {
    const sag = Math.round(Math.sin(((x - x0) / 7) * Math.PI) * 1.2);
    const y = edgeY(edge, x) - 9 + Math.abs(sag);
    put(g, x, y, 'E');
    if ((x - x0) % 5 === 1) {
      const c = BUNTING[i++ % BUNTING.length];
      put(g, x, y + 1, c); put(g, x + 1, y + 1, c); put(g, x + 2, y + 1, c); put(g, x + 1, y + 2, c);
    }
  }
}

function arena(key: string, look: ArenaLook): PixelSprite {
  const g = grid(64, 48);
  // sand: raked lines along one iso axis, a worn riding track near the fence, specks; darker rim
  for (let y = 16; y < 48; y++) {
    for (let x = 0; x < 64; x++) {
      const r = footR(x, y);
      if (r > 0.95) continue;
      let c = look.sand;
      if (r > 0.9) c = look.rim;
      else if (r > 0.62 && r < 0.74 && (x + y) % 3 !== 0) c = look.track;
      else if ((Math.floor(y + x / 2) % 5) === 0) c = look.rake;
      else if (((x * 7 + y * 13) % 23) === 0) c = look.speck;
      else if (r < 0.5 && y < 30 && (x + y) % 2 === 0) c = look.sandLight;
      put(g, x, y, c);
    }
  }
  // back fences (behind the jump), bunting above them, the pennant on the top corner post
  const { top, left, right, bottom } = fenceCorners;
  fenceEdge(g, 'tl', Math.ceil(left[0]), Math.floor(top[0]) - 1, look);
  fenceEdge(g, 'tr', Math.floor(top[0]), Math.floor(right[0]) - 1, look);
  bunting(g, 'tl', Math.ceil(left[0]) + 2, Math.floor(top[0]) - 1);
  bunting(g, 'tr', Math.floor(top[0]), Math.floor(right[0]) - 3);
  const fx = Math.floor(top[0]);
  const fy = edgeY('tr', fx);
  for (let y = fy - 16; y <= fy - 8; y++) { put(g, fx, y, 'e'); put(g, fx + 1, y, 'E'); }
  put(g, fx, fy - 17, 'y'); put(g, fx + 1, fy - 17, 'A');
  const PENNANT = ['RRRRR', 'RRRr.', 'Rrr..', 'r....'];
  PENNANT.forEach((row, dy) => { for (let dx = 0; dx < row.length; dx++) if (row[dx] !== '.') put(g, fx + 2 + dx, fy - 16 + dy, row[dx]); });
  // the jump: two standards and red/white poles, flower boxes at their feet, a shadow on the sand
  const JY = 36; // ground row of the jump
  const [sl, sr] = [22, 40];
  for (let x = sl + 2; x <= sr - 1; x++) put(g, x, JY + 1, look.snow ? 'e' : 'A');
  for (const sx of [sl, sr]) {
    for (let k = 0; k <= 9; k++) { put(g, sx, JY - k, 'w'); put(g, sx + 1, JY - k, 'e'); }
    put(g, sx, JY - 10, 'r'); put(g, sx + 1, JY - 10, 'p');
    put(g, sx - 1, JY + 1, 'E'); put(g, sx, JY + 1, 'm'); put(g, sx + 1, JY + 1, 'm'); put(g, sx + 2, JY + 1, 'E');
  }
  for (const [py, a, b] of [[JY - 8, 'r', 'w'], [JY - 4, 'l', 'w']] as const) {
    for (let x = sl + 2; x <= sr - 1; x++) {
      const stripe = Math.floor((x - sl - 2) / 3) % 2 === 0 ? a : b;
      put(g, x, py, stripe);
      put(g, x, py + 1, stripe === 'w' ? 'e' : a === 'r' ? 'p' : 'i');
    }
  }
  // flower boxes (snowy in winter)
  for (const bx of [sl - 4, sr + 3]) {
    const flowers = look.snow ? ['wwww', 'PPPP'] : ['qGyq', 'gDgD'];
    flowers.forEach((row, dy) => { for (let dx = 0; dx < 4; dx++) put(g, bx + dx, JY - 4 + dy, row[dx]); });
    for (let dx = -1; dx <= 4; dx++) { put(g, bx + dx, JY - 2, 'b'); put(g, bx + dx, JY - 1, 'B'); put(g, bx + dx, JY, 'p'); }
  }
  // front fences (over the sand) with a gate gap at the front-left
  fenceEdge(g, 'bl', Math.ceil(left[0]), Math.floor(bottom[0]) - 1, look, [14, 19]);
  fenceEdge(g, 'br', Math.floor(bottom[0]), Math.floor(right[0]) - 1, look);
  return sprite(key, g);
}

// ---------------------------------------------------------------------------------------------
// Gear overlays for the map horse (24x20, facing left; the round-2 adult mask is shared by all
// breeds; the friesian only has a longer mane). Pixels that are mane on any breed are left
// free, so a blanket never hides a mane.
// ---------------------------------------------------------------------------------------------

const GREY: Mat = { fill: 'w', light: 'w', shade: 'e', line: 'M' };
const GREY_DARK: Mat = { fill: 'e', light: 'w', shade: 'E', line: 'M' };

const coatOnAll = (masks: ArrayLike<ArrayLike<string>>[], x: number, y: number): boolean =>
  masks.every((m) => m[y]?.[x] === 'H' || m[y]?.[x] === 'S');

/** Blanket mask over the barrel box: K cloth, T darker trim on the bottom row and on the front edge. */
function blanketCells(masks: ArrayLike<ArrayLike<string>>[], w: number, h: number, top: number, bottom: number, x0: number, x1: number): string[] {
  const out = Array.from({ length: h }, () => new Array<string>(w).fill('.'));
  for (let y = top; y <= bottom; y++) for (let x = x0; x <= x1; x++) if (coatOnAll(masks, x, y)) out[y][x] = 'K';
  for (let y = top; y <= bottom; y++) {
    for (let x = x0; x <= x1; x++) {
      if (out[y][x] !== 'K') continue;
      if (y === bottom || out[y + 1]?.[x] !== 'K') out[y][x] = 'T';
    }
  }
  return out.map((r) => r.join(''));
}

/** A blank w x h mask with cells set from a list of (x, y, char). */
function cells(w: number, h: number, list: [number, number, string][]): string[] {
  const out = Array.from({ length: h }, () => new Array<string>(w).fill('.'));
  for (const [x, y, ch] of list) out[y][x] = ch;
  return out.map((r) => r.join(''));
}

/** Little bows: two wings 'B' and a dark knot 'N' (the outline is added around). */
const bow = (cx: number, cy: number): [number, number, string][] => [[cx - 1, cy, 'B'], [cx + 1, cy, 'B'], [cx, cy, 'N'], [cx - 1, cy + 1, 'B'], [cx + 1, cy + 1, 'B']];

const GEAR_MATS: Record<string, Mat | string> = {
  K: GREY, T: GREY_DARK, S: GREY, D: GREY_DARK, B: { fill: 'w', line: 'M' }, N: 'E', G: 'E', I: 'e', h: 'w', b: 'e',
};

function mapGear(): PixelSprite[] {
  const masks = [HORSE_MASK, FRIESIAN_MASK].map((m) => m.map((r) => [...r]));
  const blanket = blanketCells(masks, 24, 20, 7, 12, 9, 20);
  // saddle on the back behind the withers: pommel (front, left) and cantle (back, right) rise
  // above the back line; the flap hangs down the side, a girth strap and a stirrup iron below
  const saddle = cells(24, 20, [
    [20, 5, 'S'], [14, 6, 'S'], [19, 6, 'S'], [20, 6, 'S'],
    [14, 7, 'S'], [15, 7, 'S'], [16, 7, 'D'], [17, 7, 'D'], [18, 7, 'D'], [19, 7, 'S'], [20, 7, 'S'],
    [14, 8, 'S'], [15, 8, 'D'], [16, 8, 'D'], [17, 8, 'D'], [18, 8, 'S'], [19, 8, 'S'],
    [14, 9, 'S'], [15, 9, 'D'], [16, 9, 'D'], [17, 9, 'D'], [18, 9, 'S'],
    [15, 10, 'S'], [16, 10, 'S'], [17, 10, 'S'],
    [17, 11, 'G'], [17, 12, 'G'], [16, 11, 'G'], [15, 12, 'I'], [16, 12, 'I'],
  ]);
  // ribbons: two bows in the mane and one at the top of the tail
  const ribbon = cells(24, 20, [...bow(9, 2), ...bow(12, 5), ...bow(21, 8)]);
  // halter: noseband round the nose, cheek strap up to the poll behind the ear, a buckle ring
  const halter = cells(24, 20, [
    [1, 6, 'h'], [2, 6, 'h'], [3, 6, 'h'], [4, 6, 'h'], [2, 7, 'h'],
    [5, 5, 'h'], [6, 4, 'h'], [6, 3, 'h'], [7, 2, 'h'], [6, 6, 'b'], [7, 7, 'h'],
  ]);
  return [
    paint('gear-blanket', 24, blanket, GEAR_MATS),
    paint('gear-saddle', 24, saddle, GEAR_MATS),
    paint('gear-ribbon', 24, ribbon, GEAR_MATS),
    paint('gear-halter', 24, halter, GEAR_MATS),
  ];
}

// ---------------------------------------------------------------------------------------------
// Side-view horses 32x24 (mini-game), facing right. All breeds and frames share the body above
// the legs, so one set of gear overlays fits every frame. Mask: H coat, h far legs, M mane/tail,
// X friesian extra mane, N muzzle, W sock, F hoof, S dapple, k eye.
// ---------------------------------------------------------------------------------------------

const SIDE_BODY = [
  '................................',
  '.......................H.H......',
  '......................MHHHH.....',
  '.....................MMHHHHH....',
  '....................MMHHHHkHH...',
  '...................MMHHHHHHHHH..',
  '..................MMHHHHH..HHNN.',
  '.................MMHHHHH....NNN.',
  '........MM......MMHHHHHH........',
  '......MMMHHHHHHHHHHHHHHHH.......',
  '.....MMMHHSSSHHHHHHHHHHHHH......',
  '....MMM.HSSHHHHHHHHSSHHHHH......',
  '...MMM..HHHHHHHHHHHHHHHHHH......',
  '...MM....HHHHHHHHHHHHHHHH.......',
  '..MM......HHHHHHHHHHHHHH........',
  '..M........HHHHHHHHHHHH.........',
];
/** Friesian: a thicker mane down the neck and a fuller tail. */
const SIDE_FRIESIAN_EXTRA: [number, number, string][] = [
  [21, 3, 'X'], [20, 4, 'X'], [19, 5, 'X'], [18, 6, 'X'], [17, 7, 'X'], [16, 8, 'X'], [15, 8, 'M'],
  [5, 9, 'M'], [4, 10, 'M'], [3, 11, 'M'], [2, 12, 'M'], [2, 13, 'M'], [1, 14, 'M'], [1, 15, 'M'], [2, 16, 'M'],
];
const SIDE_SPOTS: [number, number][] = [[9, 10], [11, 11], [10, 12], [12, 9], [13, 11], [14, 10], [12, 13], [15, 12], [17, 10], [19, 13], [22, 11], [24, 7]];

type Leg = [number, number][];
interface Pose { fn: Leg; ff: Leg; hn: Leg; hf: Leg }
// leg = polyline of the leg's left pixel (2 px wide) from the body down to the hoof (last point)
const POSES: Record<string, Pose> = {
  // stretch: front legs reach forward, hind legs push back
  run0: {
    fn: [[21, 16], [22, 17], [23, 18], [24, 19], [25, 20], [26, 21], [27, 22]],
    ff: [[20, 16], [21, 17], [22, 18], [22, 19], [23, 20], [24, 21]],
    hn: [[11, 16], [10, 17], [9, 18], [8, 19], [7, 20], [6, 21], [5, 22]],
    hf: [[12, 16], [11, 17], [10, 18], [10, 19], [9, 20], [8, 21]],
  },
  // front landing: near fore planted, far fore swings back, hind legs come forward
  run1: {
    fn: [[21, 16], [21, 17], [21, 18], [21, 19], [21, 20], [21, 21], [21, 22]],
    ff: [[20, 16], [19, 17], [18, 18], [18, 19], [17, 20], [16, 21]],
    hn: [[11, 16], [12, 17], [13, 18], [13, 19], [13, 20], [12, 21]],
    hf: [[12, 16], [12, 17], [11, 18], [11, 19], [10, 20], [10, 21], [10, 22]],
  },
  // gathered: legs under the belly, far fore planted, near fore folded
  run2: {
    fn: [[21, 16], [22, 17], [22, 18], [21, 19], [20, 20], [20, 21]],
    ff: [[20, 16], [20, 17], [19, 18], [19, 19], [18, 20], [18, 21], [18, 22]],
    hn: [[12, 16], [13, 17], [14, 18], [15, 19], [15, 20], [15, 21], [15, 22]],
    hf: [[11, 16], [11, 17], [12, 18], [13, 19], [13, 20], [12, 21]],
  },
  // hind push: hind legs planted, front legs fold and reach forward
  run3: {
    fn: [[21, 16], [23, 17], [24, 18], [25, 19], [25, 20], [24, 21]],
    ff: [[20, 16], [21, 17], [22, 18], [22, 19], [23, 20], [22, 21]],
    hn: [[11, 16], [11, 17], [10, 18], [10, 19], [10, 20], [9, 21], [9, 22]],
    hf: [[12, 16], [12, 17], [13, 18], [13, 19], [13, 20], [14, 21], [14, 22]],
  },
  // over the fence: front legs tucked tight under the chest, hind legs stretched back
  jump: {
    fn: [[21, 16], [23, 16], [25, 17], [24, 18], [22, 19]],
    ff: [[20, 16], [22, 17], [23, 18], [22, 19], [20, 20]],
    hn: [[11, 16], [10, 17], [9, 18], [7, 19], [5, 20]],
    hf: [[12, 16], [11, 17], [10, 18], [8, 19], [7, 20]],
  },
};

function drawLeg(m: Grid, pts: Leg, ch: string, near: boolean): void {
  const put2 = (x: number, y: number, c: string) => { put(m, x, y, c); put(m, x + 1, y, c); };
  pts.forEach(([x, y], i) => {
    if (i > 0) {
      const [px, py] = pts[i - 1];
      const steps = Math.max(Math.abs(x - px), Math.abs(y - py));
      for (let s = 1; s < steps; s++) put2(Math.round(px + ((x - px) * s) / steps), Math.round(py + ((y - py) * s) / steps), ch);
    }
    const last = i === pts.length - 1;
    put2(x, y, last ? 'F' : near && i === pts.length - 2 ? 'W' : ch);
  });
}

/** The side body for a breed (friesian mane, appaloosa spots), as a 32x24 grid without legs. */
function sideBody(breed: string): Grid {
  const m = grid(32, 24);
  SIDE_BODY.forEach((row, y) => { for (let x = 0; x < 32; x++) m[y][x] = row[x]; });
  if (breed === 'friesian') for (const [x, y, ch] of SIDE_FRIESIAN_EXTRA) if (m[y][x] === '.' || m[y][x] === 'H') m[y][x] = ch;
  if (breed === 'appaloosa') {
    for (let y = 0; y < 24; y++) for (let x = 0; x < 32; x++) if (m[y][x] === 'S') m[y][x] = 'H';
    for (const [x, y] of SIDE_SPOTS) if (m[y][x] === 'H') m[y][x] = 'S';
  }
  return m;
}

function sideFrame(breed: string, frame: string, mats: Record<string, Mat | string>): PixelSprite {
  const pose = POSES[frame];
  const m = grid(32, 24);
  drawLeg(m, pose.hf, 'h', false);
  drawLeg(m, pose.ff, 'h', false);
  const body = sideBody(breed);
  for (let y = 0; y < 24; y++) for (let x = 0; x < 32; x++) if (body[y][x] !== '.') m[y][x] = body[y][x];
  drawLeg(m, pose.hn, 'H', true);
  drawLeg(m, pose.fn, 'H', true);
  return paint(SIDE_VIEW.horse.key(breed as never, frame as never), 32, m.map((r) => r.join('')), mats);
}

const ALL_BREEDS: Record<string, Breed> = { ...BREEDS2, ...BREEDS3 };

function breedMats(breed: string): Record<string, Mat | string> {
  return { ...ALL_BREEDS[breed], k: breed === 'friesian' ? 'e' : 'k', X: { fill: 'M', line: 'k' }, K: BLANKETS2.pony, T: TRIM };
}

function sideHorses(): PixelSprite[] {
  const out: PixelSprite[] = [];
  for (const breed of SIDE_BREEDS) {
    for (const frame of [...SIDE_VIEW.horse.runFrames, 'jump']) out.push(sideFrame(breed, frame, breedMats(breed)));
  }
  return out;
}

function sideGear(): PixelSprite[] {
  const bodies = SIDE_BREEDS.map((b) => sideBody(b).map((r) => r.map((ch) => (ch === 'S' ? 'H' : ch))));
  // a quarter sheet from the withers to the rump: slanted front edge, straight bottom hem
  const blanket = blanketCells(bodies, 32, 24, 9, 13, 9, 21).map((row, y) =>
    [...row].map((ch, x) => (x > 21 - Math.max(0, y - 10) || (x === 9 && y === 9) ? '.' : ch)).join(''));
  const saddle = cells(32, 24, [
    [11, 7, 'S'], [11, 8, 'S'], [12, 8, 'S'], [17, 8, 'S'],
    ...[11, 12, 13, 14, 15, 16, 17].map((x): [number, number, string] => [x, 9, 'S']),
    ...[12, 13, 14, 15, 16].map((x): [number, number, string] => [x, 10, 'D']),
    ...[12, 13, 14, 15, 16].map((x): [number, number, string] => [x, 11, 'D']),
    [13, 12, 'D'], [14, 12, 'D'], [15, 12, 'D'],
    [16, 12, 'G'], [16, 13, 'G'], [16, 14, 'G'], [16, 15, 'G'],
    [14, 13, 'G'], [13, 14, 'I'], [14, 14, 'I'], [15, 14, 'I'],
  ]);
  const ribbon = cells(32, 24, [...bow(22, 2), ...bow(19, 5), ...bow(7, 8)]);
  const halter = cells(32, 24, [
    [27, 5, 'h'], [28, 5, 'h'], [29, 5, 'h'], [27, 6, 'h'], [28, 7, 'h'],
    [26, 5, 'h'], [25, 4, 'h'], [25, 3, 'h'], [24, 2, 'h'], [25, 6, 'b'], [25, 7, 'h'],
  ]);
  return [
    paint('gear-side-blanket', 32, blanket, GEAR_MATS),
    paint('gear-side-saddle', 32, saddle, GEAR_MATS),
    paint('gear-side-ribbon', 32, ribbon, GEAR_MATS),
    paint('gear-side-halter', 32, halter, GEAR_MATS),
  ];
}

// ---------------------------------------------------------------------------------------------
// Fences (side view, 3/4 look): two standards, the back one 3 px higher (further away), striped
// poles between them. Rail (stacjonata) 16x18, oxer (two rails, the back one higher) 24x18.
// Knocked down: the top pole lies on the ground in front of the standards.
// ---------------------------------------------------------------------------------------------

interface RailSpec { x: number; near: number[]; stripe: [string, string]; shade: string; cap: string }
const DEPTH_DX = 12; // the back (far) standard stands this far left of the front (near) one
const DEPTH_DY = 4; // and this much higher
const STANDARD_H = 14;

/**
 * One upright of a jump: far standard at x, near standard at x + DEPTH_DX, poles (2 px thick,
 * striped) between them. `near` = rows of the poles at the near standard, top pole first.
 */
function rail(g: Grid, r: RailSpec, ground: number, down: boolean): void {
  const front = r.x + DEPTH_DX;
  const farGround = ground - DEPTH_DY;
  for (let y = farGround - STANDARD_H + 1; y <= farGround; y++) { put(g, r.x, y, 'e'); put(g, r.x + 1, y, 'E'); }
  put(g, r.x, farGround - STANDARD_H, r.cap); put(g, r.x + 1, farGround - STANDARD_H, r.cap);
  const x0 = r.x + 2;
  const x1 = front - 1;
  const poleY = (yNear: number, x: number) => yNear - DEPTH_DY + Math.round(((x - x0) * DEPTH_DY) / (x1 - x0));
  const stripe = (x: number) => (Math.floor((x - x0) / 3) % 2 === 0 ? r.stripe[0] : r.stripe[1]);
  const pole = (yNear: number) => {
    for (let x = x0; x <= x1; x++) {
      const y = poleY(yNear, x);
      const c = stripe(x);
      put(g, x, y, c);
      put(g, x, y + 1, c === 'w' ? 'e' : r.shade);
    }
  };
  if (down) pole(ground - 1); // the knocked pole lies on the ground, under where it stood
  for (const yNear of down ? r.near.slice(1) : r.near) pole(yNear);
  // near standard (in front of the poles), with a coloured cap and a foot shadow
  for (let y = ground - STANDARD_H + 1; y <= ground; y++) { put(g, front, y, 'w'); put(g, front + 1, y, 'e'); }
  put(g, front, ground - STANDARD_H, r.cap); put(g, front + 1, ground - STANDARD_H, r.cap === 'y' ? 'A' : 'p');
  put(g, front - 1, ground, 'E'); put(g, front + 2, ground, 'E');
}

const FLOWERS = ['.q.y.', 'qGyGq', 'gDgDg'];

function fence(kind: 'rail' | 'oxer', down: boolean): PixelSprite {
  const spec = SIDE_VIEW.fence[kind];
  const g = grid(spec.w, spec.h);
  const ground = spec.h - 1;
  const flowers = (x: number) => FLOWERS.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) if (row[dx] !== '.') put(g, x + dx, ground - 2 + dy, row[dx]);
  });
  if (kind === 'rail') {
    flowers(1);
    rail(g, { x: 1, near: [spec.topY, spec.topY + 5], stripe: ['r', 'w'], shade: 'p', cap: 'r' }, ground, down);
  } else {
    // the back upright of the oxer is a little higher, both have blue/white poles and gold caps
    rail(g, { x: 9, near: [spec.topY], stripe: ['l', 'w'], shade: 'i', cap: 'y' }, ground, down);
    flowers(1);
    rail(g, { x: 1, near: [spec.topY + 1, spec.topY + 6], stripe: ['l', 'w'], shade: 'i', cap: 'y' }, ground, down);
  }
  return sprite(SIDE_VIEW.fence.key(kind, down), g);
}

// ---------------------------------------------------------------------------------------------
// Mini-game backgrounds 320x120, tiling in x: sky, clouds, far hills, a tree line, a grandstand
// with spectators and flags, the white arena fence, and the grass the horse runs on.
// ---------------------------------------------------------------------------------------------

export interface BgLook {
  sky: string[]; // top to horizon bands
  cloud: [string, string];
  hill: [string, string];
  tree: [string, string, string]; // light, fill, dark
  trunk: string;
  grass: [string, string, string]; // light stripe, fill, dark
  lane: [string, string];
  roof: [string, string];
  dots: string[]; // flowers / leaves / snow sparkles in the grass
  snow: boolean;
}
export const BG: Record<string, BgLook> = {
  spring: { sky: ['L', 'L', 'C', 'C', 'P'], cloud: ['w', 'P'], hill: ['g', 'd'], tree: ['G', 'g', 'D'], trunk: 'B', grass: ['G', 'g', 'D'], lane: ['a', 'g'], roof: ['r', 'w'], dots: ['q', 'y', 'w'], snow: false },
  summer: { sky: ['l', 'L', 'L', 'C', 'C'], cloud: ['w', 'P'], hill: ['g', 'a'], tree: ['g', 'D', 'c'], trunk: 'B', grass: ['g', 'G', 'D'], lane: ['t', 'a'], roof: ['l', 'w'], dots: ['y', 'R', 'w'], snow: false },
  autumn: { sky: ['L', 'C', 'P', 'P', 's'], cloud: ['w', 'P'], hill: ['a', 'A'], tree: ['y', 'o', 'r'], trunk: 'p', grass: ['a', 'g', 'O'], lane: ['t', 'A'], roof: ['r', 'w'], dots: ['o', 'y', 'r'], snow: false },
  winter: { sky: ['e', 'P', 'P', 'w', 'w'], cloud: ['w', 'e'], hill: ['P', 'e'], tree: ['w', 'P', 'E'], trunk: 'p', grass: ['w', 'P', 'e'], lane: ['e', 'P'], roof: ['w', 'P'], dots: ['w', 'L', 'P'], snow: true },
};

const TAU = Math.PI * 2;
const BW = SIDE_VIEW.bg.w;
const BH = SIDE_VIEW.bg.h;
const wave = (x: number, k: number, phase = 0) => Math.sin((TAU * k * x) / BW + phase); // k whole: tiles in x

function background(season: string): PixelSprite {
  const L = BG[season];
  const g = grid(BW, BH);
  const set = (x: number, y: number, c: string) => put(g, ((x % BW) + BW) % BW, y, c);
  const ground = SIDE_VIEW.bg.groundY;
  const HORIZON = 62;
  // sky bands with a 2 px dithered seam between them
  const band = HORIZON / L.sky.length;
  for (let y = 0; y < HORIZON + 8; y++) {
    const i = Math.min(L.sky.length - 1, Math.floor(y / band));
    const next = Math.min(L.sky.length - 1, i + 1);
    const inSeam = y >= (i + 1) * band - 2;
    for (let x = 0; x < BW; x++) set(x, y, inSeam && (x + y) % 2 === 0 ? L.sky[next] : L.sky[i]);
  }
  // clouds: puffs made of overlapping circles
  for (const [cx, cy, n] of [[30, 12, 3], [140, 20, 2], [220, 9, 4], [290, 26, 2]] as const) {
    for (let p = 0; p < n; p++) {
      const px = cx + p * 7;
      const pr = p === 0 || p === n - 1 ? 4 : 6;
      for (let dy = -pr; dy <= pr; dy++) {
        for (let dx = -pr - 2; dx <= pr + 2; dx++) {
          if ((dx * dx) / ((pr + 2) * (pr + 2)) + (dy * dy) / (pr * pr) > 1 || dy > 2) continue;
          set(px + dx, cy + dy, dy >= 1 ? L.cloud[1] : L.cloud[0]);
        }
      }
    }
  }
  if (season === 'summer') {
    for (let dy = -7; dy <= 7; dy++) for (let dx = -7; dx <= 7; dx++) {
      const d = dx * dx + dy * dy;
      if (d <= 49) set(70 + dx, 14 + dy, d > 36 ? 'o' : d < 9 && dx < 0 && dy < 0 ? 'w' : 'y');
    }
  }
  // far hills
  for (let x = 0; x < BW; x++) {
    const top = Math.round(48 + 5 * wave(x, 2, 0.6) + 3 * wave(x, 5, 1.7));
    for (let y = top; y < 82; y++) set(x, y, y === top || (x * 3 + y * 5) % 17 === 0 ? L.hill[0] : L.hill[1]);
  }
  // tree line: round crowns on trunks, every 20 px with a small jitter (period 320)
  for (let i = 0; i < 16; i++) {
    const cx = i * 20 + ((i * 7) % 5);
    const r = 5 + (i % 3);
    const cy = 64 - r + ((i * 3) % 4);
    for (let y = cy; y < 76; y++) { set(cx, y, L.trunk); set(cx + 1, y, L.trunk); }
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const edge = dx * dx + dy * dy > (r - 1) * (r - 1);
        const c = edge ? (dy > 0 || dx > 0 ? L.tree[2] : L.tree[0]) : dx + dy < -r / 2 ? L.tree[0] : (dx * 3 + dy * 5) % 11 === 0 ? L.tree[2] : L.tree[1];
        const blossom = season === 'spring' && !edge && (dx * 5 + dy * 3 + i) % 7 === 0;
        set(cx + dx, cy + dy, blossom ? (i % 2 === 0 ? 'q' : 'w') : c);
      }
    }
  }
  // grandstand at x 110..260: a striped roof on posts, three benches of spectators, flags
  const S0 = 130;
  const S1 = 240;
  const ROOF = 44;
  const BASE = 82;
  const SHIRTS = ['r', 'l', 'y', 'q', 'g', 'o', 'v', 'C', 'w'];
  const HAIR = ['B', 'p', 'y', 'b', 'k', 'o', 'A'];
  const SKIN = ['s', 't', 'b'];
  for (let x = S0; x <= S1; x++) {
    for (let y = ROOF + 5; y <= BASE; y++) set(x, y, y > BASE - 6 ? 'B' : (y - ROOF) % 9 === 0 ? 't' : 'b'); // back wall, benches
    set(x, BASE - 6, 'p');
    for (let y = ROOF; y < ROOF + 5; y++) {
      const stripe = Math.floor((x - S0) / 6) % 2 === 0 ? L.roof[0] : L.roof[1];
      set(x, y, y === ROOF ? (L.snow ? 'w' : stripe) : y === ROOF + 4 ? 'n' : stripe);
    }
    // scalloped valance
    if ((x - S0) % 6 < 4) set(x, ROOF + 5, Math.floor((x - S0) / 6) % 2 === 0 ? L.roof[0] : L.roof[1]);
    if (x === S0 || x === S1 || (x - S0) % 30 === 0) for (let y = ROOF + 5; y <= BASE; y++) { set(x, y, 'w'); set(x + 1, y, 'e'); }
  }
  // spectators: head (hair + face) and a shirt, on three benches
  let n = 0;
  for (const row of [0, 1, 2]) {
    const by = ROOF + 14 + row * 9;
    for (let x = S0 + 4 + row * 2; x < S1 - 3; x += 5) {
      n++;
      if ((n * 7) % 11 === 0 || (x - S0) % 30 < 3) continue; // a few empty seats, keep the posts free
      const shirt = SHIRTS[(n * 5) % SHIRTS.length];
      const hair = HAIR[(n * 3) % HAIR.length];
      const skin = SKIN[(n * 13) % SKIN.length];
      set(x, by - 5, hair); set(x + 1, by - 5, hair);
      set(x, by - 4, skin); set(x + 1, by - 4, skin);
      for (const [dx, dy] of [[-1, -2], [0, -3], [1, -3], [0, -2], [1, -2], [2, -2], [0, -1], [1, -1]]) set(x + dx, by + dy, shirt);
      if (n % 4 === 0) { set(x - 1, by - 4, skin); set(x - 1, by - 5, skin); } // waving hand
    }
  }
  // flags on the roof
  const FLAG = ['RRR', 'RR.', 'R..'];
  for (let i = 0; i < 5; i++) {
    const fx = S0 + 6 + i * 24;
    for (let y = ROOF - 8; y < ROOF; y++) set(fx, y, 'E');
    const fc = ['r', 'y', 'l', 'q', 'g', 'o'][i];
    FLAG.forEach((row, dy) => { for (let dx = 0; dx < 3; dx++) if (row[dx] !== '.') set(fx + 1 + dx, ROOF - 8 + dy, fc); });
  }
  if (L.snow) for (let x = S0; x <= S1; x++) set(x, ROOF - 1, 'w');
  // grass from the arena fence down; mown stripes; the riding lane round the ground line
  const GRASS_TOP = 82;
  for (let y = GRASS_TOP; y < BH; y++) {
    for (let x = 0; x < BW; x++) {
      const stripe = Math.floor((x + (y - GRASS_TOP) * 2) / 20) % 2 === 0;
      let c = stripe ? L.grass[0] : L.grass[1];
      if (y >= ground - 4 && y <= ground + 1) c = (x + y) % 3 === 0 ? L.lane[1] : L.lane[0];
      else if (y === ground + 2) c = L.grass[2];
      set(x, y, c);
    }
  }
  // dots: flowers / fallen leaves / sparkles; a few tufts
  for (let i = 0; i < 70; i++) {
    const x = (i * 37 + (i % 5) * 11) % BW;
    const y = GRASS_TOP + 3 + ((i * 17) % (BH - GRASS_TOP - 4));
    if (y >= ground - 5 && y <= ground + 2) continue;
    set(x, y, L.dots[i % L.dots.length]);
    if (!L.snow && i % 3 === 0) set(x, y + 1, L.grass[2]);
  }
  // white arena fence behind the lane: posts every 16 px, two rails
  const FY = GRASS_TOP + 8;
  for (let x = 0; x < BW; x++) {
    set(x, FY - 6, 'w'); set(x, FY - 5, 'e');
    set(x, FY - 2, 'w'); set(x, FY - 1, 'e');
    if (L.snow) set(x, FY - 7, 'w');
    if (x % 16 === 0) for (let y = FY - 8; y <= FY + 1; y++) { set(x, y, 'w'); set(x + 1, y, 'e'); set(x + 2, y, y === FY + 1 ? L.grass[2] : '.'); }
  }
  // post gaps above were set to '.', refill them with what lies behind (grass/hill)
  for (let x = 0; x < BW; x++) for (let y = FY - 8; y <= FY + 1; y++) if (get(g, x, y) === '.') set(x, y, y >= GRASS_TOP ? L.grass[1] : L.hill[1]);
  return sprite(SIDE_VIEW.bg.key(season as never), g);
}

// ---------------------------------------------------------------------------------------------
// Icons 12x12: horse care, skill, rosettes, trophy, market, gear, sad.
// ---------------------------------------------------------------------------------------------

const HEART = [
  '............',
  '............',
  '..HHH..HHH..',
  '.HHwHHHHHHH.',
  '.HwHHHHHHHH.',
  '.HHHHHHHHHH.',
  '..HHHHHHHH..',
  '...HHHHHH...',
  '....HHHH....',
  '.....HH.....',
  '............',
  '............',
];
const RED: Mat = { fill: 'R', shade: 'r', line: 'p' };
const EMPTY: Mat = { fill: 'e', light: 'P', shade: 'E', line: 'm' };
const STAR = [
  '............',
  '.....YY.....',
  '.....YY.....',
  '....YYYY....',
  '.YYYYwYYYYY.',
  '..YYwYYYYY..',
  '...YYYYYY...',
  '...YYYYYY...',
  '..YYY..YYY..',
  '..YY....YY..',
  '............',
  '............',
];
const ROSETTE = [
  '...OOOOOO...',
  '..OOOOOOOO..',
  '.OOOCCCCOOO.',
  '.OOCCwCCCOO.',
  '.OOCCCCCCOO.',
  '.OOCCCCCCOO.',
  '..OOCCCCOO..',
  '...OOOOOO...',
  '...TT..TT...',
  '...TT..TT...',
  '..TT....TT..',
  '............',
];
const rosette = (c: Mat, centre: Mat, tail: Mat) => ({ O: c, C: centre, T: tail, w: 'w' });

const ICONS: [string, string[], Record<string, Mat | string>][] = [
  ['icon-heart-half', HEART.map((r) => [...r].map((ch, x) => (ch === 'H' && x >= 6 ? 'E' : ch)).join('')), { H: RED, E: EMPTY, w: 'w' }],
  ['icon-heart-empty', HEART.map((r) => r.replace(/w/g, 'H')), { H: EMPTY }],
  ['icon-brush', [
    '............',
    '............',
    '...rrrrrr...',
    '..r......r..',
    '.BBBBBBBBBB.',
    '.BttttttttB.',
    '.BBBBBBBBBB.',
    '.EEEEEEEEEE.',
    '.EeEeEeEeEE.',
    '.EeEeEeEeEE.',
    '............',
    '............',
  ], { r: 'r', B: { fill: 'b', light: 't', shade: 'B', line: 'p' }, t: 't', E: { fill: 'E', light: 'e', line: 'M' }, e: 'e' }],
  ['icon-hoof', [
    '............',
    '..SS....SS..',
    '.SSS....SSS.',
    '.SNS....SNS.',
    '.SSS....SSS.',
    '.SNS....SNS.',
    '.SSSS..SSSS.',
    '..SSSSSSSS..',
    '...SSNNSS...',
    '....SSSS....',
    '............',
    '............',
  ], { S: { fill: 'e', light: 'w', shade: 'E', line: 'M' }, N: 'M' }],
  ['icon-star-skill', STAR, { Y: { fill: 'y', light: 'w', shade: 'o', line: 'r' }, w: 'w' }],
  ['icon-star-skill-empty', STAR.map((r) => r.replace(/w/g, 'Y')), { Y: EMPTY }],
  ['icon-rosette-gold', ROSETTE, rosette({ fill: 'y', light: 'w', shade: 't', line: 'A' }, { fill: 'o', shade: 'b', line: 'A' }, { fill: 'y', shade: 't', line: 'A' })],
  ['icon-rosette-silver', ROSETTE, rosette({ fill: 'e', light: 'w', shade: 'E', line: 'm' }, { fill: 'l', shade: 'i', line: 'm' }, { fill: 'e', shade: 'E', line: 'm' })],
  ['icon-rosette-bronze', ROSETTE, rosette({ fill: 'o', light: 't', shade: 'b', line: 'B' }, { fill: 'r', shade: 'p', line: 'B' }, { fill: 'o', shade: 'b', line: 'B' })],
  ['icon-trophy', [
    '............',
    '..YYYYYYYY..',
    'Y.YwYYYYYY.Y',
    'YYYwYYYYYYYY',
    'Y.YYYYYYYY.Y',
    '...YYYYYY...',
    '....YYYY....',
    '.....YY.....',
    '.....YY.....',
    '....YYYY....',
    '...BBBBBB...',
    '............',
  ], { Y: { fill: 'y', light: 'w', shade: 't', line: 'A' }, w: 'w', B: { fill: 'b', light: 't', shade: 'B', line: 'p' } }],
  ['icon-market', [
    '............',
    '.RWRWRWRWRW.',
    '.RWRWRWRWRW.',
    '..R.W.R.W...',
    '.P........P.',
    '.P........P.',
    '.PoogGyyqqP.',
    '.BBBBBBBBBB.',
    '.BbbbbbbbbB.',
    '.BBBBBBBBBB.',
    '............',
    '............',
  ], {
    R: { fill: 'r', shade: 'p', line: 'p' }, W: { fill: 'w', shade: 'P', line: 'p' }, P: { fill: 'B', line: 'p' },
    o: 'o', g: 'g', G: 'G', y: 'y', q: 'q', B: { fill: 'b', light: 't', shade: 'B', line: 'p' }, b: 'B',
  }],
  ['icon-gear', [
    '............',
    '.BB......BB.',
    '.BBBB..BBBB.',
    '.BwBBKKBBBB.',
    '.BBBBKKBBBB.',
    '.BBBB..BBBB.',
    '.BB.TTTT.BB.',
    '....TT.TT...',
    '...TT...TT..',
    '...T.....T..',
    '............',
    '............',
  ], { B: { fill: 'q', light: 'w', shade: 'v', line: 'p' }, K: { fill: 'v', line: 'p' }, T: { fill: 'q', shade: 'v', line: 'p' }, w: 'w' }],
  ['icon-sad', [
    '............',
    '...FFFFFF...',
    '..FFFFFFFF..',
    '.FFkFFFFkFF.',
    '.FFkFFFFkFF.',
    '.FLFFFFFFFF.',
    '.FLFFkkFFFF.',
    '.FFFkFFkFFF.',
    '..FFFFFFFF..',
    '...FFFFFF...',
    '............',
    '............',
  ], { F: { fill: 'y', light: 'w', shade: 'o', line: 'b' }, k: 'p', L: 'L' }],
];

function iconSprites(): PixelSprite[] {
  return ICONS.map(([key, mask, mats]) => paint(key, 12, mask, mats));
}

// ---------------------------------------------------------------------------------------------

export const ROUND4: PixelSprite[] = [
  arena('bld-arena', ARENA_SUMMER),
  arena('bld-arena@winter', ARENA_WINTER),
  ...mapGear(),
  ...sideHorses(),
  ...sideGear(),
  fence('rail', false), fence('rail', true), fence('oxer', false), fence('oxer', true),
  ...(['spring', 'summer', 'autumn', 'winter'] as const).map((s) => background(s)),
  ...iconSprites(),
];

