import { describe, expect, it } from 'vitest';
import { TRAIN } from '../../src/core/config';
import { trainingParams } from '../../src/game/train/progress';
import { createTreats, stepTreats, TREATS, type Treats, type TreatItem } from '../../src/game/train/treats';

const DT = 16;
const W = 320;
const make = (stars: number, seed: number, width = W): Treats => createTreats({ durationMs: TRAIN.treatsMs, stars, seed, width });
function play(g: Treats, target: (g: Treats) => number | null, dt = DT): Treats {
  for (let i = 0; i < 100_000 && !g.finished; i++) stepTreats(g, dt, target(g));
  return g;
}
/** Goes under the next good item still in play (by catch time) and waits there. */
const goodBot = (g: Treats): number | null => {
  let best: TreatItem | null = null;
  for (const it of g.items) if (it.good && !it.caught && !it.missed && (!best || it.catchMs < best.catchMs)) best = it;
  return best ? best.x : null;
};

describe('treats', () => {
  it('a bot that walks under every treat and avoids junk scores the max (seeds 1-20, stars 0-5, two field widths)', () => {
    for (const width of [200, W]) for (let stars = 0; stars <= 5; stars++) {
      for (let seed = 1; seed <= 20; seed++) {
        const g = play(make(stars, seed, width), goodBot);
        expect(g.finished).toBe(true);
        expect(g.max).toBe(trainingParams('treats', stars).count);
        expect(g.score).toBe(g.max);
        expect(g.bad).toBe(0);
        expect(g.items.filter((i) => i.good).every((i) => i.caught)).toBe(true);
      }
    }
  });

  it('stars: more junk, items fall faster', () => {
    const junk = (stars: number) => { let n = 0; for (let s = 1; s <= 20; s++) n += make(stars, s).items.filter((i) => !i.good).length; return n; };
    expect(junk(5)).toBeGreaterThan(junk(0));
    const fall = (stars: number) => make(stars, 1).items[0].vy;
    expect(fall(5)).toBeGreaterThan(fall(0));
  });

  it('items fall faster and faster during the round', () => {
    const g = make(0, 2);
    const vys = [...g.items].sort((a, b) => a.spawnMs - b.spawnMs).map((i) => i.vy);
    expect(vys[vys.length - 1]).toBeGreaterThan(vys[0] * 1.5);
    for (let i = 1; i < vys.length; i++) expect(vys[i]).toBeGreaterThanOrEqual(vys[i - 1] - 1e-9);
  });

  it('catching junk is -1, never below 0; good +1', () => {
    const g = make(0, 3);
    const first = [...g.items].sort((a, b) => a.catchMs - b.catchMs);
    // stand under everything in order: catch all (good and junk)
    play(g, () => {
      const n = first.find((i) => !i.caught && !i.missed);
      return n ? n.x : null;
    });
    expect(g.good + g.bad).toBeGreaterThan(0);
    expect(g.bad).toBeGreaterThan(0);
    // replay the score from the catch order
    let s = 0;
    for (const it of [...g.items].filter((i) => i.caught).sort((a, b) => a.catchMs - b.catchMs)) s = it.good ? s + 1 : Math.max(0, s - 1);
    expect(g.score).toBe(s);
    expect(g.score).toBeGreaterThanOrEqual(0);
  });

  it('junk first on an empty counter stays at 0', () => {
    for (let seed = 1; seed < 300; seed++) {
      const g = make(0, seed);
      const order = [...g.items].sort((a, b) => a.catchMs - b.catchMs);
      if (order[0].good) continue;
      const junk = order[0];
      for (let i = 0; i < 100_000 && !junk.caught && !g.finished; i++) stepTreats(g, DT, junk.x);
      expect(junk.caught).toBe(true);
      expect(g.bad).toBe(1);
      expect(g.good).toBe(0);
      expect(g.score).toBe(0);
      return;
    }
    throw new Error('no seed with junk first');
  });

  it('standing still at the edge catches nothing; everything is missed and the round ends at the duration', () => {
    const g = createTreats({ durationMs: TRAIN.treatsMs, stars: 0, seed: 4, width: W });
    play(g, () => 0); // walks to the left edge
    expect(g.finished).toBe(true);
    expect(g.timeMs).toBe(TRAIN.treatsMs);
    expect(g.horseX).toBe(TREATS.margin);
    const caught = g.items.filter((i) => i.caught);
    for (const it of caught) expect(it.x).toBeLessThan(TREATS.margin + TREATS.horseHalfW + TREATS.itemHalf);
    expect(g.items.filter((i) => !i.caught).every((i) => i.missed)).toBe(true);
  });

  it('the horse moves towards the target with a capped speed and faces its way', () => {
    const g = make(0, 5);
    const x0 = g.horseX;
    stepTreats(g, 100, W);
    expect(g.horseX - x0).toBeCloseTo(g.horseSpeed * 0.1, 5);
    expect(g.facing).toBe(1);
    stepTreats(g, 100, 0);
    expect(g.facing).toBe(-1);
    const x1 = g.horseX;
    stepTreats(g, 100, null);
    expect(g.horseX).toBe(x1);
    stepTreats(g, 5000, x1 + 3);
    expect(g.horseX).toBeCloseTo(x1 + 3, 5); // no overshoot
  });

  it('is deterministic per seed; items stay inside the field; all good items land before the end', () => {
    const lay = (seed: number) => make(2, seed).items.map((i) => `${i.x.toFixed(2)}:${i.kind}:${i.spawnMs.toFixed(0)}`).join();
    expect(lay(8)).toBe(lay(8));
    expect(lay(8)).not.toBe(lay(9));
    for (let seed = 1; seed <= 50; seed++) {
      for (const it of make(5, seed).items) {
        expect(it.x).toBeGreaterThanOrEqual(TREATS.margin);
        expect(it.x).toBeLessThanOrEqual(W - TREATS.margin);
        expect(it.spawnMs).toBeGreaterThanOrEqual(0);
        expect(it.catchMs).toBeLessThanOrEqual(TRAIN.treatsMs);
        expect(['carrot', 'apple', 'sugar'].includes(it.kind)).toBe(it.good);
        expect(['stone', 'boot', 'thistle', 'carrot', 'apple', 'sugar']).toContain(it.kind);
      }
    }
  });

  it('a huge dt never lets an item fall through the horse', () => {
    const g = make(0, 6);
    const first = [...g.items].sort((a, b) => a.catchMs - b.catchMs)[0];
    g.horseX = first.x;
    for (let i = 0; i < 100 && !g.finished; i++) stepTreats(g, 1000, first.x);
    expect(first.caught).toBe(true);
  });
  it('a too short round is stretched to TREATS.minDurationMs (catch times stay in order and inside the round)', () => {
    const g = createTreats({ durationMs: 1000, stars: 0, seed: 1, width: W });
    expect(g.durationMs).toBe(TREATS.minDurationMs);
    const c = g.items.map((i) => i.catchMs);
    for (let i = 1; i < c.length; i++) expect(c[i]).toBeGreaterThan(c[i - 1]);
    for (const it of g.items) { expect(it.spawnMs).toBeGreaterThanOrEqual(0); expect(it.catchMs).toBeLessThanOrEqual(g.durationMs); }
  });
});
