import { describe, expect, it } from 'vitest';
import { MAX_LEVEL, SEASON_MS, TRANSITION_MS, xpToNext } from '../../src/core/config';
import {
  addXp, isUnlocked, levelThreshold, normalizeProgress, sell, spend, unlocksAt, updateSafetyNet, xpProgress,
} from '../../src/core/economy';
import { tick } from '../../src/core/tick';
import { ctx, expectUnchanged, newTestState } from '../../src/core/testutil';

describe('xp and levels', () => {
  it('150 xp -> level 2, one event', () => {
    const s = newTestState({ xp: 0, level: 1 });
    const c = ctx();
    addXp(s, c, 150);
    expect(s.level).toBe(2);
    expect(c.events.filter((e) => e.type === 'levelUp')).toHaveLength(1);
  });
  it('150+522 xp -> level 3, two events', () => {
    const s = newTestState({ xp: 0, level: 1 });
    const c = ctx();
    addXp(s, c, 672);
    expect(s.level).toBe(3);
    expect(c.events.filter((e) => e.type === 'levelUp')).toHaveLength(2);
  });
  it('capped at MAX_LEVEL but xp grows', () => {
    const s = newTestState({ level: MAX_LEVEL, xp: 0 });
    const c = ctx();
    addXp(s, c, 10000);
    expect(s.level).toBe(MAX_LEVEL);
    expect(s.xp).toBe(10000);
    expect(c.events).toHaveLength(0);
  });
  it('xpProgress', () => {
    const s = newTestState({ xp: 0, level: 1 });
    addXp(s, ctx(), 160);
    expect(xpProgress(s)).toEqual({ level: 2, current: 10, needed: 522 });
  });
});

