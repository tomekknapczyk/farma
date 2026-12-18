/**
 * Cross-country training (v3c spec 4.5). Pure and Phaser-free: the scene only draws a Cross.
 *
 * Same horse and jump as the jumps training (pressJump / substepJumper / touchesBar from jump/physics.ts), over
 * terrain obstacles:
 * - log: a plain jump (the body must clear it, like a rail);
 * - ditch: water, wider than a log (take off earlier); the hooves must not touch the water;
 * - double: two logs one jump-length apart: a 2nd tap any time during the jump over the 1st log (kept for the
 *   whole jump, CROSS.airPressBufferMs; elsewhere the usual 120 ms) jumps again on landing, so a quick tap-tap clears both; a tap after the landing works
 *   too. Clean only if both logs are clear;
 * - hill: no jump; the horse slows uphill and speeds up downhill and the terrain rises (terrainAt). Never counts.
 * Score: clean jumpable obstacles; max = their number (= trainingParams('cross', stars).count).
 * Units: side-view world px like the jump run; `horseY` is the height above the local terrain.
 */
import { createRng } from '../../core/rng';
import {
  HORSE_BODY, idealTakeoffFor, JUMP, jumpParams, pastBar, pressJump, substepJumper, touchesBar, type Jumper,
} from '../jump/physics';

export type CrossKind = 'log' | 'ditch' | 'double' | 'hill';
export type CrossBarKind = Exclude<CrossKind, 'hill'>;

export const CROSS = {
  /** Sprite width w (suggested; bottom row = ground), the bar [l, r) relative to the sprite centre x, its height above the ground. */
  log: { w: 16, l: -6, r: 6, height: 10 },
  /** Water [l, r): hooves (lift 0) must be above `height` all the way across. */
  ditch: { w: 32, l: -12, r: 12, height: 2 },
  /** Each of the two logs of a double (one `cross-double` sprite per log). */
  double: { w: 16, l: -6, r: 6, height: 10 },
  /** Hill: length, top height (px) and speed factors up/down. */
  hill: { len: 72, h: 10, up: 0.75, down: 1.3 },
  /**
   * Double: the 2nd log's ideal take-off comes this long after the ideal landing of the 1st jump (s). 0 = a jump
   * straight on landing is as good for the 2nd log as the 1st jump was for the 1st (same window, both directions).
   */
  doubleDelayS: 0,
  /**
   * During the jump over a double's 1st log a tap is kept this long (ms) and jumps on landing: longer than any jump
   * (5 stars: 1450 ms), so a child's quick tap-tap on a double always works. Every other jump (single logs and
   * ditches, the 2nd log; the jumps and the competition) keeps JUMP.bufferMs (120 ms), so spam taps never re-jump.
   */
  airPressBufferMs: 1500,
  /** A hill starts at least this long after the ideal landing of the jump before it (s). */
  hillAfterS: 0.5,
  /** Chances per obstacle after the first (always a log): ditch, double; a hill before it. */
  ditchChance: 0.25, doubleChance: 0.2, hillChance: 0.35,
  /** Ground run before the first obstacle and after the last one (s). */
  leadInS: 2.5, runOutS: 1.5,
  /** Time between take-offs of two obstacles (s): base + random 0..jitter (never below the fair minimum). */
  gapS: 3.0, gapJitterS: 0.8,
} as const;

export interface CrossObstacle {
  kind: CrossKind;
  /** log/ditch: the bar x; double: the 1st log; hill: where it starts. */
  x: number;
  /** log/ditch: = x; double: the 2nd log; hill: where it ends. */
  x2: number;
  /** Any bar touched (a hill never). */
  hit: boolean;
  passed: boolean;
}

/** One thing to jump: a log, a ditch or one log of a double. Ordered by x. */
export interface CrossBar {
  /** Centre x of its sprite (origin 0.5, 1). */
  x: number;
  kind: CrossBarKind;
  /** Bar range [x + l, x + r) and height (px) above the ground. */
  readonly l: number;
  readonly r: number;
  readonly height: number;
  /** HORSE_BODY.bottom: the body must clear it; 0: the hooves must (water). */
  readonly lift: number;
  /** Index into obstacles. */
  readonly obstacle: number;
  hit: boolean;
  passed: boolean;
}

export interface Cross extends Jumper {
  obstacles: CrossObstacle[];
  bars: CrossBar[];
  /** Clean jumpable obstacles so far (the score). */
  clean: number;
  /** Number of jumpable obstacles (the max score). */
  readonly max: number;
  finished: boolean;
  /** Base run speed (px/s) and the current one (slower uphill, faster downhill). */
  readonly speed: number;
  vx: number;
  readonly stars: number;
  readonly endX: number;
  /** Index of the first bar not yet passed. */
  next: number;
  /** run.next at the last take-off: which bar the current (or last) jump is for. */
  jumpFor: number;
}

function barSpec(kind: CrossBarKind): { l: number; r: number; height: number; lift: number } {
  const c = CROSS[kind];
  return { l: c.l, r: c.r, height: c.height, lift: kind === 'ditch' ? 0 : HORSE_BODY.bottom };
}

