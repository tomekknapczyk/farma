import { describe, it, expect } from 'vitest';
import { PROCESSORS, SEASON_MS, TRANSITION_MS, WORKERS } from '../../src/core/config';
import { createRng } from '../../src/core/rng';
import { tick } from '../../src/core/tick';
import { assignJob, hireWorker, updateWorkers } from '../../src/core/workers';
import { ctx, expectUnchanged, newTestState } from '../../src/core/testutil';
import type { Animal, Ctx, GameEvent, GameState, Worker, WorkerJob } from '../../src/core/types';

const FAR = 10 ** 12;

/** Barracks at (4,4) -> home (5,6). Weather and safety net frozen so only workers change things. */
function farm(): GameState {
  const s = newTestState({ level: 15, coins: 10_000 });
  s.parcels.fill(true);
  s.weather = { kind: 'sun', untilMs: FAR };
  s.safetyNetAtMs = FAR;
  s.ordersAtMs = FAR;
  s.buildings.push({ id: 'b1', kind: 'barracks', x: 4, y: 4, upgraded: false, trough: 0 });
  return s;
}

function hire(s: GameState, job: WorkerJob | null): Worker {
  const c = ctx();
  expect(hireWorker(s, c, { name: 'Bolek', look: 'cap' })).toEqual({ ok: true });
  const w = s.workers[s.workers.length - 1];
  if (job) expect(assignJob(s, c, w.id, job)).toEqual({ ok: true });
  return w;
}

function chicken(id: string, patch: Partial<Animal> = {}): Animal {
  return {
    id, species: 'chicken', breed: null, buildingId: 'b2', youngMsLeft: 0, sick: false, cycleMs: -1,
    productReady: true, treat: false, bornOnFarm: false, ...patch,
  };
}

function coopFarm(): { s: GameState; w: Worker } {
  const s = farm();
  s.buildings.push({ id: 'b2', kind: 'coop', x: 8, y: 8, upgraded: false, trough: 0 });
  for (let i = 0; i < 4; i++) s.animals.push(chicken(`a${i}`));
  const w = hire(s, { kind: 'animals', species: 'chicken' });
  return { s, w };
}

function run(s: GameState, c: Ctx, ms: number): void {
  for (let t = 0; t < ms; t += 1000) tick(s, c, 1000);
}

/** Ticks (1 s) until pred holds; returns the game time it took. */
function runUntil(s: GameState, c: Ctx, pred: () => boolean, maxMs = 600_000): number {
  const start = s.timeMs;
  while (!pred()) {
    if (s.timeMs - start > maxMs) throw new Error('timeout');
    tick(s, c, 1000);
  }
  return s.timeMs - start;
}

const gains = (c: Ctx) => c.events.filter((e): e is Extract<GameEvent, { type: 'gain' }> => e.type === 'gain');

describe('walking', () => {
  it('walks 3 tiles in 2 s in a straight line and does not overshoot', () => {
    const s = farm();
    const w = hire(s, null);
    w.x = 8; w.y = 6;
    const c = ctx();
    tick(s, c, 1000);
    expect([w.tx, w.ty]).toEqual([5, 6]);
    expect(w.x).toBeCloseTo(6.5);
    expect(w.y).toBe(6);
    tick(s, c, 1000);
    expect([w.x, w.y]).toEqual([5, 6]);
    tick(s, c, 1000);
    expect([w.x, w.y]).toEqual([5, 6]);
    expect(WORKERS.speedTilesPerMs).toBe(0.0015);
  });
  it('a worker without a job goes home with no bubble', () => {
    const s = farm();
    const w = hire(s, null);
    w.x = 9; w.y = 9; w.need = 'feed';
    run(s, ctx(), 5000);
    expect([w.x, w.y, w.need]).toEqual([5, 6, null]);
  });
  it('a worker without a job whose contract ended goes home with the "?" bubble', () => {
    const s = farm();
    const w = hire(s, null);
    w.x = 9; w.y = 9;
    w.contractUntilMs = s.timeMs;
    run(s, ctx(), 5000);
    expect([w.x, w.y, w.need]).toEqual([5, 6, 'contract']);
  });
});

