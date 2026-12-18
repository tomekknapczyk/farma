/**
 * Slalom training (v3c spec 4.4). Pure and Phaser-free: the scene only draws a Slalom.
 *
 * Side view like the jumps: the horse runs right at a constant speed on one of two lanes, near (bottom, the
 * start lane) or far (top). A flag says which side to pass it on: 'far' (red, pass above) or 'near' (blue,
 * pass below). A tap asks for a lane; the horse moves there smoothly in SLALOM.laneMs. A flag is judged when
 * the horse's centre reaches its x: ok if the horse is at least half-way on the flag's lane. A wrong side just
 * marks the flag (it wobbles) and the run goes on.
 */
import { createRng } from '../../core/rng';

export type Lane = 'near' | 'far';

export const SLALOM = {
  /** Time to change lanes fully (ms). */
  laneMs: 500,
  /** Fairness: after passing a flag (or the start) there is this long to react, plus laneMs, before the next flag. */
  reactionS: 0.7,
  /** Ground run before the first flag and after the last one (s). */
  leadInS: 2.5, runOutS: 1.5,
  /** Time between flags (s): base + random 0..jitter (per seed). */
  gapS: 2.0, gapJitterS: 0.8,
  /** Chance the next flag is on the other side than the previous one (the first: 50/50). */
  switchChance: 0.6,
  /** Physics substep (ms): a long frame never skips a flag's judgement point. */
  substepMs: 8,
} as const;

export interface SlalomFlag {
  /** x of the flag pole (world px, same units as the jump run). */
  x: number;
  /** The side the horse must pass on: 'far' = red (above), 'near' = blue (below). */
  side: Lane;
  passed: boolean;
  /** Passed on the right side (valid once `passed`). */
  ok: boolean;
}

export interface Slalom {
  /** Horse centre x. */
  x: number;
  /** Lane position 0 = near (bottom) .. 1 = far (top); the scene interpolates the horse's y with it. */
  lane: number;
  /** The lane the horse is heading to. */
  target: Lane;
  flags: SlalomFlag[];
  /** Flags passed on the right side (the score; max = flags.length). */
  ok: number;
  finished: boolean;
  timeMs: number;
  readonly speed: number;
  readonly stars: number;
  readonly endX: number;
  /** Index of the first flag not yet passed. */
  next: number;
}

/** `count` and `speed` come from trainingParams('slalom', stars) and JUMP.speed.training × speedMul. */
export function createSlalom(opts: { count: number; speed: number; stars: number; seed: number }): Slalom {
  const rng = createRng(opts.seed);
  const minGap = opts.speed * (SLALOM.laneMs / 1000 + SLALOM.reactionS);
  const flags: SlalomFlag[] = [];
  let x = Math.ceil(Math.max(minGap, opts.speed * SLALOM.leadInS));
  let side: Lane = rng.next() < 0.5 ? 'far' : 'near';
  for (let i = 0; i < opts.count; i++) {
    if (i > 0) {
      x += Math.ceil(Math.max(minGap, opts.speed * (SLALOM.gapS + rng.next() * SLALOM.gapJitterS)));
      if (rng.next() < SLALOM.switchChance) side = side === 'far' ? 'near' : 'far';
    }
    flags.push({ x, side, passed: false, ok: false });
  }
  return {
    x: 0, lane: 0, target: 'near', flags, ok: 0, finished: false, timeMs: 0,
    speed: opts.speed, stars: opts.stars, endX: x + Math.round(opts.speed * SLALOM.runOutS), next: 0,
  };
}

/** Advances the run by dtMs. `lane` = a tap this step asking for that lane (null = no tap; keep heading). */
export function stepSlalom(run: Slalom, dtMs: number, lane: Lane | null): void {
  if (run.finished || !(dtMs > 0)) return;
  if (lane) run.target = lane;
  let left = dtMs;
  while (left > 0 && !run.finished) {
    const ms = Math.min(left, SLALOM.substepMs);
    left -= ms;
    run.timeMs += ms;
    run.x += run.speed * (ms / 1000);
    const goal = run.target === 'far' ? 1 : 0;
    const d = ms / SLALOM.laneMs;
    run.lane = run.lane < goal ? Math.min(goal, run.lane + d) : Math.max(goal, run.lane - d);
    const f = run.flags[run.next];
    if (f && run.x >= f.x) {
      f.passed = true;
      f.ok = f.side === 'far' ? run.lane >= 0.5 : run.lane < 0.5;
      if (f.ok) run.ok++;
      run.next++;
    }
    if (run.x >= run.endX) run.finished = true;
  }
}
