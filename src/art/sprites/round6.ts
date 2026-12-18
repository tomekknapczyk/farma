/**
 * Round 6 of the pixel art (v3c, spec 5): the new horse trainings. Same style as rounds 1-5 (PALETTE only, light
 * from the top-left, 1 px darker outline) and the round-4 side view (3/4 look: the far end of an obstacle sits up and
 * to the left).
 *
 * - Slalom flags 32x30 (`flag-far` red, arrow up; `flag-near` blue, arrow down; `-wobble` = leaning), pole centred.
 * - Cross obstacles: log pile and log-on-trestles (`double`, one per log) 16x16 with knocked-down variants, water
 *   ditch 32x14 (partly below the ground line), hill 72x12 (sine profile = terrainAt). Seasonal looks via `@season`.
 * - Cross backgrounds 320x120 (meadow, forest edge, big trees, rustic fence), tiling in x.
 * - Treats game items 12x12: carrot, apple, sugar cube; junk: stone, old boot, thistle.
 * - Training icons 12x12 and two pop-up effects (heart, „−1”).
 * All geometry the scenes rely on is in `../sideView.ts` (SIDE_VIEW.flag/slalom/cross/crossBg/item/fx).
 */
import type { PixelSprite } from '../pixelmap';
import { SIDE_VIEW, TRAIN_ICONS, type FlagSide, type SideSeason } from '../sideView';
import { grid, paint, put, snowCap, sprite, type Grid, type Mat } from './kit';
import { BG, type BgLook } from './round4';

const SEASONS: readonly SideSeason[] = ['spring', 'summer', 'autumn', 'winter'];

// ---------------------------------------------------------------------------------------------
// Slalom flags: a striped pole on a weighted foot, a big cloth with a bold white arrow.
// ---------------------------------------------------------------------------------------------

interface FlagLook { fill: string; light: string; shade: string; line: string }
const FLAG_LOOK: Record<FlagSide, FlagLook> = {
  far: { fill: 'R', light: 'q', shade: 'r', line: 'p' },
  near: { fill: 'l', light: 'L', shade: 'i', line: 'n' },
};
/** Arrow up inside the 10x10 cloth interior (flipped for 'near'). */
const ARROW = [
  '..........',
  '....ww....',
  '...wwww...',
  '..wwwwww..',
  '.wwwwwwww.',
  '...wwww...',
  '...wwww...',
  '...wwww...',
  '...wwww...',
  '..........',
];

function flagGrid(side: FlagSide): Grid {
  const { w, h, poleX } = SIDE_VIEW.flag;
  const L = FLAG_LOOK[side];
  const g = grid(w, h);
  const ground = h - 1;
  // weighted foot (a flat grey disc) and its shadow
  for (let x = poleX - 4; x <= poleX + 3; x++) { put(g, x, ground, 'M'); put(g, x, ground - 1, x === poleX - 4 || x === poleX + 3 ? 'M' : 'E'); }
  put(g, poleX - 3, ground - 2, 'M'); put(g, poleX - 2, ground - 2, 'E'); put(g, poleX + 1, ground - 2, 'E'); put(g, poleX + 2, ground - 2, 'M');
  // pole: 2 px, striped in the flag's colour, dark outline both sides
  for (let y = 0; y <= ground - 2; y++) {
    const stripe = Math.floor(y / 3) % 2 === 0;
    put(g, poleX - 2, y, 'M');
    put(g, poleX - 1, y, stripe ? L.fill : 'w');
    put(g, poleX, y, stripe ? L.shade : 'e');
    put(g, poleX + 1, y, 'M');
  }
  put(g, poleX - 1, 0, 'y'); put(g, poleX, 0, 'A'); // gold knob
  // cloth: 12x12 with its outline, right of the pole, rows 1..12
  const x0 = poleX + 1;
  const [y0] = SIDE_VIEW.flag.clothY;
  const arrow = side === 'far' ? ARROW : [...ARROW].reverse();
  for (let dy = 0; dy < 12; dy++) {
    for (let dx = 0; dx < 12; dx++) {
      const edge = dx === 0 || dy === 0 || dx === 11 || dy === 11;
      let c = edge ? L.line : dy === 1 || dx === 1 ? L.light : dy === 10 || dx === 10 ? L.shade : L.fill;
      if (!edge && arrow[dy - 1][dx - 1] === 'w') c = 'w';
      else if (!edge && dy >= 2 && arrow[dy - 2][dx - 1] === 'w') c = L.shade; // drop shadow under the arrow
      put(g, x0 + dx, y0 + dy, c);
    }
  }
  return g;
}