describe('animal keeper', () => {
  it('collects all eggs after walking there, no XP, gain events without xp', () => {
    const { s, w } = coopFarm();
    const xp = s.xp;
    const c = ctx();
    tick(s, c, 1000);
    expect(s.storage.egg).toBe(0); // still walking
    runUntil(s, c, () => s.storage.egg > 0);
    expect(s.storage.egg).toBe(4);
    expect([w.x, w.y]).toEqual([w.tx, w.ty]);
    expect(Math.abs(w.x - 9)).toBeLessThanOrEqual(1);
    expect(w.y).toBe(10);
    expect(w.working).toBe(true);
    expect(s.xp).toBe(xp);
    const g = gains(c);
    expect(g).toHaveLength(4);
    for (const e of g) {
      expect(e).not.toHaveProperty('xp');
      expect(e.item).toBe('egg');
      expect(e.animalId).toMatch(/^a\d$/);
    }
    expect(s.animals.every((a) => !a.productReady)).toBe(true);
    expect(c.events.every((e) => e.type === 'gain')).toBe(true);
    run(s, c, WORKERS.workMs + 1000);
    expect(w.working).toBe(false);
  });
  it('next round only after 45 s', () => {
    const { s } = coopFarm();
    const c = ctx();
    runUntil(s, c, () => s.storage.egg > 0);
    const t0 = s.timeMs;
    s.animals[0].productReady = true;
    s.animals[0].cycleMs = -1;
    s.buildings[1].trough = 0; // nothing for the hens to start eating
    while (s.timeMs < t0 + WORKERS.animalsRoundMs - 1000) tick(s, c, 1000);
    expect(s.storage.egg).toBe(4);
    run(s, c, 2000);
    expect(s.storage.egg).toBe(5);
    expect(WORKERS.animalsRoundMs).toBe(45_000);
  });
  it('trough 2/10 with 10 wheat -> full, 8 wheat used (fillTrough rules), no XP', () => {
    const { s, w } = coopFarm();
    s.buildings[1].trough = 2;
    s.storage.wheat = 10;
    const xp = s.xp;
    const c = ctx();
    runUntil(s, c, () => s.storage.egg > 0);
    expect(s.buildings[1].trough).toBe(10);
    expect(s.storage.wheat).toBe(2);
    expect(s.xp).toBe(xp);
    expect(w.need).toBe(null);
  });
  it('trough at half or more is not topped up', () => {
    const { s } = coopFarm();
    s.buildings[1].trough = 5;
    s.storage.wheat = 10;
    runUntil(s, ctx(), () => s.storage.egg > 0);
    expect(s.buildings[1].trough).toBe(5);
    expect(s.storage.wheat).toBe(10);
  });
  it('barn: takes the feed with the larger stock first, then tops up with the other', () => {
    const s = farm();
    s.buildings.push({ id: 'b2', kind: 'barn', x: 8, y: 8, upgraded: false, trough: 1 });
    s.storage.wheat = 3;
    s.storage.corn = 4; // corn feed = 2 points
    const w = hire(s, { kind: 'animals', species: 'cow' });
    runUntil(s, ctx(), () => w.working);
    expect(s.storage.corn).toBe(0); // 4 corn = 8 points -> 9
    expect(s.storage.wheat).toBe(2); // 1 wheat -> 10
    expect(s.buildings[1].trough).toBe(10);
  });
  it('no feed for a low trough -> need feed', () => {
    const { s, w } = coopFarm();
    s.buildings[1].trough = 1;
    runUntil(s, ctx(), () => s.storage.egg > 0);
    expect(w.need).toBe('feed');
  });
  it('a sick hen and no coins for the vet -> need sick (before feed), coins untouched', () => {
    const { s, w } = coopFarm();
    s.animals[2].sick = true;
    s.buildings[1].trough = 1;
    s.coins = 10;
    runUntil(s, ctx(), () => s.storage.egg > 0);
    run(s, ctx(), 2 * WORKERS.animalsRoundMs);
    expect(w.need).toBe('sick');
    expect(s.coins).toBe(10);
    expect(s.animals[2].sick).toBe(true);
  });
});

