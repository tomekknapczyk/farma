import { describe, expect, it } from 'vitest';
import { buildBuilding } from '../../src/core/animals';
import { SEASON_MS, TRANSITION_MS, TRAINING, COMPETITION } from '../../src/core/config';
import { canTrain, currentCompetition, finishCompetition, finishTraining, startCompetition, starsOf } from '../../src/core/arena';
import { brushHorse, heartsOf } from '../../src/core/horsecare';
import { tick } from '../../src/core/tick';
import { newHorseFields } from '../../src/core/state';
import { ctx, expectUnchanged, newTestState } from '../../src/core/testutil';
import type { Animal, GameState } from '../../src/core/types';

const PHASE = SEASON_MS + TRANSITION_MS;
const YEAR = 4 * PHASE;

function farm(arena = true): GameState {
  const s = newTestState({ level: 7, coins: 5000, parcels: new Array(16).fill(true) });
  s.buildings.push({ id: 'b1', kind: 'stable', x: 0, y: 0, upgraded: false, trough: 0 });
  if (arena) s.buildings.push({ id: 'b2', kind: 'arena', x: 4, y: 4, upgraded: false, trough: 0 });
  return s;
}
function addHorse(s: GameState, patch: Partial<Animal> = {}): Animal {
  const a: Animal = {
    id: 'h1', species: 'horse', breed: 'pony', buildingId: 'b1', youngMsLeft: 0, sick: false, cycleMs: -1,
    productReady: false, treat: false, bornOnFarm: false, ...newHorseFields('h1', 1, 'Iskra'), ...patch,
  };
  s.animals.push(a);
  return a;
}

describe('building the arena', () => {
  it('is locked at level 4, costs 600 at level 5', () => {
    const s = newTestState({ level: 4, coins: 5000, parcels: new Array(16).fill(true) });
    expectUnchanged(s, () => buildBuilding(s, ctx(), 'arena', 0, 0), 'locked');
    s.level = 5;
    expect(buildBuilding(s, ctx(), 'arena', 0, 0)).toEqual({ ok: true });
    expect(s.coins).toBe(4400);
  });
  it('a second arena is invalid', () => {
    const s = farm();
    expectUnchanged(s, () => buildBuilding(s, ctx(), 'arena', 8, 8), 'invalid');
  });
});

describe('training', () => {
  it('needs an arena, an adult, healthy horse', () => {
    const s = farm(false);
    addHorse(s);
    expect(canTrain(s, 'h1')).toEqual({ ok: false, reason: 'invalid' });
    const s2 = farm();
    addHorse(s2, { youngMsLeft: 1000 });
    expect(canTrain(s2, 'h1')).toEqual({ ok: false, reason: 'young' });
    const s3 = farm();
    addHorse(s3, { sick: true });
    expect(canTrain(s3, 'h1')).toEqual({ ok: false, reason: 'sick' });
    expect(canTrain(s3, 'nope')).toEqual({ ok: false, reason: 'invalid' });
  });
  it('finishTraining adds points as skill and xp, costs half a heart and starts a 15 min rest', () => {
    const s = farm();
    s.timeMs = 1000;
    const a = addHorse(s);
    const xp = s.xp;
    expect(canTrain(s, 'h1')).toEqual({ ok: true });
    expect(finishTraining(s, ctx(), 'h1', 8, 8)).toEqual({ ok: true });
    expect(a.skill).toBe(8);
    expect(s.xp - xp).toBe(TRAINING.xpBase + 8);
    expect(heartsOf(a)).toBe(0.5);
    expect(TRAINING.restMs).toBe(15 * 60_000);
    expect(a.trainAtMs).toBe(1000 + TRAINING.restMs);
    expect(canTrain(s, 'h1')).toEqual({ ok: false, reason: 'not-ready' });
    s.timeMs = 1000 + TRAINING.restMs;
    expect(canTrain(s, 'h1')).toEqual({ ok: true });
  });
  it('points = round(8 x score / max), score clamped to 0..max; max <= 0 gives 0', () => {
    const cases: [number, number, number][] = [
      [8, 8, 8], [5, 10, 4], [13, 13, 8], [99, 8, 8], [3, 0, 0], [3, -2, 0], [-3, 8, 0], [7, 13, 4], [NaN, 8, 0], [1, 16, 1],
    ];
    for (const [score, max, points] of cases) {
      const s = farm();
      const a = addHorse(s);
      const xp = s.xp;
      expect(finishTraining(s, ctx(), 'h1', score, max)).toEqual({ ok: true });
      expect(a.skill).toBe(points);
      expect(s.xp - xp).toBe(TRAINING.xpBase + points);
    }
  });
  it('clamps happiness to 0', () => {
    const s = farm();
    const a = addHorse(s, { happiness: 0.25 });
    finishTraining(s, ctx(), 'h1', 99, 8);
    expect(a.skill).toBe(8);
    expect(a.happiness).toBe(0);
  });
  it('rejects finishTraining when not allowed, state unchanged', () => {
    const s = farm();
    addHorse(s, { sick: true });
    expectUnchanged(s, () => finishTraining(s, ctx(), 'h1', 5, 8), 'sick');
  });
  it('starsOf follows SKILL_STARS', () => {
    const at = (skill: number) => starsOf({ skill } as Animal);
    expect([0, 10, 24, 25, 100].map(at)).toEqual([0, 1, 1, 2, 5]);
    expect(starsOf({} as Animal)).toBe(0);
  });
});