/** Lean the flag in the run direction: shift each row right by up to `lean` px at the top (pivot on the foot). */
function lean(src: Grid, lean: number): Grid {
  const h = src.length;
  const w = src[0].length;
  const g = grid(w, h);
  for (let y = 0; y < h; y++) {
    const dx = Math.round(((h - 3 - y) * lean) / (h - 3));
    for (let x = 0; x < w; x++) if (src[y][x] !== '.') put(g, x + (y >= h - 3 ? 0 : Math.max(0, dx)), y, src[y][x]);
  }
  return g;
}

function flags(): PixelSprite[] {
  return (['far', 'near'] as const).flatMap((side) => {
    const g = flagGrid(side);
    return [sprite(SIDE_VIEW.flag.key(side), g), sprite(SIDE_VIEW.flag.key(side, true), lean(g, 3))];
  });
}

// ---------------------------------------------------------------------------------------------
// Cross obstacles. Logs are drawn end-on (cut face with rings) with the bark barrel going back
// up-left into the depth, like the fence poles of round 4.
// ---------------------------------------------------------------------------------------------

const inDisc = (x: number, y: number, cx: number, cy: number, r: number) => (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r;

/** Bark barrel of a log going `depth` px back (up-left) from its end at (cx, cy). */
function barrel(g: Grid, cx: number, cy: number, r: number, depth: number): void {
  for (let d = depth; d >= 1; d--) {
    for (let y = 0; y < g.length; y++) {
      for (let x = 0; x < g[0].length; x++) {
        if (!inDisc(x, y, cx - d, cy - d, r)) continue;
        const rim = !inDisc(x, y, cx - d, cy - d, r - 1);
        const top = !inDisc(x, y - 1, cx - d, cy - d, r);
        put(g, x, y, rim ? (top ? 'B' : 'p') : (x + y) % 3 === 0 ? 'B' : 'b');
      }
    }
  }
}

/** Cut end of a log: dark outline, tan face with one ring and a heart dot. */
function logEnd(g: Grid, cx: number, cy: number, r: number): void {
  for (let y = 0; y < g.length; y++) {
    for (let x = 0; x < g[0].length; x++) {
      if (!inDisc(x, y, cx, cy, r)) continue;
      let c = 's';
      if (!inDisc(x, y, cx, cy, r - 1)) c = 'p';
      else if (!inDisc(x, y, cx, cy, r - 1.8)) c = 'b'; // bark ring
      else if (!inDisc(x, y, cx, cy, r - 2.6)) c = 't';
      else if (inDisc(x, y, cx, cy, 0.8)) c = 'A';
      put(g, x, y, c);
    }
  }
}

function grassTufts(g: Grid, xs: number[]): void {
  const ground = g.length - 1;
  for (const x of xs) { put(g, x, ground, 'D'); put(g, x, ground - 1, 'g'); put(g, x + 1, ground, 'g'); }
}

function logPile(down: boolean): Grid {
  const { w, h } = SIDE_VIEW.cross.log;
  const g = grid(w, h);
  grassTufts(g, [0, 14]);
  const R = 3.3;
  const bottomY = h - R; // centre so the outline lands on the ground row
  const topY = SIDE_VIEW.cross.log.topY + R;
  barrel(g, 5, bottomY, R, 2);
  barrel(g, 11, bottomY, R, 2);
  if (!down) barrel(g, 8, topY, R, 2);
  logEnd(g, 5, bottomY, R);
  logEnd(g, 11, bottomY, R);
  if (!down) logEnd(g, 8, topY, R);
  else { barrel(g, 13, bottomY, R - 0.3, 1); logEnd(g, 13, bottomY, R - 0.3); } // rolled off to the front
  return g;
}

/**
 * One log of a double: a rustic rail, a bark log on two posts (far post up-left, like the round-4 fences), its cut
 * end facing the viewer at the near post. Knocked down: the log lies on the ground in front of the posts.
 */
function logRail(down: boolean): Grid {
  const { w, h, topY, topX } = SIDE_VIEW.cross.double;
  const g = grid(w, h);
  const ground = h - 1;
  grassTufts(g, [0, 7, 14]);
  const rise = 3; // the far end sits this much higher
  const near = topX - 1; // last bark column; the cut end is at topX..topX + 1
  const railTop = (x: number) => (down ? ground - 4 : topY - Math.round(((near - x) * rise) / (near - 1)));
  const post = (x: number, top: number, bottom: number, c: [string, string]) => {
    for (let y = top; y <= bottom; y++) { put(g, x, y, c[0]); put(g, x + 1, y, c[1]); }
    put(g, x, top, 'p'); put(g, x + 1, top, 'p');
  };
  const farTop = down ? ground - 3 - 10 : railTop(1) + 4;
  const nearTop = down ? ground - 9 : railTop(near - 2) + 4;
  post(1, farTop, ground - rise, ['b', 'B']);
  post(near - 2, nearTop, ground, ['t', 'b']);
  // the log: outline, light top, bark, dark underside, outline; bark knots
  for (let x = 1; x <= near; x++) {
    const t = railTop(x);
    const col = ['p', 't', 'b', 'B', 'p'];
    col.forEach((c, i) => put(g, x, t + i, i === 2 && (x * 5) % 7 === 0 ? 'B' : c));
  }
  // cut end: rings
  const t = railTop(near);
  [['p', 's', 'A', 't', 'p'], ['.', 'p', 'p', 'p', '.']].forEach((col, dx) => col.forEach((c, i) => { if (c !== '.') put(g, topX + dx, t + i, c); }));
  return g;
}

/** Snow on everything facing up (the top pixel of each column), for the @winter looks. */
function snowy(g: Grid): Grid {
  const rows = snowCap(g.map((r) => r.join('')), 'w', 'P');
  return rows.map((r) => [...r]);
}

function grassTuftsToSnow(g: Grid): Grid {
  return g.map((r) => r.map((c) => (c === 'g' ? 'w' : c === 'D' ? 'P' : c)));
}

interface GroundLook { grass: [string, string, string]; lane: [string, string]; snow: boolean }
const groundLook = (L: BgLook): GroundLook => ({ grass: L.grass, lane: L.lane, snow: L.snow });

/**
 * Water ditch 32x14 across the lane: the far bank's earth wall on top, water, the near lip below the ground line,
 * reeds at both ends and the cross-country marker flags (white left, red right).
 */
function ditch(season: SideSeason): Grid {
  const { w, h, groundRow, waterX } = SIDE_VIEW.cross.ditch;
  const L = groundLook(BG[season]);
  const g = grid(w, h);
  const far = groundRow - 4; // first row of the hole (the far bank's inner wall)
  const near = groundRow + 3; // near lip (outline)
  const left = (y: number) => waterX[0] - 1 + Math.round((y - groundRow) * 0.5);
  const right = (y: number) => waterX[1] + 1 + Math.round((y - groundRow) * 0.5);
  for (let y = far - 1; y <= near; y++) {
    for (let x = left(y); x <= right(y); x++) {
      let c: string;
      if (y === far - 1) c = L.snow ? 'w' : L.grass[2]; // grass edge of the far bank
      else if (x === left(y) || x === right(y) || y === near) c = 'p';
      else if (y <= far + 1) c = y === far ? 'b' : 'B'; // earth wall
      else if (L.snow) c = (x + y * 2) % 7 === 0 ? 'w' : y === far + 2 ? 'L' : 'P'; // ice
      else c = y === far + 2 ? 'u' : (x + y * 3) % 6 === 0 ? 'C' : (x * 2 + y) % 9 === 0 ? 'w' : 'l';
      put(g, x, y, c);
    }
  }
  // lane band sides cut by the hole: a dark earth edge where the hole meets the lane on the near side
  for (let x = left(near) + 1; x < right(near); x++) put(g, x, near + 1, L.snow ? 'P' : L.grass[2]);
  // reeds / dry stalks at both ends on the far bank
  const reed = L.snow ? ['E', 'e'] : season === 'autumn' ? ['A', 'O'] : ['g', 'D'];
  for (const [x, n] of [[left(far) - 1, 5], [left(far) + 1, 4], [right(far) - 1, 4], [right(far) + 1, 6]] as const) {
    for (let i = 1; i <= n; i++) put(g, x, far - i, i === n ? reed[1] : reed[0]);
    if (!L.snow && season !== 'autumn') put(g, x, far - n - 1, 'B'); // cat-tail head
  }
  // marker flags: white (left) and red (right) on short posts on the far bank
  const marker = (x: number, cloth: string, shade: string, toRight: boolean) => {
    for (let y = 0; y <= far - 1; y++) put(g, x, y, 'b');
    for (let dy = 0; dy < 3; dy++) for (let dx = 1; dx <= 3 - dy; dx++) put(g, toRight ? x + dx : x - dx, 1 + dy, dy === 2 ? shade : cloth);
    put(g, x, 0, 'p');
  };
  marker(left(far) + 4, 'w', 'e', false);
  marker(right(far) - 4, 'R', 'r', true);
  return g;
}

/** Hill 72x12: grass mound with the lane running over it; surface row = h − round(10 sin(π (c + 0.5) / w)). */
function hill(season: SideSeason): Grid {
  const { w, h } = SIDE_VIEW.cross.hill;
  const L = groundLook(BG[season]);
  const g = grid(w, h);
  const peak = 10; // = CROSS.hill.h (tests check)
  for (let x = 0; x < w; x++) {
    const top = h - Math.round(peak * Math.sin((Math.PI * (x + 0.5)) / w));
    for (let y = top; y < h; y++) {
      const d = y - top;
      let c: string;
      if (d === 0) c = L.snow ? 'w' : L.grass[0];
      else if (d === 1 && L.snow) c = 'E'; // the snowy hill needs a contour on the pale background
      else if (d <= 4) c = (x + y) % 3 === 0 ? L.lane[1] : L.lane[0]; // the track runs over the hill
      else if (d === 5) c = L.grass[2];
      else c = (x * 3 + y * 5) % 13 === 0 ? (L.snow ? 'w' : L.grass[0]) : L.grass[1];
      put(g, x, y, c);
    }
  }
  // flowers / sparkles on the slope face
  const dots = BG[season].dots;
  for (let i = 0; i < 9; i++) {
    const x = 14 + i * 5 + (i % 3);
    const top = h - Math.round(peak * Math.sin((Math.PI * (x + 0.5)) / w));
    if (top + 7 < h) put(g, x, top + 7, dots[i % dots.length]);
  }
  return g;
}

function crossSprites(): PixelSprite[] {
  const K = SIDE_VIEW.cross.key;
  const out: PixelSprite[] = [];
  for (const down of [false, true]) {
    const pile = logPile(down);
    const trestle = logRail(down);
    out.push(sprite(K('log', down), pile), sprite(`${K('log', down)}@winter`, grassTuftsToSnow(snowy(pile))));
    out.push(sprite(K('double', down), trestle), sprite(`${K('double', down)}@winter`, grassTuftsToSnow(snowy(trestle))));
  }
  out.push(sprite(K('ditch'), ditch('summer')), sprite(K('hill'), hill('summer')));
  for (const s of ['spring', 'autumn', 'winter'] as const) {
    out.push(sprite(`${K('ditch')}@${s}`, ditch(s)), sprite(`${K('hill')}@${s}`, hill(s)));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Cross-country backgrounds 320x120, tiling in x: sky, clouds, far hills, a forest edge (firs and
// broadleaves), two big meadow trees, a rustic post-and-rail fence, the riding track, meadow.
// ---------------------------------------------------------------------------------------------

const TAU = Math.PI * 2;
const BW = SIDE_VIEW.crossBg.w;
const BH = SIDE_VIEW.crossBg.h;
const wave = (x: number, k: number, phase = 0) => Math.sin((TAU * k * x) / BW + phase);
/** Deterministic 0..15 noise per pixel. */
const hash = (x: number, y: number): number => (((x * 73856093) ^ (y * 19349663)) >>> 0) % 16;

function crossBackground(season: SideSeason): PixelSprite {
  const L = BG[season];
  const g = grid(BW, BH);
  const set = (x: number, y: number, c: string) => put(g, ((x % BW) + BW) % BW, y, c);
  const ground = SIDE_VIEW.crossBg.groundY;
  const HORIZON = 60;
  const band = HORIZON / L.sky.length;
  for (let y = 0; y < HORIZON + 10; y++) {
    const i = Math.min(L.sky.length - 1, Math.floor(y / band));
    const next = Math.min(L.sky.length - 1, i + 1);
    const inSeam = y >= (i + 1) * band - 2;
    for (let x = 0; x < BW; x++) set(x, y, inSeam && (x + y) % 2 === 0 ? L.sky[next] : L.sky[i]);
  }
  for (const [cx, cy, n] of [[60, 14, 3], [175, 8, 4], [262, 22, 2]] as const) {
    for (let p = 0; p < n; p++) {
      const px = cx + p * 7;
      const pr = p === 0 || p === n - 1 ? 4 : 6;
      for (let dy = -pr; dy <= 2; dy++) {
        for (let dx = -pr - 2; dx <= pr + 2; dx++) {
          if ((dx * dx) / ((pr + 2) * (pr + 2)) + (dy * dy) / (pr * pr) > 1) continue;
          set(px + dx, cy + dy, dy >= 1 ? L.cloud[1] : L.cloud[0]);
        }
      }
    }
  }
  if (season === 'summer' || season === 'spring') {
    for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
      const d = dx * dx + dy * dy;
      if (d <= 36) set(120 + dx, 13 + dy, d > 25 ? 'o' : d < 6 && dx < 0 && dy < 0 ? 'w' : 'y');
    }
  }
  // far hills
  for (let x = 0; x < BW; x++) {
    const top = Math.round(42 + 5 * wave(x, 1, 0.3) + 3 * wave(x, 3, 2.1));
    for (let y = top; y < 80; y++) set(x, y, y === top || (x * 3 + y * 5) % 17 === 0 ? L.hill[0] : L.hill[1]);
  }
  // forest edge: a dark back row of firs, then a row of round broadleaves and firs in front
  const firDark = ['D', 'c'];
  const fir = (cx: number, base: number, ht: number, c: [string, string], snow: boolean) => {
    for (let y = base - ht; y <= base; y++) {
      const half = Math.floor(((y - (base - ht)) * 0.45) + 0.5) - ((y - (base - ht)) % 4 === 0 && y > base - ht ? 1 : 0);
      for (let dx = -half; dx <= half; dx++) {
        const edge = dx === -half || dx === half;
        set(cx + dx, y, snow && (y - (base - ht)) % 4 === 1 && dx <= 0 ? 'w' : edge && dx > 0 ? c[1] : c[0]);
      }
    }
    set(cx, base + 1, L.trunk); set(cx, base + 2, L.trunk);
  };
  for (let i = 0; i < 32; i++) fir(i * 10 + ((i * 7) % 4), 66 + ((i * 5) % 3), 14 + ((i * 3) % 5), firDark as [string, string], L.snow);
  for (let i = 0; i < 20; i++) {
    const cx = i * 16 + ((i * 5) % 6);
    if (i % 3 === 1) { fir(cx, 74, 17 + (i % 4), ['d', 'D'], L.snow); continue; }
    const r = 6 + (i % 3);
    const cy = 72 - r + ((i * 3) % 3);
    for (let y = cy; y < 80; y++) { set(cx, y, L.trunk); set(cx + 1, y, L.trunk); }
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const edge = dx * dx + dy * dy > (r - 1) * (r - 1);
        set(cx + dx, cy + dy, edge ? (dy > 0 || dx > 0 ? L.tree[2] : L.tree[0]) : dx + dy < -r / 2 ? L.tree[0] : (dx * 3 + dy * 5) % 11 === 0 ? L.tree[2] : L.tree[1]);
      }
    }
  }
  // meadow from the forest down
  const MEADOW = 78;
  for (let y = MEADOW; y < BH; y++) {
    for (let x = 0; x < BW; x++) set(x, y, (x * 7 + y * 13) % 23 === 0 ? L.grass[0] : (x * 5 + y * 3) % 29 === 0 ? L.grass[2] : L.grass[1]);
  }
  // two big meadow trees (crowns above the forest line), with shadows on the grass
  for (const [cx, r] of [[70, 13], [236, 11]] as const) {
    const base = 92;
    const cy = base - 10 - r;
    for (let x = cx - r; x <= cx + r; x++) if ((x + base) % 2 === 0) set(x, base + 1, L.grass[2]);
    for (let y = cy; y <= base; y++) for (const dx of [-1, 0, 1, 2]) set(cx + dx, y, dx === 2 ? 'p' : dx === -1 ? 'b' : L.trunk);
    set(cx - 2, base, L.trunk); set(cx + 3, base, L.trunk);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r - 3; dx <= r + 3; dx++) {
        const ex = dx / (r + 3);
        const ey = dy / r;
        if (ex * ex + ey * ey > 1) continue;
        const edge = ex * ex + ey * ey > 0.8;
        const blossom = season === 'spring' && !edge && hash(cx + dx + 3, cy + dy) === 5;
        const n = hash(cx + dx, cy + dy);
        // leaf clumps: light on the top-left, dark specks and a darker lower-right half
        const lit = dx / (r + 3) + dy / r < -0.35;
        const dark = dx / (r + 3) + dy / r > 0.55;
        const c = edge ? (dy > 0 || dx > 0 ? L.tree[2] : L.tree[0])
          : lit ? (n < 3 ? L.tree[1] : L.tree[0])
            : dark ? (n < 5 ? L.tree[1] : L.tree[2])
              : n < 2 ? L.tree[2] : n > 13 ? L.tree[0] : L.tree[1];
        set(cx + dx, cy + dy, blossom ? 'q' : season === 'autumn' && !edge && n === 7 ? 'r' : c);
      }
    }
  }
  // rustic post-and-rail fence behind the track: posts every 32 px, two wooden rails
  const FY = 96;
  for (let x = 0; x < BW; x++) {
    set(x, FY - 7, 'b'); set(x, FY - 6, 'B');
    set(x, FY - 3, 'b'); set(x, FY - 2, 'B');
    if (L.snow) set(x, FY - 8, 'w');
    if (x % 32 === 8) for (let y = FY - 10; y <= FY; y++) { set(x, y, 't'); set(x + 1, y, 'b'); set(x + 2, y, 'p'); }
    if (L.snow && x % 32 === 8) { set(x, FY - 11, 'w'); set(x + 1, FY - 11, 'w'); }
  }
  // the riding track (same band as the jump background) and its shadow edge
  for (let y = ground - 4; y <= ground + 2; y++) {
    for (let x = 0; x < BW; x++) {
      if (y === ground + 2) set(x, y, L.grass[2]);
      else set(x, y, (x + y) % 3 === 0 ? L.lane[1] : L.lane[0]);
    }
  }
  for (let x = 0; x < BW; x++) if ((x * 7) % 5 === 0) set(x, ground - 5, L.grass[2]); // ragged far edge
  // meadow flowers / leaves / sparkles and tufts, off the track
  for (let i = 0; i < 90; i++) {
    const x = (i * 41 + (i % 7) * 9) % BW;
    const y = 98 + ((i * 13) % (BH - 98));
    if (y >= ground - 6 && y <= ground + 2) continue;
    set(x, y, L.dots[i % L.dots.length]);
    if (!L.snow && i % 2 === 0) { set(x, y + 1, L.grass[2]); set(x - 1, y + 1, L.grass[0]); }
  }
  return sprite(SIDE_VIEW.crossBg.key(season), g);
}

