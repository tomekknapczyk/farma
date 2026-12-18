/**
 * Jump mini-game physics (spec 4.3–4.4). Pure and Phaser-free: the scene only draws a Run.
 *
 * Units are side-view world pixels (= sprite pixels, see SIDE_VIEW) and seconds inside, ms at the API.
 * `x` is the horse's centre x (sprite origin 0.5); `horseY` is its height above the ground line (up = +).
 * The horse runs right at a constant speed; a press on the ground starts a parabolic jump. A fence is
 * knocked down when the horse's body box overlaps the poles in x while the body is below the top pole.
 * The horse never falls: a knocked fence is just marked `hit` and the run goes on.
 */
import { createRng } from '../../core/rng';
import { SIDE_VIEW, type FenceKind } from '../../art/sideView';

const H = SIDE_VIEW.horse;
const F = SIDE_VIEW.fence;

/** Body box of the horse relative to its centre x: [left, right) in px. */
const BODY_L = H.body.x0 - H.w / 2;
const BODY_R = H.body.x1 + 1 - H.w / 2;
/** Height of the body's lowest row above the ground (hoof row = 0). */
const BODY_BOTTOM = H.hoofY - H.body.y1;

/** Pole range of each fence kind relative to its centre x: [left, right) in px (precomputed). */
const POLES: Record<FenceKind, readonly [number, number]> = {
  rail: [F.rail.poleX[0] - F.rail.w / 2, F.rail.poleX[1] + 1 - F.rail.w / 2],
  oxer: [F.oxer.poleX[0] - F.oxer.w / 2, F.oxer.poleX[1] + 1 - F.oxer.w / 2],
};
/** Height of the top pole (its top edge) above the ground. */
const fenceHeight = (kind: FenceKind): number => F[kind].h - F[kind].topY;

export const JUMP = {
  /** Run speed in px/s. A competition is a bit faster (spec 4.4). */
  speed: { training: 60, competition: 69 },
  /** Jump peak (px) and air time (ms) at 0 stars, and what each star adds: higher and floatier = easier timing. */
  peak0: 17, peakPerStar: 1,
  airMs0: 1150, airMsPerStar: 60,
  /** Ground run before the first fence and after the last one (s). */
  leadInS: 2.5, runOutS: 1.5,
  /** Time between fences (s): base + random 0..jitter (per seed). */
  gapS: 3.0, gapJitterS: 0.8,
  /** Fairness: after landing a jump there is at least this long to react before the next take-off. */
  reactionS: 0.7,
  /** Chance of an oxer (wider, so a shorter window) per mode; the first fence is always a rail. */
  oxerChance: { training: 0.2, competition: 0.35 },
  /** Distance (px) the horse's body overlaps a fence's poles: body width + pole width. */
  overlapPx: {
    rail: (BODY_R - BODY_L) + (POLES.rail[1] - POLES.rail[0]),
    oxer: (BODY_R - BODY_L) + (POLES.oxer[1] - POLES.oxer[0]),
  },
  /** Physics substep (ms): any dt is split, so a long frame never tunnels through a fence. */
  substepMs: 8,
  /** A press made in the air up to this long before landing is kept and jumps on landing (a child taps early). */
  bufferMs: 120,
} as const;

export interface JumpFence {
  /** Centre x of the fence sprite (origin 0.5, 1). */
  x: number;
  /** Top of the highest pole above the ground (px). */
  height: number;
  kind: FenceKind;
  hit: boolean;
  passed: boolean;
}

/**
 * The jumping horse, shared by the jump and cross-country runs (pressJump / substepJumper): position, height above
 * the local ground, vertical speed and the buffered press.
 */
export interface Jumper {
  x: number;
  horseY: number;
  vy: number;
  onGround: boolean;
  /** Elapsed run time (ms). */
  timeMs: number;
  /** Time left (ms) on a press made in the air: > 0 at landing = jump again at once. */
  bufferMs: number;
  /** Jump take-off speed (px/s) and gravity (px/s²) for the stars. */
  readonly v0: number;
  readonly g: number;
}

export interface Run extends Jumper {
  fences: JumpFence[];
  clean: number;
  finished: boolean;
  readonly speed: number;
  readonly stars: number;
  /** The run finishes when the horse reaches this x. */
  readonly endX: number;
  /** Index of the first fence not yet passed. */
  next: number;
}

/** Horse body box relative to its centre x ([l, r) px) and the height of its lowest row above the ground. */
export const HORSE_BODY = { l: BODY_L, r: BODY_R, bottom: BODY_BOTTOM } as const;

/** Jump shape for 0..5 stars: peak height (px), air time (ms), take-off speed and gravity. */
export function jumpParams(stars: number): { peak: number; airMs: number; v0: number; g: number } {
  const s = Math.max(0, Math.min(5, stars));
  const peak = JUMP.peak0 + JUMP.peakPerStar * s;
  const airMs = JUMP.airMs0 + JUMP.airMsPerStar * s;
  const t = airMs / 1000;
  return { peak, airMs, v0: (4 * peak) / t, g: (8 * peak) / (t * t) };
}

