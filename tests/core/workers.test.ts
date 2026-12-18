import { describe, it, expect } from 'vitest';
import { BUILDINGS, WORKERS, WORKER_LOOKS, WORKER_NAMES, XP, YEAR_MS } from '../../src/core/config';
import { createRng } from '../../src/core/rng';
import { buildBuilding } from '../../src/core/animals';
import {
  assignJob, barracksOf, contractLeftMs, dismissWorker, hireCandidates, hireWorker, homeSpot, jobBuildings, renewWorker,
  workerAt, workerSlots,
} from '../../src/core/workers';
import { ctx, expectUnchanged, newTestState } from '../../src/core/testutil';
import type { Building, GameState } from '../../src/core/types';

const cand = (name = 'Stasia') => ({ name, look: 'hat' as const });

function farm(level: number): GameState {
  const s = newTestState({ level, coins: 10_000 });
  s.buildings.push({ id: 'b1', kind: 'barracks', x: 4, y: 4, upgraded: false, trough: 0 });
  return s;
}
const coop = (id: string, x: number): Building => ({ id, kind: 'coop', x, y: 8, upgraded: false, trough: 0 });

describe('barracks', () => {
  it('config', () => {
    expect(BUILDINGS.barracks).toEqual({ level: 8, cost: 1000, cap: 0, capUp: 0, feeds: [] });
    expect(YEAR_MS).toBe(4 * (3_600_000 + 300_000));
    expect(WORKER_NAMES.length).toBeGreaterThanOrEqual(16);
  });
  it('locked at level 7, built at level 8 for 1000, second is invalid', () => {
    const s7 = newTestState({ level: 7, coins: 5000 });
    s7.parcels.fill(true);
    expectUnchanged(s7, () => buildBuilding(s7, ctx(), 'barracks', 4, 4), 'locked');
    const s = newTestState({ level: 8, coins: 5000 });
    s.parcels.fill(true);
    expect(buildBuilding(s, ctx(), 'barracks', 8, 8)).toEqual({ ok: true });
    expect(s.coins).toBe(4000);
    expect(s.workers).toEqual([]);
    expectUnchanged(s, () => buildBuilding(s, ctx(), 'barracks', 12, 12), 'invalid');
  });
  it('workerSlots by level', () => {
    expect(workerSlots(newTestState({ level: 14 }))).toBe(0); // no barracks
    expect([8, 10, 11, 13, 14, 15].map((l) => workerSlots(farm(l)))).toEqual([1, 1, 2, 2, 3, 3]);
    expect(workerSlots(farm(7))).toBe(0);
  });
  it('barracksOf and homeSpot (clamped to the map)', () => {
    const s = farm(8);
    expect(barracksOf(s)?.id).toBe('b1');
    expect(homeSpot(s)).toEqual({ x: 5, y: 6 });
    s.buildings[0].x = 14; s.buildings[0].y = 14;
    expect(homeSpot(s)).toEqual({ x: 15, y: 15 });
    expect(barracksOf(newTestState())).toBeUndefined();
  });
});

describe('hiring', () => {
  it('hires: -1000, contract for a year, at home, XP', () => {
    const s = farm(8);
    s.timeMs = 500;
    const c = ctx();
    expect(hireWorker(s, c, cand())).toEqual({ ok: true });
    expect(s.coins).toBe(9000);
    expect(s.xp).toBe(XP.buy);
    const w = s.workers[0];
    expect(w).toMatchObject({ name: 'Stasia', look: 'hat', contractUntilMs: 500 + YEAR_MS, job: null, need: null, working: false });
    expect({ x: w.x, y: w.y }).toEqual(homeSpot(s));
    expect({ x: w.tx, y: w.ty }).toEqual(homeSpot(s));
  });
  it('cleans the name, falling back to a listed name', () => {
    const s = farm(14);
    hireWorker(s, ctx(), cand('  Ala\u200b  '));
    expect(s.workers[0].name).toBe('Ala');
    hireWorker(s, ctx(), cand('   '));
    expect(WORKER_NAMES).toContain(s.workers[1].name);
  });
  it('no barracks -> locked; no slot -> full; bad look -> invalid; no money -> no-money', () => {
    const none = newTestState({ level: 14, coins: 5000 });
    expectUnchanged(none, () => hireWorker(none, ctx(), cand()), 'locked');
    const s = farm(8);
    expectUnchanged(s, () => hireWorker(s, ctx(), { name: 'X', look: 'crown' as never }), 'invalid');
    hireWorker(s, ctx(), cand());
    expectUnchanged(s, () => hireWorker(s, ctx(), cand('Bolek')), 'full');
    const poor = farm(8);
    poor.coins = 999;
    expectUnchanged(poor, () => hireWorker(poor, ctx(), cand()), 'no-money');
  });
  it('hireCandidates: 3 different names, none used by current workers', () => {
    const s = farm(14);
    hireWorker(s, ctx(), cand(WORKER_NAMES[0]));
    for (const seq of [[0], [0.5], [0.99], [0.1, 0.9, 0.4]]) {
      const cs = hireCandidates(s, ctx(seq).rng);
      expect(cs).toHaveLength(WORKERS.candidates);
      expect(new Set(cs.map((c) => c.name)).size).toBe(WORKERS.candidates);
      expect(cs.map((c) => c.name)).not.toContain(WORKER_NAMES[0]);
    }
  });
  it('hireCandidates: looks differ pairwise within one draw (many seeds)', () => {
    const s = farm(14);
    for (let seed = 1; seed <= 500; seed++) {
      const cs = hireCandidates(s, createRng(seed));
      expect(new Set(cs.map((c) => c.look)).size, `seed ${seed}`).toBe(WORKERS.candidates);
      for (const c of cs) expect(WORKER_LOOKS).toContain(c.look);
    }
    for (const seq of [[0], [0.99], [0.5]]) {
      expect(new Set(hireCandidates(s, ctx(seq).rng).map((c) => c.look)).size).toBe(WORKERS.candidates);
    }
  });
});