// ---------------------------------------------------------------------------------------------
// Treats game items 12x12 (centred). Treats look bright and juicy, junk dull and nasty: a grey
// stone, a mouldy old boot with a flapping sole and stink lines, a spiky purple thistle.
// ---------------------------------------------------------------------------------------------

const ITEMS: [string, string[], Record<string, Mat | string>][] = [
  ['treat-carrot', [
    '............',
    '.......G..G.',
    '........GGG.',
    '......OOGGG.',
    '.....OOOOG..',
    '....OOOxOO..',
    '....OOOOO...',
    '...OxOOO....',
    '...OOOO.....',
    '..OOOx......',
    '..OO........',
    '............',
  ], { O: { fill: 'o', light: 'y', shade: 'b', line: 'B' }, x: 'b', G: { fill: 'g', light: 'G', shade: 'D', line: 'c' } }],
  ['treat-apple', [
    '.......GG...',
    '.....bGGG...',
    '.....b......',
    '..RRRbRRRR..',
    '.RwwRRRRRRR.',
    '.RwRRRRRRRR.',
    '.RRRRRRRRRR.',
    '.RRRRRRRRRR.',
    '.RRRRRRRRRR.',
    '..RRRRRRRR..',
    '...RRR.RRR..',
    '............',
  ], { R: { fill: 'R', light: 'q', shade: 'r', line: 'p' }, w: 'w', b: 'B', G: { fill: 'g', light: 'G', shade: 'D', line: 'c' } }],
  ['treat-sugar', [
    '.........y..',
    '........yyy.',
    '....TTTTTy..',
    '...TTTTTTS..',
    '..TTTTTTSS..',
    '..FFFFFFSS..',
    '..FFfFFFSS..',
    '..FFFFFfSS..',
    '..FfFFFFSS..',
    '..FFFFFFS...',
    '............',
    '............',
  ], { T: { fill: 'w', line: 'E' }, F: { fill: 'P', light: 'w', line: 'E' }, S: { fill: 'e', line: 'E' }, f: 'e', y: 'y' }],
  ['junk-stone', [
    '............',
    '............',
    '............',
    '....SSSSS...',
    '..SSSSSSSS..',
    '.SSwSSSkSSS.',
    '.SSSSSkSSSS.',
    '.SaSSkSSSSS.',
    '.SaaSSSSSkS.',
    '..SSSSSSSS..',
    '............',
    '............',
  ], { S: { fill: 'E', light: 'e', shade: 'm', line: 'n' }, k: 'M', w: 'e', a: 'a' }],
  ['junk-boot', [
    '..a.........',
    '.a..a.BBBB..',
    '..a..BBBBB..',
    '.....BxBBB..',
    '.....BBxBB..',
    '.....BBBBB..',
    '..BBBBBBBB..',
    '.BmmBBBBhB..',
    '.BmBBBBBBB..',
    '.kkkkSSSSS..',
    '.SSS........',
    '............',
  ], { B: { fill: 'b', light: 't', shade: 'B', line: 'p' }, x: 'B', k: 'k', h: 'k', m: 'a', S: { fill: 'm', shade: 'M', line: 'n' }, a: 'a' }],
  ['junk-thistle', [
    '...v.v.v....',
    '..vvvvvvv...',
    '...vvvvv....',
    '..dDDDDDd...',
    '...DdDdD....',
    '..dDDDDDd...',
    '.....D......',
    '.d.DDDDD.d..',
    '..DD.D.DD...',
    '.d...D...d..',
    '.....D......',
    '............',
  ], { v: { fill: 'v', light: 'q', shade: 'v', line: 'n' }, D: { fill: 'd', light: 'g', shade: 'D', line: 'c' }, d: 'c' }],
];

