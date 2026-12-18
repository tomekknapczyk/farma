import { describe, expect, it } from 'vitest';
import { createRun, idealTakeoffX, JUMP, jumpParams, stepRun, type Run } from '../../src/game/jump/physics';
import { trainingParams } from '../../src/game/train/progress';

const DT = 16;
const train = (stars: number, seed: number, fences = 8) => createRun({ fences, speed: JUMP.speed.training, stars, seed });

/** Runs to the end; `pressAt(run)` says whether to press the jump this step. */
function play(run: Run, pressAt: (r: Run) => boolean, dt = DT): Run {
  for (let i = 0; i < 100_000 && !run.finished; i++) stepRun(run, dt, pressAt(run));
  return run;
}

/** Presses once per fence, on the first step where the horse reaches `target(i)`. */
function pressEach(run: Run, target: (i: number) => number): Run {
  let next = 0;
  return play(run, (r) => {
    if (next < r.fences.length && r.x >= target(next)) { next++; return true; }
    return false;
  });
}

/**
 * Clean-jump window in ms for the last fence of a run (1 fence = a rail; 2 fences with oxerChance 1 =
 * an oxer): sweep the press moment in 2 ms steps around the ideal one.
 */
function windowMs(stars: number, seed: number, kind: 'rail' | 'oxer' = 'rail', speed: number = JUMP.speed.training): number {
  const make = () => kind === 'rail'
    ? createRun({ fences: 1, speed, stars, seed })
    : createRun({ fences: 2, speed, stars, seed, oxerChance: 1 });
  const probe = make();
  const i = probe.fences.length - 1;
  expect(probe.fences[i].kind).toBe(kind);
  const ideal = idealTakeoffX(probe, i);
  const startX = ideal - probe.speed * 1.2; // 1.2 s before the ideal moment ...
  let clean = 0;
  for (let k = 0; k < 1200; k++) { // ... to 1.2 s after it
    const run = make();
    let steps = 0;
    while (run.x < startX) stepRun(run, 2, false);
    while (!run.finished) { stepRun(run, 2, steps === k); steps++; }
    clean += run.fences[i].hit ? 0 : 1;
  }
  return clean * 2;
}