describe('keeper of all buildings of a species (v3c)', () => {
  function twoCoops() {
    const s = farm();
    s.buildings.push({ id: 'b2', kind: 'coop', x: 8, y: 8, upgraded: false, trough: 2 },
      { id: 'b3', kind: 'coop', x: 12, y: 2, upgraded: false, trough: 1 },
      { id: 'b4', kind: 'stable', x: 0, y: 10, upgraded: false, trough: 0 });
    // hens kept young so they never eat or lay again: only the keeper changes eggs and troughs
    for (let i = 0; i < 3; i++) s.animals.push(chicken(`a${i}`, { youngMsLeft: FAR }), chicken(`c${i}`, { buildingId: 'b3', youngMsLeft: FAR }));
    s.storage.wheat = 50;
    const w = hire(s, { kind: 'animals', species: 'chicken' });
    return { s, w };
  }
  it('collects eggs in both coops and tops up both troughs, no XP', () => {
    const { s, w } = twoCoops();
    const xp = s.xp;
    const c = ctx();
    runUntil(s, c, () => s.storage.egg === 6 && s.buildings[1].trough === 10 && s.buildings[2].trough === 10, 300_000);
    expect(s.xp).toBe(xp);
    for (const e of gains(c)) expect(e).not.toHaveProperty('xp');
    expect(w.need).toBe(null);
  });
  it('goes to the next building with work in s.buildings order and works only after arriving', () => {
    const { s, w } = twoCoops();
    const c = ctx();
    runUntil(s, c, () => s.storage.egg === 3);
    expect([w.x, w.y]).toEqual([9, 10]); // in front of b2
    expect(s.animals.filter((a) => a.buildingId === 'b3').every((a) => a.productReady)).toBe(true);
    runUntil(s, c, () => s.storage.egg === 6, 120_000);
    expect(w.y).toBe(4); // in front of b3
    expect(Math.abs(w.x - 13)).toBeLessThanOrEqual(0.5);
  });
  it('nothing to do: stays by the last building with a little stroll', () => {
    const { s, w } = twoCoops();
    const c = ctx();
    runUntil(s, c, () => s.storage.egg === 6, 300_000);
    for (const a of s.animals) a.productReady = false;
    s.storage.wheat = 0;
    for (const b of s.buildings) b.trough = 10;
    const xs = new Set<number>();
    for (let i = 0; i < 6; i++) { run(s, c, WORKERS.animalsRoundMs); xs.add(w.x); expect(w.y).toBe(4); }
    expect(xs.size).toBeGreaterThan(1);
    for (const x of xs) expect(Math.abs(x - 13)).toBeLessThanOrEqual(0.5);
  });
  it('a coop built later is looked after too', () => {
    const { s } = twoCoops();
    const c = ctx();
    runUntil(s, c, () => s.storage.egg === 6, 300_000);
    s.buildings.push({ id: 'b9', kind: 'coop', x: 2, y: 2, upgraded: false, trough: 0 });
    s.animals.push(chicken('n1', { buildingId: 'b9', youngMsLeft: FAR }));
    runUntil(s, c, () => s.storage.egg === 7 && s.buildings.at(-1)!.trough === 10, 300_000);
  });
  it('sick hen with coins >= 15: the vet heals it for 15 coins, no XP', () => {
    const { s, w } = twoCoops();
    s.animals[3].sick = true; // in b3
    s.coins = 100;
    const xp = s.xp;
    runUntil(s, ctx(), () => !s.animals[3].sick, 300_000);
    expect(s.coins).toBe(85);
    expect(s.xp).toBe(xp);
    expect(w.need).not.toBe('sick');
  });
  it('sick hen with only 10 coins: need sick, coins stay 10', () => {
    const { s, w } = twoCoops();
    s.animals[3].sick = true;
    s.coins = 10;
    run(s, ctx(), 200_000);
    expect(s.animals[3].sick).toBe(true);
    expect(s.coins).toBe(10);
    expect(w.need).toBe('sick');
  });
  it('a sick horse in the stable is left alone', () => {
    const { s } = twoCoops();
    s.animals.push({ id: 'h1', species: 'horse', breed: 'pony', buildingId: 'b4', youngMsLeft: 0, sick: true, cycleMs: -1,
      productReady: false, treat: false, bornOnFarm: false, name: 'Iskra', happiness: 2, skill: 0,
      careAtMs: { brush: 0, hooves: 0 }, trainAtMs: 0, outfit: { blanket: null, saddle: null, ribbon: null, halter: null } });
    s.coins = 1000;
    run(s, ctx(), 300_000);
    expect(s.animals.find((a) => a.id === 'h1')!.sick).toBe(true);
    expect(s.coins).toBe(1000);
  });
  it('the miller looks after the mill and the dairy', () => {
    const s = farm();
    s.buildings.push(
      { id: 'b2', kind: 'mill', x: 8, y: 8, upgraded: false, trough: 0, proc: { queued: 0, progressMs: 0, ready: 2 } },
      { id: 'b3', kind: 'dairy', x: 12, y: 2, upgraded: false, trough: 0, proc: { queued: 0, progressMs: 0, ready: 1 } },
    );
    s.storage.wheat = 6;
    s.storage.milk = 4;
    hire(s, { kind: 'miller' });
    const xp = s.xp;
    runUntil(s, ctx(), () => s.storage.flour === 2 && s.storage.cheese === 1 && s.storage.milk === 0, 300_000);
    expect(s.buildings[1].proc!.queued + s.buildings[1].proc!.ready).toBeGreaterThan(0);
    expect(s.storage.wheat).toBe(0);
    expect(s.xp).toBe(xp);
  });
});