// ---------------------------------------------------------------------------------------------
// Training icons 12x12 and pop-up effects.
// ---------------------------------------------------------------------------------------------

const POLE: Mat = { fill: 'w', shade: 'e', line: 'M' };
const ICONS: [string, string[], Record<string, Mat | string>][] = [
  ['icon-train-jumps', [
    '...yyyyy....',
    '..y.....y...',
    '.y.......y..',
    '.y.......y..',
    '............',
    '.P........P.',
    '.PrrWWrrWWP.',
    '.P........P.',
    '.P........P.',
    '.PrrWWrrWWP.',
    '.P........P.',
    '............',
  ], { y: 'y', P: POLE, r: { fill: 'R', shade: 'r', line: 'p' }, W: { fill: 'w', shade: 'e', line: 'p' } }],
  ['icon-train-slalom', [
    '.PRRR.......',
    '.PRwR.......',
    '.PRRR..PLLL.',
    '.P.....PLLL.',
    '.P.....PLwL.',
    '.P.....PLLL.',
    '.P.....P....',
    '.P.yy..P....',
    '.Py..y.P..y.',
    'yP....yP.y..',
    '.P.....yy...',
    '............',
  ], { P: POLE, R: { fill: 'R', shade: 'r', line: 'p' }, L: { fill: 'l', light: 'L', shade: 'i', line: 'n' }, w: 'w', y: 'y' }],
  ['icon-train-treats', [
    '..........G.',
    '........GGG.',
    '.......GGG..',
    '.......OOO..',
    '...b...OOO..',
    '..RbR..OOO..',
    '.RwRRR.OO...',
    '.RRRRR.OO...',
    '.RRRRR.OO...',
    '..RRR..O....',
    '.......O....',
    '............',
  ], { O: { fill: 'o', light: 'y', shade: 'b', line: 'B' }, G: { fill: 'g', light: 'G', shade: 'D', line: 'c' }, R: { fill: 'R', light: 'q', shade: 'r', line: 'p' }, w: 'w', b: 'B' }],
];