describe('jump physics', () => {
  it('without jumping every fence is knocked down, the horse runs on and the run finishes', () => {
    const run = play(train(0, 1), () => false);
    expect(run.finished).toBe(true);
    expect(run.clean).toBe(0);
    expect(run.fences).toHaveLength(8);
    expect(run.fences.every((f) => f.hit && f.passed)).toBe(true);
    expect(run.horseY).toBe(0);
  });

  it('a huge dt is substepped: no tunnelling through fences', () => {
    const run = train(0, 3);
    for (let i = 0; i < 100 && !run.finished; i++) stepRun(run, 1000, false);
    expect(run.finished).toBe(true);
    expect(run.fences.every((f) => f.hit)).toBe(true);
  });

  it.each([0, 2, 5])('jumping at the ideal moment before each fence clears all 8 (stars %i)', (stars) => {
    for (const seed of [1, 2, 3, 42, 777]) {
      const run = train(stars, seed);
      pressEach(run, (i) => idealTakeoffX(run, i));
      expect(run.clean).toBe(8);
      expect(run.fences.every((f) => f.passed && !f.hit)).toBe(true);
    }
  });

  it('a competition run (12 fences, faster) can also be cleared', () => {
    const run = createRun({ fences: 12, speed: JUMP.speed.competition, stars: 1, seed: 9 });
    pressEach(run, (i) => idealTakeoffX(run, i));
    expect(run.clean).toBe(12);
  });

  it('jumping too early knocks the fence down (the horse lands on it)', () => {
    for (const stars of [0, 5]) {
      const run = train(stars, 5);
      const early = jumpParams(stars).airMs / 1000 * run.speed; // a whole jump too early
      pressEach(run, (i) => idealTakeoffX(run, i) - early);
      expect(run.clean).toBe(0);
      expect(run.fences.every((f) => f.hit)).toBe(true);
      expect(run.finished).toBe(true);
    }
  });

  it('a press in the air never double-jumps in the air', () => {
    const a = train(0, 4);
    const b = train(0, 4);
    stepRun(a, DT, true);
    stepRun(b, DT, true);
    for (let i = 0; i < 10; i++) { stepRun(a, DT, false); stepRun(b, DT, true); }
    expect(b.horseY).toBe(a.horseY);
    expect(b.vy).toBe(a.vy);
  });

  /** Jumps once from the ground, then presses `msBefore` ms before the landing; returns whether it jumped again on landing. */
  function bufferedPress(msBefore: number): { second: boolean; landedAtMs: number } {
    const run = train(0, 4);
    stepRun(run, 2, true); // take-off
    const airMs = jumpParams(0).airMs;
    const pressAt = run.timeMs + airMs - msBefore;
    while (run.timeMs < pressAt) stepRun(run, 2, false);
    stepRun(run, 2, true); // pressed in the air
    let landedAtMs = -1;
    let second = false;
    for (let i = 0; i < 200; i++) {
      const wasUp = !run.onGround;
      stepRun(run, 2, false);
      if (landedAtMs < 0 && run.vy > 0 && run.horseY < 2) { second = true; landedAtMs = run.timeMs; break; }
      if (wasUp && run.onGround) { landedAtMs = run.timeMs; break; }
    }
    return { second, landedAtMs };
  }

  it('a press up to ~120 ms before landing is kept and jumps on landing', () => {
    expect(JUMP.bufferMs).toBe(120);
    expect(bufferedPress(80).second).toBe(true);
    expect(bufferedPress(110).second).toBe(true);
  });

  it('a press 200 ms before landing is ignored (the horse lands and stays down)', () => {
    const r = bufferedPress(200);
    expect(r.second).toBe(false);
    expect(r.landedAtMs).toBeGreaterThan(0);
  });

  it('the buffered jump starts right at landing and is a normal full jump', () => {
    const run = train(0, 4);
    stepRun(run, 2, true);
    const landAt = run.timeMs + jumpParams(0).airMs;
    while (run.timeMs < landAt - 80) stepRun(run, 2, false);
    stepRun(run, 2, true);
    let minY = Infinity;
    let maxVy = -Infinity;
    for (let i = 0; i < 100; i++) { stepRun(run, 2, false); minY = Math.min(minY, run.horseY); maxVy = Math.max(maxVy, run.vy); }
    expect(run.onGround).toBe(false);
    expect(minY).toBeLessThan(1); // came down to the ground ...
    expect(maxVy).toBeGreaterThan(run.v0 * 0.9); // ... and took off again at full speed
  });

  it('5 stars jump higher and longer, with a wider clean window than 0 stars', () => {
    const p0 = jumpParams(0);
    const p5 = jumpParams(5);
    expect(p5.peak).toBeGreaterThan(p0.peak);
    expect(p5.airMs).toBeGreaterThan(p0.airMs);
    for (const kind of ['rail', 'oxer'] as const) {
      const w0 = windowMs(0, 1, kind);
      const w5 = windowMs(5, 1, kind);
      expect(w5).toBeGreaterThan(w0 * 1.5); // noticeably easier
    }
  });

  it('0 stars is playable for a child: rail window >= 450 ms, oxer >= 330 ms (training speed)', () => {
    for (const seed of [1, 2, 3]) {
      expect(windowMs(0, seed, 'rail')).toBeGreaterThanOrEqual(450);
      expect(windowMs(0, seed, 'oxer')).toBeGreaterThanOrEqual(330);
    }
  });

  it('training has fewer oxers than a competition; oxerChance 0 = rails only', () => {
    expect(JUMP.oxerChance.training).toBeLessThan(JUMP.oxerChance.competition);
    const oxers = (chance: number) => {
      let n = 0;
      for (let seed = 0; seed < 300; seed++) n += createRun({ fences: 8, speed: 60, stars: 0, seed, oxerChance: chance }).fences.filter((f) => f.kind === 'oxer').length;
      return n;
    };
    expect(oxers(0)).toBe(0);
    expect(oxers(JUMP.oxerChance.training)).toBeLessThan(oxers(JUMP.oxerChance.competition));
  });

  it('is deterministic per seed; layouts differ between seeds', () => {
    const xs = (seed: number) => train(0, seed).fences.map((f) => `${f.x}:${f.kind}`).join();
    expect(xs(7)).toBe(xs(7));
    expect(xs(7)).not.toBe(xs(8));
    const a = pressEach(train(1, 11), () => 0); // press as soon as possible, every time
    const b = pressEach(train(1, 11), () => 0);
    expect(a).toEqual(b);
  });

  it('fence gaps are always fair: a full jump plus a reaction margin fit between fences', () => {
    for (let seed = 0; seed < 200; seed++) {
      for (const stars of [0, 5]) {
        const run = createRun({ fences: 12, speed: JUMP.speed.competition, stars, seed });
        const air = jumpParams(stars).airMs / 1000;
        for (let i = 1; i < run.fences.length; i++) {
          const gap = run.fences[i].x - run.fences[i - 1].x;
          const need = run.speed * (air + JUMP.reactionS) + JUMP.overlapPx.oxer;
          expect(gap).toBeGreaterThanOrEqual(need);
        }
      }
    }
  });

  it('a training run lasts about 30 s', () => {
    for (const seed of [1, 2, 3]) {
      const run = play(train(0, seed), () => false);
      const t = run.timeMs / 1000;
      expect(t).toBeGreaterThan(25);
      expect(t).toBeLessThan(35);
    }
  });
  it('training progression (stars): faster and more fences, still clearable by the ideal bot (seeds 1-50, stars 0-5)', () => {
    for (let stars = 0; stars <= 5; stars++) {
      const p = trainingParams('jumps', stars);
      for (let seed = 1; seed <= 50; seed++) {
        const run = createRun({ fences: p.count, speed: JUMP.speed.training * p.speedMul, stars, seed, oxerChance: JUMP.oxerChance.training });
        pressEach(run, (i) => idealTakeoffX(run, i));
        expect(run.clean).toBe(8 + stars);
      }
    }
    const p5 = trainingParams('jumps', 5);
    expect(JUMP.speed.training * p5.speedMul).toBeCloseTo(84, 10);
    expect(p5.count).toBe(13);
  });

  it('0 stars is unchanged: a training run is the v3a run (speed 60, 8 fences)', () => {
    const p = trainingParams('jumps', 0);
    const a = createRun({ fences: p.count, speed: JUMP.speed.training * p.speedMul, stars: 0, seed: 5 });
    expect(a).toEqual(train(0, 5));
  });
});