/** `count` and `speed` come from trainingParams('cross', stars) and JUMP.speed.training × speedMul. */
export function createCross(opts: { count: number; speed: number; stars: number; seed: number }): Cross {
  const rng = createRng(opts.seed);
  const p = jumpParams(opts.stars);
  const speed = opts.speed;
  const airPx = speed * (p.airMs / 1000);
  const obstacles: CrossObstacle[] = [];
  const bars: CrossBar[] = [];
  /** Bar x whose ideal take-off is at or after `t`. */
  const barAt = (t: number, kind: CrossBarKind): number => {
    const b = barSpec(kind);
    return Math.ceil(t + (t - idealTakeoffFor(p, speed, t, b.l, b.r)));
  };
  const ideal = (b: CrossBar): number => idealTakeoffFor(p, speed, b.x, b.l, b.r);
  const addBar = (x: number, kind: CrossBarKind, obstacle: number): CrossBar => {
    const b: CrossBar = { x, kind, ...barSpec(kind), obstacle, hit: false, passed: false };
    bars.push(b);
    return b;
  };

  let lastTakeoff = 0;
  for (let i = 0; i < opts.count; i++) {
    let t: number;
    if (i === 0) {
      t = speed * CROSS.leadInS;
    } else {
      const landed = lastTakeoff + airPx;
      t = Math.max(landed + speed * JUMP.reactionS, lastTakeoff + speed * (CROSS.gapS + rng.next() * CROSS.gapJitterS));
      if (rng.next() < CROSS.hillChance) {
        const start = Math.ceil(landed + speed * CROSS.hillAfterS);
        const end = start + CROSS.hill.len;
        obstacles.push({ kind: 'hill', x: start, x2: end, hit: false, passed: false });
        t = Math.max(t, end + speed * JUMP.reactionS);
      }
    }
    const roll = i === 0 ? 1 : rng.next();
    const kind: CrossBarKind = roll < CROSS.ditchChance ? 'ditch' : roll < CROSS.ditchChance + CROSS.doubleChance ? 'double' : 'log';
    const oi = obstacles.length;
    const first = addBar(barAt(t, kind), kind, oi);
    lastTakeoff = ideal(first);
    let x2 = first.x;
    if (kind === 'double') {
      const second = addBar(barAt(lastTakeoff + airPx + speed * CROSS.doubleDelayS, kind), kind, oi);
      lastTakeoff = ideal(second);
      x2 = second.x;
    }
    obstacles.push({ kind, x: first.x, x2, hit: false, passed: false });
  }
  const lastBar = bars[bars.length - 1];
  return {
    x: 0, horseY: 0, vy: 0, onGround: true, timeMs: 0, bufferMs: 0, v0: p.v0, g: p.g,
    obstacles, bars, clean: 0, max: opts.count, finished: false,
    speed, vx: speed, stars: opts.stars,
    endX: (lastBar ? lastBar.x + lastBar.r : 0) + Math.round(speed * CROSS.runOutS), next: 0, jumpFor: -1,
  };
}

/** Height of the terrain (px above the base ground) at x: a smooth bump on hills, 0 elsewhere. */
export function terrainAt(run: Cross, x: number): number {
  for (const o of run.obstacles) {
    if (o.kind === 'hill' && x >= o.x && x <= o.x2) return CROSS.hill.h * Math.sin((Math.PI * (x - o.x)) / (o.x2 - o.x));
  }
  return 0;
}

/** Run speed at x: slower on the way up a hill, faster on the way down. */
function speedAt(run: Cross, x: number): number {
  for (const o of run.obstacles) {
    if (o.kind === 'hill' && x >= o.x && x < o.x2) return run.speed * (x < (o.x + o.x2) / 2 ? CROSS.hill.up : CROSS.hill.down);
  }
  return run.speed;
}

/** Advances the run by dtMs; `jumpPressed` = a tap this step (jump, or in the air: jump again on landing). */
export function stepCross(run: Cross, dtMs: number, jumpPressed: boolean): void {
  if (run.finished || !(dtMs > 0)) return;
  if (jumpPressed && pressJump(run, overDoubleFirst(run) ? CROSS.airPressBufferMs : JUMP.bufferMs)) run.jumpFor = run.next;
  let left = dtMs;
  while (left > 0 && !run.finished) {
    const ms = Math.min(left, JUMP.substepMs);
    left -= ms;
    run.vx = speedAt(run, run.x);
    if (substepJumper(run, ms, run.vx)) run.jumpFor = run.next;
    checkBar(run);
    for (const o of run.obstacles) if (o.kind === 'hill' && !o.passed && run.x >= o.x2) o.passed = true;
    if (run.x >= run.endX) run.finished = true;
  }
}

/** In the air on a jump taken for a double's 1st log (the tap-tap: a tap now waits for the landing). */
function overDoubleFirst(run: Cross): boolean {
  if (run.onGround) return false;
  const b = run.bars[run.jumpFor];
  const n = run.bars[run.jumpFor + 1];
  return !!b && b.kind === 'double' && !!n && n.obstacle === b.obstacle;
}

function checkBar(run: Cross): void {
  const b = run.bars[run.next];
  if (!b) return;
  if (!b.hit && touchesBar(run, b.x, b.l, b.r, b.height, b.lift)) {
    b.hit = true;
    run.obstacles[b.obstacle].hit = true;
  }
  if (pastBar(run, b.x, b.r)) {
    b.passed = true;
    run.next++;
    const o = run.obstacles[b.obstacle];
    const nb = run.bars[run.next];
    if (!nb || nb.obstacle !== b.obstacle) { // the obstacle's last bar
      o.passed = true;
      if (!o.hit) run.clean++;
    }
  }
}

/**
 * Horse x at which a press gives the most margin for bar i (at the base speed; bars are never on hills).
 * Used by tests and the debug autoplay; the game never shows it.
 */
export function idealCrossTakeoffX(run: Cross, i: number): number {
  const b = run.bars[i];
  return idealTakeoffFor(run, run.speed, b.x, b.l, b.r);
}