/** Cross icon: a small log pile (three cut ends) like `cross-log`. */
function crossIcon(): PixelSprite {
  const g = grid(12, 12);
  for (const [cx, cy] of [[3.5, 8.5], [8.5, 8.5], [6, 4.5]] as const) { barrel(g, cx, cy, 3.2, 1); logEnd(g, cx, cy, 3.2); }
  return sprite(SIDE_VIEW.trainIcon('cross'), g);
}

const FX: [string, number, string[], Record<string, Mat | string>][] = [
  ['fx-heart', 11, [
    '...........',
    '..HH...HH..',
    '.HwHH.HHHH.',
    '.HwHHHHHHH.',
    '.HHHHHHHHH.',
    '..HHHHHHH..',
    '...HHHHH...',
    '....HHH....',
    '.....H.....',
    '...........',
  ], { H: { fill: 'R', light: 'q', shade: 'r', line: 'p' }, w: 'w' }],
  ['fx-minus1', 12, [
    '............',
    '.......NN...',
    '......NNN...',
    '.....NNNN...',
    '.NNNN..NN...',
    '.NNNN..NN...',
    '.......NN...',
    '.......NN...',
    '.....NNNNNN.',
    '............',
  ], { N: { fill: 'R', light: 'q', shade: 'r', line: 'p' } }],
];

