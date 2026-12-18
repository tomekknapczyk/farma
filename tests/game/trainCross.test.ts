import { describe, expect, it } from 'vitest';
import { JUMP, jumpParams } from '../../src/game/jump/physics';
import { trainingParams } from '../../src/game/train/progress';
import { CROSS, createCross, idealCrossTakeoffX, stepCross, terrainAt, type Cross } from '../../src/game/train/cross';

const DT = 16;
const make = (stars: number, seed: number): Cross => {
  const p = trainingParams('cross', stars);
  return createCross({ count: p.count, speed: JUMP.speed.training * p.speedMul, stars, seed });
};
function play(run: Cross, press: (r: Cross) => boolean, dt = DT): Cross {
  for (let i = 0; i < 100_000 && !run.finished; i++) stepCross(run, dt, press(run));
  return run;
}
/** Presses once per bar (except `skip`), on the first step where the horse reaches `target(i)`. */
function pressEach(run: Cross, target: (i: number) => number, skip = -1): Cross {
  let next = 0;
  return play(run, (r) => {
    if (next < r.bars.length && r.x >= target(next)) { next++; return next - 1 !== skip; }
    return false;
  });
}

describe('cross-country', () => {
  it('an ideal bot clears every obstacle incl. doubles and ditches (seeds 1-50, stars 0-5)', () => {
    let doubles = 0, ditches = 0, hills = 0;
    for (let stars = 0; stars <= 5; stars++) {
      for (let seed = 1; seed <= 50; seed++) {
        const run = make(stars, seed);
        pressEach(run, (i) => idealCrossTakeoffX(run, i));
        expect(run.finished).toBe(true);
        expect(run.max).toBe(8 + stars);
        expect(run.clean).toBe(run.max);
        const jumps = run.obstacles.filter((o) => o.kind !== 'hill');
        expect(jumps).toHaveLength(8 + stars);
        expect(jumps.every((o) => o.passed && !o.hit)).toBe(true);
        doubles += run.obstacles.filter((o) => o.kind === 'double').length;
        ditches += run.obstacles.filter((o) => o.kind === 'ditch').length;
        hills += run.obstacles.filter((o) => o.kind === 'hill').length;
      }
    }
    expect(doubles).toBeGreaterThan(100);
    expect(ditches).toBeGreaterThan(100);
    expect(hills).toBeGreaterThan(100);
  });

  it('without jumping the score is 0 and hills do not count', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const run = play(make(0, seed), () => false);
      expect(run.finished).toBe(true);
      expect(run.clean).toBe(0);
      const jumps = run.obstacles.filter((o) => o.kind !== 'hill');
      expect(jumps.every((o) => o.hit && o.passed)).toBe(true);
      expect(run.obstacles.filter((o) => o.kind === 'hill').every((o) => o.passed && !o.hit)).toBe(true);
    }
  });

  it('a double has two bars: jump once (clear only the first) = not clean', () => {
    const seed = findSeed((r) => r.obstacles.some((o) => o.kind === 'double'));
    const run = make(0, seed);
    const d = run.obstacles.findIndex((o) => o.kind === 'double');
    const bars = run.bars.map((b, i) => ({ b, i })).filter(({ b }) => b.obstacle === d);
    expect(bars).toHaveLength(2);
    expect(bars[1].b.x - bars[0].b.x).toBeGreaterThan(0);
    pressEach(run, (i) => idealCrossTakeoffX(run, i), bars[1].i);
    expect(bars[0].b.hit).toBe(false);
    expect(bars[1].b.hit).toBe(true);
    expect(run.obstacles[d].hit).toBe(true);
    expect(run.clean).toBe(run.max - 1);
  });

  it('double: tapping again during the descent (buffered) jumps on landing and clears the second bar', () => {
    for (let stars = 0; stars <= 5; stars++) {
      const seed = findSeed((r) => r.obstacles.some((o) => o.kind === 'double'), stars);
      const run = make(stars, seed);
      const d = run.obstacles.findIndex((o) => o.kind === 'double');
      const second = run.bars.findIndex((b) => b.obstacle === d && b.x === run.obstacles[d].x2);
      const airPx = run.speed * jumpParams(stars).airMs / 1000;
      // press for the 2nd bar 80 ms before landing of the 1st (ideal) jump: the buffer takes it
      pressEach(run, (i) => (i === second ? idealCrossTakeoffX(run, i - 1) + airPx - run.speed * 0.08 : idealCrossTakeoffX(run, i)));
      expect(run.obstacles[d].hit).toBe(false);
    }
  });

  it('the ditch is wider than a log: the latest clean take-off comes earlier (relative to its centre)', () => {
    expect(CROSS.ditch.w).toBeGreaterThan(CROSS.log.w);
    expect(CROSS.ditch.r - CROSS.ditch.l).toBeGreaterThan(CROSS.log.r - CROSS.log.l);
    const seed = findSeed((r) => r.bars.some((b) => b.kind === 'ditch') && r.bars.some((b, i) => i > 0 && b.kind === 'log'));
    const probe = make(0, seed);
    const di = probe.bars.findIndex((b) => b.kind === 'ditch');
    const li = probe.bars.findIndex((b, i) => i > 0 && b.kind === 'log');
    /** Latest press (px after the ideal take-off, 1 px steps) that still clears bar i, measured from the bar's x. */
    const latest = (i: number): number => {
      let best = -Infinity;
      for (let off = -40; off <= 40; off++) {
        const run = make(0, seed);
        pressEach(run, (k) => idealCrossTakeoffX(run, k) + (k === i ? off : 0));
        if (!run.bars[i].hit) best = idealCrossTakeoffX(run, i) + off - run.bars[i].x;
      }
      return best;
    };
    expect(latest(di)).toBeLessThan(latest(li) - 3);
  });

  it('0 stars is playable for a child: clean window log >= 450 ms, ditch >= 330 ms, 2nd log of a double >= 400 ms', () => {
    const windowMs = (pick: (r: Cross) => number): number => {
      const seed = findSeed((r) => pick(r) > 0);
      const idx = pick(make(0, seed));
      let n = 0;
      for (let off = -40; off <= 40; off += 0.5) {
        const run = make(0, seed);
        pressEach(run, (k) => idealCrossTakeoffX(run, k) + (k === idx ? off : 0));
        if (!run.bars[idx].hit) n++;
      }
      return (n * 0.5 / JUMP.speed.training) * 1000;
    };
    expect(windowMs((r) => r.bars.findIndex((b, i) => i > 0 && b.kind === 'log'))).toBeGreaterThanOrEqual(450);
    expect(windowMs((r) => r.bars.findIndex((b) => b.kind === 'ditch'))).toBeGreaterThanOrEqual(330);
    expect(windowMs((r) => r.bars.findIndex((b, i) => i > 0 && b.kind === 'double' && r.bars[i - 1].obstacle === b.obstacle))).toBeGreaterThanOrEqual(400);
  });

  /**
   * Plays the run with ideal presses, except the double `d`: its 1st log pressed `off1Ms` after the ideal moment,
   * the 2nd tap `tap2Ms` after the 1st tap (whatever the horse is doing then). 1 ms steps.
   */
  function tapTap(stars: number, seed: number, off1Ms: number, tap2Ms: number): { h1: boolean; h2: boolean } {
    const run = make(stars, seed);
    const d = run.obstacles.findIndex((o) => o.kind === 'double');
    const b1 = run.bars.findIndex((b) => b.obstacle === d);
    let next = 0, t1 = -1, p2 = false;
    while (!run.finished) {
      let press = false;
      if (next < b1 && run.x >= idealCrossTakeoffX(run, next)) { press = true; next++; }
      else if (next === b1 && run.x >= idealCrossTakeoffX(run, b1) + run.speed * off1Ms / 1000) { press = true; next = b1 + 2; t1 = run.timeMs; }
      else if (t1 >= 0 && !p2 && run.timeMs >= t1 + tap2Ms) { press = true; p2 = true; }
      else if (p2 && next < run.bars.length && run.x >= idealCrossTakeoffX(run, next)) { press = true; next++; }
      stepCross(run, 1, press);
    }
    return { h1: run.bars[b1].hit, h2: run.bars[b1 + 1].hit };
  }
  /** Latest 1st-log press offset (ms after ideal, 10 ms steps) that still clears the 1st log. */
  function lateClean(stars: number, seed: number): number {
    let late = 0;
    for (let o = 0; o <= 600; o += 10) if (!tapTap(stars, seed, o, 1e9).h1) late = o;
    return late;
  }

  it('double, quick tap-tap: a late-but-clean 1st jump + a 2nd tap 300 ms later clears both logs (stars 0 and 5)', () => {
    expect(CROSS.airPressBufferMs).toBeGreaterThanOrEqual(jumpParams(5).airMs);
    for (const stars of [0, 5]) {
      const seed = findSeed((r) => r.obstacles.some((o) => o.kind === 'double'), stars);
      for (const off1 of [lateClean(stars, seed), 0, -lateClean(stars, seed)]) {
        const r = tapTap(stars, seed, off1, 300);
        expect(r).toEqual({ h1: false, h2: false });
      }
    }
  });

  it('double: after a late-but-clean 1st jump the 2nd tap has a clean window >= 450 ms (stars 0 and 5)', () => {
    for (const stars of [0, 5]) {
      const seed = findSeed((r) => r.obstacles.some((o) => o.kind === 'double'), stars);
      const off1 = lateClean(stars, seed);
      let n = 0;
      for (let t = 100; t <= 2500; t += 10) if (!tapTap(stars, seed, off1, t).h2) n++;
      expect(n * 10).toBeGreaterThanOrEqual(450);
    }
  });

  it('spam tap on a single log/ditch: a stray 2nd tap 300 ms after the take-off does not re-jump on landing', () => {
    for (const stars of [0, 5]) {
      for (const kind of ['log', 'ditch'] as const) {
        const seed = findSeed((r) => r.bars.some((b, i) => i > 0 && i < r.bars.length - 1 && b.kind === kind), stars);
        const run = make(stars, seed);
        const bi = run.bars.findIndex((b, i) => i > 0 && i < run.bars.length - 1 && b.kind === kind);
        const airMs = jumpParams(stars).airMs;
        let next = 0, t1 = -1, stray = false, groundAfter = false;
        while (!run.finished) {
          let press = false;
          if (next < run.bars.length && run.x >= idealCrossTakeoffX(run, next)) { press = true; if (next === bi) t1 = run.timeMs; next++; }
          else if (t1 >= 0 && !stray && run.timeMs >= t1 + 300) { press = true; stray = true; }
          stepCross(run, 1, press);
          if (t1 >= 0 && run.timeMs >= t1 + airMs + 50 && run.timeMs < t1 + airMs + 60 && run.onGround) groundAfter = true;
        }
        expect(stray).toBe(true);
        expect(groundAfter).toBe(true); // landed and stayed down
        expect(run.clean).toBe(run.max); // the next obstacles are still cleared by the ideal bot
      }
    }
  });

  it('gaps are fair: after a landing there is at least the reaction time before the next take-off (except inside a double)', () => {
    for (let seed = 0; seed < 200; seed++) {
      for (const stars of [0, 5]) {
        const run = make(stars, seed);
        const airPx = run.speed * jumpParams(stars).airMs / 1000;
        for (let i = 1; i < run.bars.length; i++) {
          if (run.bars[i].obstacle === run.bars[i - 1].obstacle) continue;
          const landed = idealCrossTakeoffX(run, i - 1) + airPx;
          expect(idealCrossTakeoffX(run, i) - landed).toBeGreaterThanOrEqual(run.speed * JUMP.reactionS);
        }
      }
    }
  });

  it('hills: no bar on a hill, the horse slows uphill and speeds up downhill, terrain rises', () => {
    const run = make(0, findSeed((r) => r.obstacles.some((o) => o.kind === 'hill')));
    const h = run.obstacles.find((o) => o.kind === 'hill')!;
    for (const b of run.bars) expect(b.x + b.r < h.x || b.x + b.l > h.x2).toBe(true);
    const mid = (h.x + h.x2) / 2;
    expect(terrainAt(run, h.x - 1)).toBe(0);
    expect(terrainAt(run, mid)).toBeCloseTo(CROSS.hill.h, 5);
    const speeds: number[] = [];
    while (run.x < h.x2 + 5) {
      stepCross(run, DT, false);
      if (run.x > h.x + 2 && run.x < mid - 2) speeds.push(run.vx);
      if (run.x > mid + 2 && run.x < h.x2 - 2) speeds.push(-run.vx);
    }
    expect(speeds.some((v) => v > 0 && v < run.speed)).toBe(true);
    expect(speeds.some((v) => v < 0 && -v > run.speed)).toBe(true);
  });

  it('is deterministic per seed; a huge dt never tunnels', () => {
    const lay = (seed: number) => make(1, seed).bars.map((b) => `${b.x}:${b.kind}`).join();
    expect(lay(5)).toBe(lay(5));
    expect(lay(5)).not.toBe(lay(6));
    const big = make(0, 3);
    for (let i = 0; i < 200 && !big.finished; i++) stepCross(big, 1000, false);
    expect(big.finished).toBe(true);
    expect(big.bars.every((b) => b.hit)).toBe(true);
  });

  it('lasts roughly 25-50 s at 0 stars', () => {
    for (const seed of [1, 2, 3]) {
      const t = play(make(0, seed), () => false).timeMs / 1000;
      expect(t).toBeGreaterThan(25);
      expect(t).toBeLessThan(50);
    }
  });
});

function findSeed(ok: (r: Cross) => boolean, stars = 0): number {
  for (let seed = 1; seed < 500; seed++) if (ok(make(stars, seed))) return seed;
  throw new Error('no seed');
}
