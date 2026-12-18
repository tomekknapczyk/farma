/**
 * Treat-catching training (v3c spec 4.6). Pure and Phaser-free: the scene only draws a Treats game.
 *
 * Side view of a field `width` px wide; y grows downwards from the top (0) to the ground (TREATS.groundY).
 * The horse walks along the ground towards the finger (targetX) at a capped speed and turns to face its way.
 * Treats (carrot, apple, sugar) and junk (stone, boot, thistle) fall from the top, faster and faster; an item
 * is caught when its box meets the horse's box (+1 for a treat, -1 for junk, the counter never below 0) and
 * missed when it reaches the ground. The round lasts `durationMs`. max = number of treats.
 *
 * Fair layout (per seed): items reach the horse one at a time; each treat can be reached from the previous
 * one at the horse's speed; junk falls away from the strip between the treats before and after it, so going
 * from treat to treat never meets junk.
 */
import { createRng } from '../../core/rng';
import { TRAIN } from '../../core/config';
import { clampStars, trainingParams } from './progress';

export type TreatKind = 'carrot' | 'apple' | 'sugar';
export type JunkKind = 'stone' | 'boot' | 'thistle';

export const TREAT_KINDS: readonly TreatKind[] = ['carrot', 'apple', 'sugar'];
export const JUNK_KINDS: readonly JunkKind[] = ['stone', 'boot', 'thistle'];

export const TREATS = {
  /** Ground line (px from the top of the field; the horse stands on it). */
  groundY: 106,
  /** Horse hitbox: centre x ± horseHalfW, from the ground up to horseTop px above it (back and head). */
  horseHalfW: 12, horseTop: 20,
  /** Item hitbox: centre ± itemHalf (sprites ~12×12). */
  itemHalf: 6,
  /** Items and the horse stay this far from the field's sides. */
  margin: 16,
  /** Horse walk speed (px/s) at 0 stars; × speedMul with the stars. */
  horseSpeed: 150,
  /** Fall speed (px/s) at 0 stars at the start; it grows by fallAccel × (elapsed / duration); × speedMul. */
  fall0: 45, fallAccel: 1.0,
  /** First item reaches the horse at firstCatchS; the last one endPadS before the end. Catch times jitter ± jitter × spacing. */
  firstCatchS: 2.5, endPadS: 1.0, jitter: 0.15,
  /** Junk items per round: badBase + stars. */
  badBase: 4, badPerStar: 1,
  /** A treat is at most maxStepFrac × width and reachFrac of the horse's reach (in its time) from the previous one. */
  maxStepFrac: 0.4, reachFrac: 0.8,
  /** Junk keeps this extra gap (px) from the strip between the treats around it (beyond the two hitboxes). */
  clearPx: 8,
  substepMs: 16,
  /** Shortest round (ms): below it the catch times (firstCatchS .. duration - endPadS) would not fit. */
  minDurationMs: 5000,
} as const;

export interface TreatItem {
  /** Centre x and y (y down from the top of the field). */
  x: number;
  y: number;
  kind: TreatKind | JunkKind;
  good: boolean;
  caught: boolean;
  missed: boolean;
  /** When it appears at the top (y = -itemHalf) and when its bottom reaches the horse's back line. */
  readonly spawnMs: number;
  readonly catchMs: number;
  /** Fall speed (px/s). */
  readonly vy: number;
}

export interface Treats {
  items: TreatItem[];
  horseX: number;
  /** 1 = facing right, -1 = left. */
  facing: 1 | -1;
  /** The counter: +1 per treat, -1 per junk, never below 0 (the result). */
  score: number;
  /** Treats and junk caught. */
  good: number;
  bad: number;
  /** Number of treats in the round (the max score). */
  readonly max: number;
  timeMs: number;
  finished: boolean;
  readonly durationMs: number;
  readonly width: number;
  readonly stars: number;
  readonly horseSpeed: number;
}