/** `oxerChance` defaults to the competition chance; the scene passes JUMP.oxerChance[mode]. */
export function createRun(opts: { fences: number; speed: number; stars: number; seed: number; oxerChance?: number }): Run {
  const oxerChance = opts.oxerChance ?? JUMP.oxerChance.competition;
  const rng = createRng(opts.seed);
  const p = jumpParams(opts.stars);
  const fences: JumpFence[] = [];
  // fair: a full jump + reaction time fit between two fences, whatever the seed
  const minGap = opts.speed * (p.airMs / 1000 + JUMP.reactionS) + JUMP.overlapPx.oxer;
  let x = Math.round(opts.speed * JUMP.leadInS);
  for (let i = 0; i < opts.fences; i++) {
    if (i > 0) x += Math.ceil(Math.max(minGap, opts.speed * (JUMP.gapS + rng.next() * JUMP.gapJitterS)));
    const kind: FenceKind = i > 0 && rng.next() < oxerChance ? 'oxer' : 'rail';
    fences.push({ x, height: fenceHeight(kind), kind, hit: false, passed: false });
  }
  return {
    x: 0, horseY: 0, vy: 0, onGround: true, fences, clean: 0, finished: false, timeMs: 0,
    speed: opts.speed, stars: opts.stars, v0: p.v0, g: p.g,
    endX: x + Math.round(opts.speed * JUMP.runOutS), next: 0, bufferMs: 0,
  };
}

/**
 * Advances the run by dtMs. `jumpPressed` = a tap during this step: starts a jump if the horse is on the ground;
 * in the air it is buffered for JUMP.bufferMs and, if the horse lands within that time, it jumps on landing.
 */
export function stepRun(run: Run, dtMs: number, jumpPressed: boolean): void {
  if (run.finished || !(dtMs > 0)) return;
  if (jumpPressed) pressJump(run);
  let left = dtMs;
  while (left > 0 && !run.finished) {
    const ms = Math.min(left, JUMP.substepMs);
    left -= ms;
    substepJumper(run, ms, run.speed);
    checkFence(run);
    if (run.x >= run.endX) run.finished = true;
  }
}

/**
 * A tap: take off from the ground, or in the air keep the press for `bufferMs` (jumps again on landing).
 * The jumps and the competition use JUMP.bufferMs; cross-country keeps a press for the whole jump over a double's
 * 1st log (CROSS). Returns true when the horse took off.
 */
export function pressJump(j: Jumper, bufferMs: number = JUMP.bufferMs): boolean {
  if (j.onGround) {
    j.onGround = false;
    j.vy = j.v0;
    j.bufferMs = 0;
    return true;
  }
  j.bufferMs = bufferMs;
  return false;
}

/**
 * One physics substep (ms <= JUMP.substepMs): run right at `speed` px/s, fly, land (or bounce off a buffered press).
 * Returns true when a buffered press took the horse off again at landing.
 */
export function substepJumper(j: Jumper, ms: number, speed: number): boolean {
  let again = false;
  const t = ms / 1000;
  j.timeMs += ms;
  j.x += speed * t;
  if (!j.onGround) {
    j.horseY += j.vy * t - 0.5 * j.g * t * t;
    j.vy -= j.g * t;
    if (j.horseY <= 0) {
      j.horseY = 0;
      if (j.bufferMs > 0) { j.vy = j.v0; j.bufferMs = 0; again = true; } // buffered press: off again at once
      else { j.vy = 0; j.onGround = true; }
    }
  }
  if (j.bufferMs > 0) j.bufferMs = Math.max(0, j.bufferMs - ms);
  return again;
}

/**
 * Whether the horse touches a bar at `barX` spanning [barX + l, barX + r) up to `height` above the ground:
 * its body box overlaps the bar in x while the box bottom (`lift` above the hooves: HORSE_BODY.bottom for
 * poles and logs the body must clear, 0 for water the hooves must not touch) is below `height`.
 */
export function touchesBar(j: Jumper, barX: number, l: number, r: number, height: number, lift: number): boolean {
  return j.x + BODY_R > barX + l && j.x + BODY_L < barX + r && j.horseY + lift < height;
}

/** Whether the horse's body is completely past a bar whose far edge is at barX + r. */
export function pastBar(j: Jumper, barX: number, r: number): boolean {
  return j.x + BODY_L >= barX + r;
}

/**
 * Horse x for a press with the most margin over a bar [barX + l, barX + r) at a constant run `speed`: the jump's
 * peak lands over the middle of the overlap.
 */
export function idealTakeoffFor(j: Pick<Jumper, 'v0' | 'g'>, speed: number, barX: number, l: number, r: number): number {
  const overlapCentre = barX + (l + r) / 2 - (BODY_L + BODY_R) / 2;
  const airS = (2 * j.v0) / j.g;
  return overlapCentre - (speed * airS) / 2;
}

function checkFence(run: Run): void {
  const f = run.fences[run.next];
  if (!f) return;
  const [pl, pr] = POLES[f.kind];
  if (!f.hit && touchesBar(run, f.x, pl, pr, f.height, BODY_BOTTOM)) f.hit = true;
  if (pastBar(run, f.x, pr)) {
    f.passed = true;
    if (!f.hit) run.clean++;
    run.next++;
  }
}

/**
 * Horse x at which a press gives the most margin for fence i: the jump's peak lands over the middle of
 * the overlap. Used by tests and the debug autoplay; the game never shows it.
 */
export function idealTakeoffX(run: Run, i: number): number {
  const f = run.fences[i];
  const [pl, pr] = POLES[f.kind];
  return idealTakeoffFor(run, run.speed, f.x, pl, pr);
}
