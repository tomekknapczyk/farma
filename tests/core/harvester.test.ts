import { describe, expect, it } from 'vitest';
import { buyHarvester, useHarvester } from '../../src/core/harvester';
import { ctx, expectUnchanged, newTestState } from '../../src/core/testutil';
import { CROPS } from '../../src/core/config';
import type { Field } from '../../src/core/types';

const f = (x: number, y: number, ready: boolean): Field => ({
  id: `f${x}_${y}`, x, y, crop: 'wheat', growthMs: ready ? CROPS.wheat.growMs : 1000, watered: true,
});

describe('buyHarvester', () => {
  it('locked at level 13', () => {
    const s = newTestState({ level: 13, coins: 5000 });
    expectUnchanged(s, () => buyHarvester(s, ctx()), 'locked');
  });
  it('no-money', () => {
    const s = newTestState({ level: 14, coins: 100 });
    expectUnchanged(s, () => buyHarvester(s, ctx()), 'no-money');
  });
  it('buys once for 2500 with XP.buy', () => {
    const s = newTestState({ level: 14, coins: 3000 });
    expect(buyHarvester(s, ctx())).toEqual({ ok: true });
    expect(s.coins).toBe(500);
    expect(s.hasHarvester).toBe(true);
    expectUnchanged(s, () => buyHarvester(s, ctx()), 'invalid');
  });
});

describe('useHarvester', () => {
  it('locked without a harvester (level 13)', () => {
    const s = newTestState({ level: 13 });
    expectUnchanged(s, () => useHarvester(s, ctx(), 5, 5), 'locked');
  });
  it('harvests ready fields in 3x3, leaves growing and outside ones', () => {
    const s = newTestState({ level: 14, hasHarvester: true });
    s.fields = [f(4, 4, true), f(5, 4, true), f(6, 4, true), f(4, 5, true), f(5, 5, true), f(6, 5, false), f(4, 6, false), f(7, 5, true)];
    const r = useHarvester(s, ctx(), 5, 5);
    expect(r).toEqual({ ok: true, n: 5 });
    expect(s.fields.find((x) => x.id === 'f6_5')!.crop).toBe('wheat');
    expect(s.fields.find((x) => x.id === 'f4_6')!.crop).toBe('wheat');
    expect(s.fields.find((x) => x.id === 'f7_5')!.crop).toBe('wheat');
    expect(s.fields.find((x) => x.id === 'f5_5')!.crop).toBeNull();
  });
  it('corner (0,0) stays inside the map', () => {
    const s = newTestState({ level: 14, hasHarvester: true });
    s.fields = [f(0, 0, true), f(1, 1, true), f(2, 2, true)];
    expect(useHarvester(s, ctx(), 0, 0)).toEqual({ ok: true, n: 2 });
  });
  it('nothing ready -> invalid, unchanged', () => {
    const s = newTestState({ level: 14, hasHarvester: true });
    s.fields = [f(5, 5, false)];
    expectUnchanged(s, () => useHarvester(s, ctx(), 5, 5), 'invalid');
  });
});