describe('contract', () => {
  it('renew only after the contract ended; new year from now; clears need', () => {
    const s = farm(8);
    hireWorker(s, ctx(), cand());
    const w = s.workers[0];
    expectUnchanged(s, () => renewWorker(s, ctx(), w.id), 'not-ready');
    s.timeMs = YEAR_MS + 10;
    w.need = 'contract';
    const coins = s.coins;
    expect(renewWorker(s, ctx(), w.id)).toEqual({ ok: true });
    expect(s.coins).toBe(coins - 1000);
    expect(w.contractUntilMs).toBe(s.timeMs + YEAR_MS);
    expect(w.need).toBeNull();
    expect(renewWorker(s, ctx(), 'nope')).toEqual({ ok: false, reason: 'invalid' });
  });
  it('renew without money is no-money', () => {
    const s = farm(8);
    hireWorker(s, ctx(), cand());
    s.timeMs = YEAR_MS; s.coins = 5;
    expectUnchanged(s, () => renewWorker(s, ctx(), s.workers[0].id), 'no-money');
  });
  it('contractLeftMs', () => {
    const s = farm(8);
    hireWorker(s, ctx(), cand());
    s.timeMs = 1000;
    expect(contractLeftMs(s, s.workers[0])).toBe(YEAR_MS - 1000);
  });
  it('dismiss removes without refund', () => {
    const s = farm(8);
    hireWorker(s, ctx(), cand());
    const coins = s.coins;
    expect(dismissWorker(s, ctx(), s.workers[0].id)).toEqual({ ok: true });
    expect(s.workers).toEqual([]);
    expect(s.coins).toBe(coins);
    expect(dismissWorker(s, ctx(), 'nope')).toEqual({ ok: false, reason: 'invalid' });
  });
});