describe('miller', () => {
  function millFarm(wheat: number) {
    const s = farm();
    s.buildings.push({ id: 'b2', kind: 'mill', x: 8, y: 8, upgraded: false, trough: 0, proc: { queued: 0, progressMs: 0, ready: 0 } });
    s.storage.wheat = wheat;
    const w = hire(s, { kind: 'miller' });
    return { s, w, proc: s.buildings[1].proc! };
  }
  it('9 wheat -> 3 portions queued; finished flour collected without XP', () => {
    const { s, w, proc } = millFarm(9);
    const xp = s.xp;
    const c = ctx();
    runUntil(s, c, () => proc.queued > 0);
    expect(proc.queued).toBe(3);
    expect(s.storage.wheat).toBe(0);
    expect(w.need).toBe(null);
    runUntil(s, c, () => s.storage.flour >= 3, 4 * PROCESSORS.mill.ms + 2 * WORKERS.millerRoundMs);
    expect(s.storage.flour).toBe(3);
    expect(proc.ready).toBe(0);
    expect(s.xp).toBe(xp);
    for (const e of gains(c)) expect(e).not.toHaveProperty('xp');
    expect(w.need).toBe('input');
  });
  it('no input and an empty queue -> need input', () => {
    const { s, w } = millFarm(2);
    run(s, ctx(), 2 * WORKERS.millerRoundMs);
    expect(w.working).toBe(false); // nothing to do there
    expect(w.need).toBe('input');
    expect(s.storage.wheat).toBe(2);
  });
});