/** `count` (treats) defaults to trainingParams('treats', stars).count; durationMs normally TRAIN.treatsMs (min TREATS.minDurationMs). */
export function createTreats(opts: { durationMs?: number; stars: number; seed: number; width: number; count?: number }): Treats {
  const durationMs = Math.max(TREATS.minDurationMs, opts.durationMs ?? TRAIN.treatsMs);
  const tp = trainingParams('treats', opts.stars);
  const stars = clampStars(opts.stars);
  const goods = Math.max(0, Math.floor(opts.count ?? tp.count));
  const bads = TREATS.badBase + TREATS.badPerStar * stars;
  const total = goods + bads;
  const rng = createRng(opts.seed);
  const W = opts.width;
  const lo = TREATS.margin, hi = W - TREATS.margin;
  const horseSpeed = TREATS.horseSpeed * tp.speedMul;
  const startX = W / 2;

  // which slots are treats (Fisher–Yates over the slot order)
  const isGood: boolean[] = [];
  for (let i = 0; i < total; i++) isGood.push(i < goods);
  for (let i = total - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    const t = isGood[i]; isGood[i] = isGood[j]; isGood[j] = t;
  }
  // catch times, evenly spread with a little jitter (always increasing)
  const first = TREATS.firstCatchS * 1000, last = durationMs - TREATS.endPadS * 1000;
  const step = total > 1 ? (last - first) / (total - 1) : 0;
  const catchMs: number[] = [];
  for (let i = 0; i < total; i++) {
    const j = i === 0 || i === total - 1 ? 0 : (rng.next() * 2 - 1) * TREATS.jitter * step;
    catchMs.push(first + i * step + j);
  }
  // treats: each reachable from the previous one (the horse starts in the middle)
  const xs: number[] = new Array(total).fill(NaN);
  let px = startX, pt = 0;
  for (let i = 0; i < total; i++) {
    if (!isGood[i]) continue;
    const maxDx = Math.min(TREATS.maxStepFrac * W, TREATS.reachFrac * horseSpeed * (catchMs[i] - pt) / 1000);
    xs[i] = clamp(px + (rng.next() * 2 - 1) * maxDx, lo, hi);
    px = xs[i]; pt = catchMs[i];
  }
  // junk: away from the strip between the treats before and after it
  const clr = TREATS.horseHalfW + TREATS.itemHalf + TREATS.clearPx;
  let prevGoodX = startX;
  for (let i = 0; i < total; i++) {
    if (isGood[i]) { prevGoodX = xs[i]; continue; }
    let nextGoodX = prevGoodX;
    for (let k = i + 1; k < total; k++) if (isGood[k]) { nextGoodX = xs[k]; break; }
    const left = Math.min(prevGoodX, nextGoodX) - clr, right = Math.max(prevGoodX, nextGoodX) + clr;
    const canL = left >= lo, canR = right <= hi;
    const r = rng.next(), u = rng.next();
    if (canL && (!canR || r < 0.5)) xs[i] = lo + u * (left - lo);
    else if (canR) xs[i] = right + u * (hi - right);
    // else: no room on this field, the junk is left out
  }

  const D = TREATS.groundY - TREATS.horseTop; // from y = -itemHalf (just above the top) to the back line
  const items: TreatItem[] = [];
  for (let i = 0; i < total; i++) {
    if (Number.isNaN(xs[i])) continue;
    const vy = TREATS.fall0 * tp.speedMul * (1 + TREATS.fallAccel * catchMs[i] / durationMs);
    const kinds = isGood[i] ? TREAT_KINDS : JUNK_KINDS;
    items.push({
      x: xs[i], y: -TREATS.itemHalf, kind: kinds[Math.floor(rng.next() * kinds.length)], good: isGood[i],
      caught: false, missed: false, spawnMs: catchMs[i] - (D / vy) * 1000, catchMs: catchMs[i], vy,
    });
  }
  return {
    items, horseX: startX, facing: 1, score: 0, good: 0, bad: 0, max: goods, timeMs: 0, finished: false,
    durationMs, width: W, stars, horseSpeed,
  };
}

/** Advances the round by dtMs; `targetX` = where the finger is (null = no finger: the horse stands). */
export function stepTreats(game: Treats, dtMs: number, targetX: number | null): void {
  if (game.finished || !(dtMs > 0)) return;
  const lo = TREATS.margin, hi = game.width - TREATS.margin;
  let left = dtMs;
  while (left > 0 && !game.finished) {
    const ms = Math.min(left, TREATS.substepMs, game.durationMs - game.timeMs);
    left -= ms;
    game.timeMs += ms;
    if (targetX !== null && Number.isFinite(targetX)) {
      const goal = clamp(targetX, lo, hi);
      const d = goal - game.horseX;
      const maxD = game.horseSpeed * (ms / 1000);
      if (d !== 0) game.facing = d > 0 ? 1 : -1;
      game.horseX = Math.abs(d) <= maxD ? goal : game.horseX + Math.sign(d) * maxD;
    }
    for (const it of game.items) {
      if (it.caught || it.missed || game.timeMs < it.spawnMs) continue;
      it.y = -TREATS.itemHalf + (it.vy * (game.timeMs - it.spawnMs)) / 1000;
      if (Math.abs(it.x - game.horseX) < TREATS.horseHalfW + TREATS.itemHalf
        && it.y + TREATS.itemHalf >= TREATS.groundY - TREATS.horseTop && it.y - TREATS.itemHalf < TREATS.groundY) {
        it.caught = true;
        if (it.good) { game.good++; game.score++; } else { game.bad++; game.score = Math.max(0, game.score - 1); }
      } else if (it.y - TREATS.itemHalf >= TREATS.groundY) {
        it.missed = true;
      }
    }
    if (game.timeMs >= game.durationMs) {
      game.finished = true;
      for (const it of game.items) if (!it.caught) it.missed = true;
    }
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
