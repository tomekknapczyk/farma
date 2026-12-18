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