describe('farmer', () => {
  function fieldFarm(coins: number) {
    const s = farm();
    const ids = s.fields.slice(0, 2).map((f) => f.id);
    const w = hire(s, { kind: 'farmer', crop: 'wheat', fieldIds: ids });
    s.coins = coins;
    return { s, w, f: s.fields.slice(0, 2) };
  }
  it('spring: sows both (-2x5 coins), waters, harvests 12 wheat; no XP; free seeds untouched', () => {
    const { s, w, f } = fieldFarm(100);
    s.freeSeeds.wheat = 3;
    const xp = s.xp;
    const c = ctx();
    runUntil(s, c, () => f.every((v) => v.crop === 'wheat'));
    expect(s.coins).toBe(90);
    expect(s.freeSeeds.wheat).toBe(3);
    runUntil(s, c, () => f.every((v) => v.watered));
    runUntil(s, c, () => s.storage.wheat >= 12);
    expect(s.storage.wheat).toBe(12);
    expect(s.xp).toBe(xp);
    expect(c.events.filter((e) => e.type === 'levelUp')).toEqual([]);
    for (const e of gains(c)) expect(e).not.toHaveProperty('xp');
    expect(w.need).toBe(null);
  });
  it('does one thing per step (8 s) and works only after arriving', () => {
    const { s, w, f } = fieldFarm(100);
    const c = ctx();
    const t = runUntil(s, c, () => f[0].crop !== null);
    expect([w.x, w.y]).toEqual([f[0].x, f[0].y]);
    expect(f[1].crop).toBe(null);
    run(s, c, WORKERS.farmerStepMs - 2000);
    expect(f[1].crop).toBe(null);
    runUntil(s, c, () => f[1].crop !== null, 5000);
    expect([w.x, w.y]).toEqual([f[1].x, f[1].y]);
    expect(t).toBeGreaterThan(0);
  });
  it('waters and harvests a field the player sowed with another crop, but does not sow it', () => {
    const { s, f } = fieldFarm(100);
    f[0].crop = 'carrot'; f[0].growthMs = 0; f[0].watered = false;
    const c = ctx();
    runUntil(s, c, () => f[0].watered && f[1].crop === 'wheat');
    runUntil(s, c, () => s.storage.carrot > 0);
    expect(s.storage.carrot).toBe(6);
  });
  it('winter: goes back to the barracks, need sleep', () => {
    const { s, w } = fieldFarm(100);
    s.timeMs = 3 * (SEASON_MS + TRANSITION_MS) + 1000;
    s.lastSeason = 'winter';
    run(s, ctx(), 20_000);
    expect([w.x, w.y]).toEqual([5, 6]);
    expect(w.need).toBe('sleep');
    expect(s.fields.every((v) => v.crop === null)).toBe(true);
    expect(s.coins).toBe(100);
  });
  it('winter with a ready field still harvests it first', () => {
    const { s, f } = fieldFarm(100);
    s.timeMs = 3 * (SEASON_MS + TRANSITION_MS) + 1000;
    s.lastSeason = 'winter';
    f[1].crop = 'wheat'; f[1].growthMs = 60_000; f[1].watered = true;
    run(s, ctx(), 20_000);
    expect(s.storage.wheat).toBe(6);
  });
  it('0 coins -> need coins, coins stay at 0', () => {
    const { s, w } = fieldFarm(0);
    run(s, ctx(), 30_000);
    expect(w.need).toBe('coins');
    expect(s.coins).toBe(0);
    expect(s.fields.every((v) => v.crop === null)).toBe(true);
  });
});