describe('normalizeProgress (xp behind the current level after a curve change)', () => {
  it('levelThreshold(5) is the cumulative xp for level 5', () => {
    expect(levelThreshold(1)).toBe(0);
    expect(levelThreshold(5)).toBe(3575);
  });
  it('raises xp to the current level threshold; level unchanged; bar then moves', () => {
    const s = newTestState({ level: 5, xp: 3487 });
    normalizeProgress(s);
    expect(s.level).toBe(5);
    expect(s.xp).toBe(3575);
    expect(xpProgress(s)).toEqual({ level: 5, current: 0, needed: xpToNext(5) });
    const c = ctx();
    addXp(s, c, 3);
    expect(xpProgress(s).current).toBe(3);
    expect(s.level).toBe(5);
    expect(c.events).toHaveLength(0);
  });
  it('leaves a consistent state untouched', () => {
    const s = newTestState({ level: 2, xp: 160 });
    const before = JSON.stringify(s);
    normalizeProgress(s);
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('spend/sell', () => {
  it('spend is atomic', () => {
    const s = newTestState({ coins: 5 });
    expect(spend(s, 6)).toBe(false);
    expect(s.coins).toBe(5);
  });
  it('sell wheat', () => {
    const s = newTestState({ coins: 0 });
    s.storage.wheat = 3;
    expect(sell(s, ctx(), 'wheat', 3)).toEqual({ ok: true, n: 12 });
    expect(s.coins).toBe(12);
    expect(s.storage.wheat).toBe(0);
  });
  it('sell too many', () => {
    const s = newTestState();
    s.storage.wheat = 3;
    expectUnchanged(s, () => sell(s, ctx(), 'wheat', 4), 'no-item');
  });
  it('sell product', () => {
    const s = newTestState({ coins: 0 });
    s.storage.egg = 2;
    expect(sell(s, ctx(), 'egg', 2)).toEqual({ ok: true, n: 16 });
  });
});

describe('unlocks', () => {
  it('corn by level', () => {
    expect(isUnlocked(newTestState({ level: 3 }), { crop: 'corn' })).toBe(false);
    expect(isUnlocked(newTestState({ level: 4 }), { crop: 'corn' })).toBe(true);
  });
  it('misc', () => {
    expect(isUnlocked(newTestState({ level: 1 }), 'parcels')).toBe(false);
    expect(isUnlocked(newTestState({ level: 2 }), 'parcels')).toBe(true);
    expect(isUnlocked(newTestState({ level: 7 }), 'tractor')).toBe(true);
    expect(isUnlocked(newTestState({ level: 8 }), 'upgrade')).toBe(false);
    expect(isUnlocked(newTestState({ level: 9 }), 'upgrade')).toBe(true);
    expect(isUnlocked(newTestState({ level: 5 }), { building: 'stable' })).toBe(true);
    expect(isUnlocked(newTestState({ level: 2 }), { species: 'cow' })).toBe(false);
    expect(isUnlocked(newTestState({ level: 10 }), { breed: 'friesian' })).toBe(true);
  });
  it('unlocksAt table', () => {
    const t: Record<number, string[]> = {
      1: ['crop:wheat'],
      2: ['building:coop', 'species:chicken', 'parcels'],
      3: ['crop:carrot', 'building:barn', 'species:cow'],
      4: ['crop:corn'],
      5: ['building:stable', 'breed:pony', 'building:arena'],
      6: ['crop:pumpkin'],
      7: ['tractor'],
      8: ['building:barracks', 'breed:arabian'],
      9: ['upgrade'],
      10: ['breed:friesian'],
      11: ['crop:potato', 'building:pen', 'species:sheep'],
      12: ['building:mill'],
      13: ['crop:sunflower', 'building:dairy'],
      14: ['breed:haflinger', 'breed:appaloosa', 'harvester'],
      15: ['crop:strawberry', 'orders'],
    };
    for (const [lvl, keys] of Object.entries(t)) {
      expect([...unlocksAt(Number(lvl))].sort()).toEqual([...keys].sort());
    }
  });
});

describe('levels 11-15', () => {
  it('isUnlocked harvester and orders', () => {
    expect(isUnlocked(newTestState({ level: 13 }), 'harvester')).toBe(false);
    expect(isUnlocked(newTestState({ level: 14 }), 'harvester')).toBe(true);
    expect(isUnlocked(newTestState({ level: 14 }), 'orders')).toBe(false);
    expect(isUnlocked(newTestState({ level: 15 }), 'orders')).toBe(true);
  });
  it('level 10 with huge xp: normalizeProgress keeps level; addXp levels up one by one until xp < next threshold', () => {
    const s = newTestState({ level: 10, xp: 40000 });
    normalizeProgress(s);
    expect(s.level).toBe(10);
    const c = ctx();
    addXp(s, c, 1);
    let expected = 10;
    while (expected < MAX_LEVEL && s.xp >= levelThreshold(expected + 1)) expected += 1;
    expect(s.level).toBe(expected);
    const ups = c.events.filter((e) => e.type === 'levelUp').map((e) => (e as { level: number }).level);
    expect(ups).toEqual(Array.from({ length: expected - 10 }, (_, i) => 11 + i));
    if (s.level < MAX_LEVEL) expect(s.xp).toBeLessThan(levelThreshold(s.level + 1));
    expect(xpToNext(10)).toBeGreaterThan(0);
  });
});

describe('safety net', () => {
  const broke = (patch = {}) => {
    const s = newTestState({ coins: 2, ...patch });
    s.timeMs = 60000;
    s.safetyNetAtMs = 60000;
    for (const f of s.fields) f.crop = null;
    return s;
  };
  it('spring: 4 free wheat seeds', () => {
    const s = broke();
    const c = ctx();
    updateSafetyNet(s, c);
    expect(s.freeSeeds.wheat).toBe(4);
    expect(c.events).toContainEqual({ type: 'safetyNet' });
    expect(s.safetyNetAtMs).toBe(120000);
  });
  it('fires via tick after 60 s', () => {
    const s = newTestState({ coins: 2 });
    for (const f of s.fields) f.crop = null;
    const c = ctx();
    for (let i = 0; i < 61; i++) tick(s, c, 1000);
    expect(s.freeSeeds.wheat).toBe(4);
  });
  it('winter: wheat + coins', () => {
    const s = broke();
    s.timeMs = 3 * (SEASON_MS + TRANSITION_MS) + 60000;
    s.safetyNetAtMs = s.timeMs;
    const c = ctx();
    updateSafetyNet(s, c);
    expect(s.storage.wheat).toBe(5);
    expect(s.coins).toBe(22);
    expect(c.events).toContainEqual({ type: 'safetyNet' });
  });
  it('not with an egg in storage', () => {
    const s = broke();
    s.storage.egg = 1;
    updateSafetyNet(s, ctx());
    expect(s.freeSeeds.wheat).toBe(0);
  });
  it('not with a growing field', () => {
    const s = broke();
    s.fields[0].crop = 'wheat';
    updateSafetyNet(s, ctx());
    expect(s.freeSeeds.wheat).toBe(0);
  });
  it('not with a product ready', () => {
    const s = broke();
    s.animals.push({ id: 'a', species: 'chicken', breed: null, buildingId: 'b', youngMsLeft: 0, sick: false, cycleMs: 0, productReady: true, treat: false, bornOnFarm: false });
    updateSafetyNet(s, ctx());
    expect(s.freeSeeds.wheat).toBe(0);
  });
  it('not when coins suffice', () => {
    const s = broke({ coins: 5 });
    updateSafetyNet(s, ctx());
    expect(s.freeSeeds.wheat).toBe(0);
  });
});