function smallSprites(): PixelSprite[] {
  return [
    ...ITEMS.map(([key, mask, mats]) => paint(key, 12, mask, mats)),
    ...ICONS.map(([key, mask, mats]) => paint(key, 12, mask, mats)),
    crossIcon(),
    ...FX.map(([key, w, mask, mats]) => paint(key, w, mask, mats)),
  ];
}

// ---------------------------------------------------------------------------------------------

/** Every round-6 base key (no `@season` variants). */
export const ROUND6_BASE_KEYS: readonly string[] = [
  ...(['far', 'near'] as const).flatMap((s) => [SIDE_VIEW.flag.key(s), SIDE_VIEW.flag.key(s, true)]),
  ...(['log', 'double'] as const).flatMap((k) => [SIDE_VIEW.cross.key(k), SIDE_VIEW.cross.key(k, true)]),
  SIDE_VIEW.cross.key('ditch'), SIDE_VIEW.cross.key('hill'),
  ...SEASONS.map((s) => SIDE_VIEW.crossBg.key(s)),
  ...ITEMS.map(([k]) => k),
  ...TRAIN_ICONS.map((k) => SIDE_VIEW.trainIcon(k)),
  SIDE_VIEW.fx.heart, SIDE_VIEW.fx.minusOne,
];

export const ROUND6: PixelSprite[] = [
  ...flags(),
  ...crossSprites(),
  ...SEASONS.map((s) => crossBackground(s)),
  ...smallSprites(),
];