describe('contract and broken jobs', () => {
  it('contract over: keeps the job, goes home, need contract, does nothing', () => {
    const { s, w } = coopFarm();
    w.contractUntilMs = s.timeMs;
    run(s, ctx(), 30_000);
    expect(w.job).toEqual({ kind: 'animals', species: 'chicken' });
    expect([w.x, w.y]).toEqual([5, 6]);
    expect(w.need).toBe('contract');
    expect(w.working).toBe(false);
    expect(s.storage.egg).toBe(0);
  });
  it('a removed field clears the job', () => {
    const s = farm();
    const w = hire(s, { kind: 'farmer', crop: 'wheat', fieldIds: [s.fields[0].id, s.fields[1].id] });
    s.fields.splice(1, 1);
    tick(s, ctx(), 1000);
    expect(w.job).toBe(null);
  });
  it('no building of the species left: keeps the job, rests at the barracks', () => {
    const { s, w } = coopFarm();
    s.buildings.splice(1, 1);
    s.animals = [];
    run(s, ctx(), 20_000);
    expect(w.job).toEqual({ kind: 'animals', species: 'chicken' });
    expect([w.x, w.y, w.need]).toEqual([5, 6, null]);
  });
  it('a keeper job for horses (corrupt) is cleared', () => {
    const { s, w } = coopFarm();
    w.job = { kind: 'animals', species: 'horse' } as never;
    tick(s, ctx(), 1000);
    expect(w.job).toBe(null);
  });
  it('two keepers of the same species (corrupt save) both just work', () => {
    const { s } = coopFarm();
    const w2 = hire(s, null);
    w2.job = { kind: 'animals', species: 'chicken' };
    expect(() => runUntil(s, ctx(), () => s.storage.egg > 0)).not.toThrow();
    run(s, ctx(), 10_000);
    expect(s.storage.egg).toBe(4);
  });
  it('updateWorkers with no workers is a no-op', () => {
    const s = farm();
    const before = JSON.stringify(s);
    updateWorkers(s, ctx(), 1000);
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('assignJob hardening', () => {
  it('rejects prototype keys as crops and unknown job kinds', () => {
    const s = farm();
    const w = hire(s, null);
    const id = s.fields[0].id;
    expectUnchanged(s, () => assignJob(s, ctx(), w.id, { kind: 'farmer', crop: 'constructor', fieldIds: [id] } as unknown as WorkerJob), 'invalid');
    expectUnchanged(s, () => assignJob(s, ctx(), w.id, { kind: 'boss', buildingId: 'b1' } as unknown as WorkerJob), 'invalid');
    expectUnchanged(s, () => assignJob(s, ctx(), w.id, { kind: 'animals', species: 'toString' } as unknown as WorkerJob), 'invalid');
  });
});

describe('determinism', () => {
  function bigFarm(): GameState {
    const s = newTestState({ level: 15, coins: 5000 });
    s.parcels.fill(true);
    s.buildings.push(
      { id: 'b1', kind: 'barracks', x: 4, y: 4, upgraded: false, trough: 0 },
      { id: 'b2', kind: 'coop', x: 8, y: 8, upgraded: false, trough: 0 },
      { id: 'b3', kind: 'mill', x: 12, y: 8, upgraded: false, trough: 0, proc: { queued: 0, progressMs: 0, ready: 0 } },
    );
    for (let i = 0; i < 4; i++) s.animals.push(chicken(`a${i}`, { productReady: false }));
    s.storage.wheat = 30;
    for (const job of [
      { kind: 'animals', species: 'chicken' },
      { kind: 'miller' },
      { kind: 'farmer', crop: 'wheat', fieldIds: s.fields.map((f) => f.id) },
    ] as WorkerJob[]) hire(s, job);
    return s;
  }
  it('two 30-minute runs with the same seed end in the same state', () => {
    const out = [1, 2].map(() => {
      const s = bigFarm();
      const c: Ctx = { rng: createRng(42), events: [] };
      run(s, c, 30 * 60_000);
      return JSON.stringify({ s, e: c.events });
    });
    expect(out[0]).toBe(out[1]);
    const s = JSON.parse(out[0]).s as GameState;
    expect(s.storage.egg + s.storage.flour + s.storage.wheat).toBeGreaterThan(0);
    expect(s.workers.every((w) => w.x >= 0 && w.y >= 0 && w.x < 16 && w.y < 16)).toBe(true);
  });
});
