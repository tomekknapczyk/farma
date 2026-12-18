import { describe, expect, it } from 'vitest';
import { JUMP } from '../../src/game/jump/physics';
import { trainingParams } from '../../src/game/train/progress';
import { createSlalom, SLALOM, stepSlalom, type Lane, type Slalom } from '../../src/game/train/slalom';

const DT = 16;
const make = (stars: number, seed: number): Slalom => {
  const p = trainingParams('slalom', stars);
  return createSlalom({ count: p.count, speed: JUMP.speed.training * p.speedMul, stars, seed });
};
function play(run: Slalom, lane: (r: Slalom) => Lane | null, dt = DT): Slalom {
  for (let i = 0; i < 100_000 && !run.finished; i++) stepSlalom(run, dt, lane(run));
  return run;
}
/** Fair bot: waits the reaction time after passing a flag (or after the start), then asks for the next flag's lane. */
function reactBot(run: Slalom): Slalom {
  return play(run, (r) => {
    const next = r.flags.find((f) => !f.passed);
    if (!next) return null;
    const i = r.flags.indexOf(next);
    const seenAt = i === 0 ? 0 : r.flags[i - 1].x;
    return r.x >= seenAt + r.speed * SLALOM.reactionS ? next.side : null;
  });
}

describe('slalom', () => {
  it('a bot that reacts after each flag passes every flag on the right side (seeds 1-50, stars 0-5)', () => {
    for (let stars = 0; stars <= 5; stars++) {
      for (let seed = 1; seed <= 50; seed++) {
        const run = reactBot(make(stars, seed));
        expect(run.finished).toBe(true);
        expect(run.flags).toHaveLength(10 + stars);
        expect(run.ok).toBe(10 + stars);
        expect(run.flags.every((f) => f.passed && f.ok)).toBe(true);
      }
    }
  });

  it('with no lane changes only the flags on the start (near) side are ok', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const run = play(make(0, seed), () => null);
      expect(run.finished).toBe(true);
      const near = run.flags.filter((f) => f.side === 'near').length;
      expect(run.ok).toBe(near);
      expect(run.flags.every((f) => f.passed && f.ok === (f.side === 'near'))).toBe(true);
    }
  });

  it('flag gaps are fair: gap >= speed x (lane change + reaction), also before the first flag', () => {
    for (let seed = 0; seed < 200; seed++) {
      for (const stars of [0, 5]) {
        const run = make(stars, seed);
        const need = run.speed * (SLALOM.laneMs / 1000 + SLALOM.reactionS);
        expect(run.flags[0].x - run.x).toBeGreaterThanOrEqual(need);
        for (let i = 1; i < run.flags.length; i++) expect(run.flags[i].x - run.flags[i - 1].x).toBeGreaterThanOrEqual(need);
      }
    }
  });

  it('a lane change is smooth: it takes laneMs to go from near to far', () => {
    const run = make(0, 1);
    expect(run.lane).toBe(0);
    stepSlalom(run, SLALOM.laneMs / 2, 'far');
    expect(run.lane).toBeCloseTo(0.5, 5);
    expect(run.target).toBe('far');
    stepSlalom(run, SLALOM.laneMs / 2, null); // keeps going to the far lane without a new tap
    expect(run.lane).toBeCloseTo(1, 5);
    stepSlalom(run, 100, 'near');
    expect(run.lane).toBeCloseTo(1 - 100 / SLALOM.laneMs, 5);
  });

  it('a wrong-side flag is marked passed but not ok, and the run goes on', () => {
    const run = make(0, 7);
    const first = run.flags[0];
    const wrong: Lane = first.side === 'far' ? 'near' : 'far';
    play(run, (r) => (r.flags[0].passed ? null : wrong));
    expect(first.passed).toBe(true);
    expect(first.ok).toBe(false);
    expect(run.finished).toBe(true);
  });

  it('is deterministic per seed, layouts differ, sides mix, huge dt is substepped', () => {
    const lay = (seed: number) => make(0, seed).flags.map((f) => `${f.x}:${f.side}`).join();
    expect(lay(3)).toBe(lay(3));
    expect(lay(3)).not.toBe(lay(4));
    let far = 0, near = 0;
    for (let seed = 0; seed < 50; seed++) for (const f of make(0, seed).flags) { if (f.side === 'far') far++; else near++; }
    expect(far).toBeGreaterThan(150);
    expect(near).toBeGreaterThan(150);
    const big = make(0, 9);
    for (let i = 0; i < 200 && !big.finished; i++) stepSlalom(big, 1000, null);
    expect(big.finished).toBe(true);
    expect(big.flags.every((f) => f.passed)).toBe(true);
  });

  it('lasts roughly 20-40 s at 0 stars', () => {
    for (const seed of [1, 2, 3]) {
      const t = play(make(0, seed), () => null).timeMs / 1000;
      expect(t).toBeGreaterThan(20);
      expect(t).toBeLessThan(40);
    }
  });
});