describe('assignJob', () => {
  function two(): GameState {
    const s = farm(14);
    s.buildings.push(coop('b2', 8), coop('b3', 10), { id: 'b4', kind: 'stable', x: 12, y: 8, upgraded: false, trough: 0 },
      { id: 'b5', kind: 'mill', x: 0, y: 8, upgraded: false, trough: 0, proc: { queued: 0, progressMs: 0, ready: 0 } });
    s.fields = [1, 2, 3, 4, 5, 6, 7].map((i) => ({ id: `f${i}`, x: i, y: 0, crop: null, growthMs: 0, watered: false }));
    hireWorker(s, ctx(), cand('Ala'));
    hireWorker(s, ctx(), cand('Bolek'));
    s.timeMs = 777;
    return s;
  }
  it('keeper of a species: horse/unknown invalid, chickens ok, second keeper of chickens occupied', () => {
    const s = two();
    const [a, b] = s.workers;
    expectUnchanged(s, () => assignJob(s, ctx(), a.id, { kind: 'animals', species: 'horse' } as never), 'invalid');
    expectUnchanged(s, () => assignJob(s, ctx(), a.id, { kind: 'animals', species: 'dragon' } as never), 'invalid');
    a.need = 'sleep';
    expect(assignJob(s, ctx(), a.id, { kind: 'animals', species: 'chicken' })).toEqual({ ok: true });
    expect(a.job).toEqual({ kind: 'animals', species: 'chicken' });
    expect(a.need).toBeNull();
    expect(a.nextActMs).toBe(777);
    expectUnchanged(s, () => assignJob(s, ctx(), b.id, { kind: 'animals', species: 'chicken' }), 'occupied');
    expect(assignJob(s, ctx(), b.id, { kind: 'animals', species: 'cow' })).toEqual({ ok: true }); // no barn yet: rests
    expect(workerAt(s, 'b2')?.id).toBe(a.id);
    expect(workerAt(s, 'b3')?.id).toBe(a.id);
    expect(workerAt(s, 'b4')).toBeUndefined();
  });
  it('sheep keeper at level 10 is locked', () => {
    const s = two();
    s.level = 10;
    expectUnchanged(s, () => assignJob(s, ctx(), s.workers[0].id, { kind: 'animals', species: 'sheep' }), 'locked');
    s.level = 11;
    expect(assignJob(s, ctx(), s.workers[0].id, { kind: 'animals', species: 'sheep' })).toEqual({ ok: true });
  });
  it('one miller per farm for all mills and dairies; reassigning oneself is fine; null clears the job', () => {
    const s = two();
    const [a, b] = s.workers;
    s.buildings.push({ id: 'b6', kind: 'dairy', x: 0, y: 12, upgraded: false, trough: 0, proc: { queued: 0, progressMs: 0, ready: 0 } });
    assignJob(s, ctx(), a.id, { kind: 'miller' });
    expect(a.job).toEqual({ kind: 'miller' });
    expect(workerAt(s, 'b5')?.id).toBe(a.id);
    expect(workerAt(s, 'b6')?.id).toBe(a.id);
    expect(assignJob(s, ctx(), a.id, { kind: 'miller' })).toEqual({ ok: true });
    expectUnchanged(s, () => assignJob(s, ctx(), b.id, { kind: 'miller' }), 'occupied');
    expect(assignJob(s, ctx(), a.id, null)).toEqual({ ok: true });
    expect(a.job).toBeNull();
    expect(assignJob(s, ctx(), b.id, { kind: 'miller' })).toEqual({ ok: true });
  });
  it('jobBuildings: buildings of the species (also built later); mills and dairies; none for a farmer', () => {
    const s = two();
    expect(jobBuildings(s, { kind: 'animals', species: 'chicken' }).map((b) => b.id)).toEqual(['b2', 'b3']);
    expect(jobBuildings(s, { kind: 'animals', species: 'cow' })).toEqual([]);
    s.buildings.push(coop('b9', 0));
    expect(jobBuildings(s, { kind: 'animals', species: 'chicken' }).map((b) => b.id)).toEqual(['b2', 'b3', 'b9']);
    expect(jobBuildings(s, { kind: 'miller' }).map((b) => b.id)).toEqual(['b5']);
    expect(jobBuildings(s, { kind: 'farmer', crop: 'wheat', fieldIds: ['f1'] })).toEqual([]);
  });
  it('farmer: 7 fields invalid, empty/duplicate/missing invalid, strawberry at level 10 locked, taken field occupied', () => {
    const s = two();
    const [a, b] = s.workers;
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `f${i + 1}`);
    expectUnchanged(s, () => assignJob(s, ctx(), a.id, { kind: 'farmer', crop: 'wheat', fieldIds: ids(7) }), 'invalid');
    expectUnchanged(s, () => assignJob(s, ctx(), a.id, { kind: 'farmer', crop: 'wheat', fieldIds: [] }), 'invalid');
    expectUnchanged(s, () => assignJob(s, ctx(), a.id, { kind: 'farmer', crop: 'wheat', fieldIds: ['f1', 'f1'] }), 'invalid');
    expectUnchanged(s, () => assignJob(s, ctx(), a.id, { kind: 'farmer', crop: 'wheat', fieldIds: ['nope'] }), 'invalid');
    s.level = 10;
    expectUnchanged(s, () => assignJob(s, ctx(), a.id, { kind: 'farmer', crop: 'strawberry', fieldIds: ids(2) }), 'locked');
    s.level = 14;
    expect(assignJob(s, ctx(), a.id, { kind: 'farmer', crop: 'wheat', fieldIds: ids(6) })).toEqual({ ok: true });
    expect(workerAt(s, 'f3')?.id).toBe(a.id);
    expectUnchanged(s, () => assignJob(s, ctx(), b.id, { kind: 'farmer', crop: 'wheat', fieldIds: ['f6', 'f7'] }), 'occupied');
    expect(assignJob(s, ctx(), b.id, { kind: 'farmer', crop: 'wheat', fieldIds: ['f7'] })).toEqual({ ok: true });
  });
  it('contract over -> not-ready; unknown worker -> invalid', () => {
    const s = two();
    s.timeMs = YEAR_MS + 1;
    expectUnchanged(s, () => assignJob(s, ctx(), s.workers[0].id, { kind: 'animals', species: 'chicken' }), 'not-ready');
    expect(assignJob(s, ctx(), 'nope', null)).toEqual({ ok: false, reason: 'invalid' });
  });
});