describe('competitions', () => {
  it('unavailable without an arena', () => {
    const s = farm(false);
    addHorse(s);
    expect(currentCompetition(s).available).toBe(false);
    expectUnchanged(s, () => startCompetition(s, ctx(), 'h1'), 'invalid');
  });
  it('year and season come from time; start occupies the pair', () => {
    const s = farm();
    s.timeMs = YEAR * 2 + PHASE * 2 + 5;
    addHorse(s);
    expect(currentCompetition(s)).toEqual({ year: 2, season: 'autumn', available: true });
    expect(startCompetition(s, ctx(), 'h1')).toEqual({ ok: true });
    expect(s.competition).toEqual({ year: 2, season: 'autumn', done: false });
    expect(currentCompetition(s).available).toBe(false);
    expectUnchanged(s, () => startCompetition(s, ctx(), 'h1'), 'not-ready');
  });
  it('start rejects young and sick horses', () => {
    const s = farm();
    addHorse(s, { sick: true });
    expectUnchanged(s, () => startCompetition(s, ctx(), 'h1'), 'sick');
  });
  it('training rest does not block a competition', () => {
    const s = farm();
    addHorse(s, { trainAtMs: 999999 });
    expect(startCompetition(s, ctx(), 'h1')).toEqual({ ok: true });
  });
  it('perfect run with 5 stars wins gold: rosette, coins, xp, trophy', () => {
    const s = farm();
    addHorse(s, { skill: 100, happiness: 3 });
    const coins = s.coins, xp = s.xp;
    const c = ctx([0.0]);
    startCompetition(s, c, 'h1');
    expect(finishCompetition(s, c, 'h1', 12)).toEqual({ ok: true, n: 1 });
    expect(s.rosettes.gold).toBe(1);
    expect(s.coins - coins).toBe(300);
    expect(s.xp - xp).toBeGreaterThanOrEqual(COMPETITION.prizes[0].xp);
    expect(s.trophies).toEqual([{ id: 't' + (s.nextId - 1), year: 0, season: 'spring', place: 1, horseName: 'Iskra' }]);
    expect(s.competition?.done).toBe(true);
    expect(c.events.some((e) => e.type === 'gain' && e.animalId === 'h1' && e.coins === 300)).toBe(true);
  });
  it('second finish is invalid and unchanged', () => {
    const s = farm();
    addHorse(s, { skill: 100 });
    startCompetition(s, ctx(), 'h1');
    finishCompetition(s, ctx(), 'h1', 12);
    expectUnchanged(s, () => finishCompetition(s, ctx(), 'h1', 12), 'invalid');
  });
  it('finish without start is invalid', () => {
    const s = farm();
    addHorse(s);
    expectUnchanged(s, () => finishCompetition(s, ctx(), 'h1', 12), 'invalid');
  });
  it('rivals get stronger with trophies; ties favour the player; rest prize for 4th+', () => {
    const s = farm();
    addHorse(s, { skill: 0, happiness: 0 });
    for (let i = 0; i < 3; i++) s.trophies.push({ id: 'x' + i, year: 0, season: 'spring', place: 1, horseName: 'A' });
    // held 3 -> rivals in [9, 12]; all rng 0.99 -> ~12; player 0 -> last place (5)
    const c = ctx([0.99]);
    startCompetition(s, c, 'h1');
    const coins = s.coins;
    expect(finishCompetition(s, c, 'h1', 0)).toEqual({ ok: true, n: 5 });
    expect(s.coins - coins).toBe(25);
    expect(s.rosettes).toEqual({ gold: 0, silver: 0, bronze: 0 });
    expect(s.trophies[3].place).toBe(5);
  });
  it('tie goes to the player', () => {
    const s = farm();
    addHorse(s, { skill: 0, happiness: 0 });
    // held 0 -> rivals in [6,9]; rng 0 -> 6 each; player 6 clean -> tie -> 1st
    const c = ctx([0]);
    startCompetition(s, c, 'h1');
    expect(finishCompetition(s, c, 'h1', 6)).toEqual({ ok: true, n: 1 });
  });
  it('reports the player score and the rival scores through `out` (place = 1 + rivals above)', () => {
    const s = farm();
    addHorse(s, { skill: 25, happiness: 3 }); // 2 stars -> +1, full hearts -> +0.5
    // held 0 -> rivals in [6, 9]: 0 -> 6, 0.5 -> 7.5, 1/3 -> 7, 0.9 -> 8.7
    const c = ctx([0, 0.5, 1 / 3, 0.9]);
    startCompetition(s, c, 'h1');
    const out = { score: 0, rivals: [] as number[] };
    const r = finishCompetition(s, c, 'h1', 6, out);
    expect(out.score).toBe(7.5);
    expect(out.rivals.map((v) => Math.round(v * 10) / 10)).toEqual([6, 7.5, 7, 8.7]);
    expect(r).toEqual({ ok: true, n: 1 + out.rivals.filter((v) => v > out.score).length });
    expect(r).toEqual({ ok: true, n: 2 });
  });
  it('full-hearts bonus is reachable: brush to 3 hearts, a minute-long run, finish', () => {
    const s = farm();
    const a = addHorse(s, { skill: 0, happiness: 2 });
    brushHorse(s, ctx(), 'h1');
    // rivals in [6, 9]: rng 0 -> 6 each; 5 clean + 0 stars + 0.5 full hearts = 5.5 < 6 -> place 5 without the bonus
    const c = ctx([0]);
    startCompetition(s, c, 'h1');
    tick(s, ctx(), 60_000); // the run takes real time
    expect(a.happiness!).toBeLessThan(3);
    expect(heartsOf(a)).toBe(3);
    const out = { score: 0, rivals: [] as number[] };
    finishCompetition(s, c, 'h1', 5, out);
    expect(out.score).toBe(5 + COMPETITION.fullHeartsBonus);
  });
  it('no full-hearts bonus below 3 shown hearts', () => {
    const s = farm();
    addHorse(s, { skill: 0, happiness: 2.5 });
    const c = ctx([0]);
    startCompetition(s, c, 'h1');
    const out = { score: 0, rivals: [] as number[] };
    finishCompetition(s, c, 'h1', 5, out);
    expect(out.score).toBe(5);
  });
  it('is deterministic for a given rng sequence', () => {
    const run = () => {
      const s = farm();
      addHorse(s, { skill: 30, happiness: 2 });
      const c = ctx([0.1, 0.5, 0.9, 0.3]);
      startCompetition(s, c, 'h1');
      return finishCompetition(s, c, 'h1', 9);
    };
    expect(run()).toEqual(run());
  });
  it('next season is available again', () => {
    const s = farm();
    addHorse(s);
    startCompetition(s, ctx(), 'h1');
    finishCompetition(s, ctx(), 'h1', 5);
    expect(currentCompetition(s).available).toBe(false);
    s.timeMs = PHASE;
    expect(currentCompetition(s)).toEqual({ year: 0, season: 'summer', available: true });
  });
  it('same season next year is available again', () => {
    const s = farm();
    addHorse(s);
    startCompetition(s, ctx(), 'h1');
    finishCompetition(s, ctx(), 'h1', 5);
    s.timeMs = YEAR;
    expect(currentCompetition(s)).toEqual({ year: 1, season: 'spring', available: true });
  });
  it('started in the last second of spring, finished in summer: spring trophy, summer still open', () => {
    const s = farm();
    addHorse(s);
    s.timeMs = PHASE - 1000;
    startCompetition(s, ctx(), 'h1');
    s.timeMs = PHASE + 5;
    expect(finishCompetition(s, ctx(), 'h1', 12).ok).toBe(true);
    expect(s.trophies[0].season).toBe('spring');
    expect(s.trophies[0].year).toBe(0);
    expect(currentCompetition(s)).toEqual({ year: 0, season: 'summer', available: true });
    expect(startCompetition(s, ctx(), 'h1')).toEqual({ ok: true });
  });
  it('an abandoned competition in a past season does not block a new one', () => {
    const s = farm();
    addHorse(s);
    startCompetition(s, ctx(), 'h1');
    s.timeMs = PHASE;
    expect(currentCompetition(s).available).toBe(true);
    expect(startCompetition(s, ctx(), 'h1')).toEqual({ ok: true });
    expect(s.competition).toEqual({ year: 0, season: 'summer', done: false });
  });
});
