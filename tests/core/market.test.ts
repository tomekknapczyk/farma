import { describe, expect, it } from 'vitest';
import { CROPS, MARKET, SEASON_MS, TRANSITION_MS } from '../../src/core/config';
import { buyCrop, marketPrice } from '../../src/core/market';
import { ctx, expectUnchanged, newTestState } from '../../src/core/testutil';
import type { CropId, Season } from '../../src/core/types';

const PHASE = SEASON_MS + TRANSITION_MS;
const AT: Record<Season, number> = { spring: 0, summer: PHASE, autumn: 2 * PHASE, winter: 3 * PHASE };

describe('marketPrice', () => {
  it('wheat in spring (in season) = ceil(4 x 2) = 8', () => {
    expect(marketPrice(newTestState({ timeMs: AT.spring, level: 15 }), 'wheat')).toBe(8);
  });
  it('wheat in winter = ceil(4 x 3) = 12', () => {
    expect(marketPrice(newTestState({ timeMs: AT.winter, level: 15 }), 'wheat')).toBe(12);
  });
  it('corn in spring (out of season) = ceil(9 x 2.5) = 23', () => {
    expect(marketPrice(newTestState({ timeMs: AT.spring, level: 15 }), 'corn')).toBe(23);
  });
  it('corn in summer (in season) = 18', () => {
    expect(marketPrice(newTestState({ timeMs: AT.summer, level: 15 }), 'corn')).toBe(18);
  });
  it('is always above the sale price and above the order reward (1.5 x price), for every crop and season', () => {
    for (const crop of Object.keys(CROPS) as CropId[]) {
      for (const t of Object.values(AT)) {
        for (const level of [1, 15]) {
          const p = marketPrice(newTestState({ timeMs: t, level }), crop);
          expect(p).toBeGreaterThan(CROPS[crop].price);
          expect(p).toBeGreaterThanOrEqual(1.5 * CROPS[crop].price + 1);
          expect(Number.isInteger(p)).toBe(true);
        }
      }
    }
  });
});

describe('buyCrop', () => {
  it('level 1 -> locked, nothing changes', () => {
    const s = newTestState({ level: 1, coins: 1000 });
    expectUnchanged(s, () => buyCrop(s, ctx(), 'wheat', 1), 'locked');
  });
  it('crop not yet unlocked -> locked', () => {
    const s = newTestState({ level: MARKET.level, coins: 1000 });
    expectUnchanged(s, () => buyCrop(s, ctx(), 'corn', 1), 'locked');
  });
  it('quantity must be a positive integer', () => {
    const s = newTestState({ level: 5, coins: 1000 });
    expectUnchanged(s, () => buyCrop(s, ctx(), 'wheat', 0), 'invalid');
    expectUnchanged(s, () => buyCrop(s, ctx(), 'wheat', -3), 'invalid');
    expectUnchanged(s, () => buyCrop(s, ctx(), 'wheat', 1.5), 'invalid');
    expectUnchanged(s, () => buyCrop(s, ctx(), 'wheat', Number.NaN), 'invalid');
  });
  it('unknown crop -> invalid', () => {
    const s = newTestState({ level: 5, coins: 1000 });
    expectUnchanged(s, () => buyCrop(s, ctx(), 'banana' as CropId, 1), 'invalid');
  });
  it('not enough coins -> no-money, nothing changes', () => {
    const s = newTestState({ level: 5, coins: 7, timeMs: AT.spring });
    expectUnchanged(s, () => buyCrop(s, ctx(), 'wheat', 1), 'no-money');
  });
  it('10 wheat in winter: -120 coins, +10 in storage, no xp, n = cost', () => {
    const s = newTestState({ level: 5, coins: 500, timeMs: AT.winter, xp: 3600 });
    s.storage.wheat = 3;
    const c = ctx();
    expect(buyCrop(s, c, 'wheat', 10)).toEqual({ ok: true, n: 120 });
    expect(s.coins).toBe(380);
    expect(s.storage.wheat).toBe(13);
    expect(s.xp).toBe(3600);
    expect(c.events.filter((e) => e.type === 'levelUp')).toHaveLength(0);
  });
  it('exact coins are enough', () => {
    const s = newTestState({ level: 2, coins: 8, timeMs: AT.spring });
    expect(buyCrop(s, ctx(), 'wheat', 1)).toEqual({ ok: true, n: 8 });
    expect(s.coins).toBe(0);
  });
});
