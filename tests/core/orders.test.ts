import { describe, expect, it } from 'vitest';
import { discardOrder, fulfillOrder, makeOrder, updateOrders } from '../../src/core/orders';
import { tick } from '../../src/core/tick';
import { ctx, expectUnchanged, newTestState } from '../../src/core/testutil';
import { CROPS, ORDERS, PRODUCTS, SEASON_MS, TRANSITION_MS } from '../../src/core/config';
import { canPlantNow } from '../../src/core/crops';
import { isUnlocked } from '../../src/core/economy';
import type { CropId, GameState, ItemId } from '../../src/core/types';

const price = (i: ItemId) => (i in CROPS ? CROPS[i as CropId].price : PRODUCTS[i as keyof typeof PRODUCTS].price);
/** Start of a main season: 0 spring, 1 summer, 2 autumn, 3 winter. */
const seasonAt = (i: number) => i * (SEASON_MS + TRANSITION_MS) + 1;
const seqRng = (seed: number) => { let x = seed; return { next: () => (x = (x * 16807) % 2147483647) / 2147483647 }; };
const bld = (kind: 'mill' | 'dairy') => ({ id: kind, kind, x: 0, y: 0, upgraded: false, trough: 0 });
const animal = (species: 'cow' | 'chicken' | 'sheep') => ({
  id: 'a' + species, species, breed: null, buildingId: 'b', youngMsLeft: 0, sick: false, cycleMs: 0,
  productReady: false, treat: false, bornOnFarm: false,
});

function run(s: GameState, ms: number) {
  const c = ctx();
  for (let t = 0; t < ms; t += 1000) tick(s, c, 1000);
}

describe('order board over time', () => {
  it('no orders at level 14', () => {
    const s = newTestState({ level: 14 });
    run(s, 10000);
    expect(s.orders).toHaveLength(0);
  });
  it('level 15: 1 immediately, 2 after 2 min, 3 after 4 min, then stays 3', () => {
    const s = newTestState({ level: 15, coins: 1000 });
    run(s, 1000);
    expect(s.orders).toHaveLength(1);
    run(s, 120000);
    expect(s.orders).toHaveLength(2);
    run(s, 120000);
    expect(s.orders).toHaveLength(3);
    run(s, 300000);
    expect(s.orders).toHaveLength(3);
  });
});

describe('makeOrder', () => {
  it('2-3 distinct unlocked items, qty 5-20, reward formula', () => {
    const s = newTestState({ level: 15, buildings: [bld('mill')] });
    for (let i = 0; i < 50; i++) {
      const o = makeOrder(s, seqRng(i + 1))!;
      const keys = Object.keys(o.items) as ItemId[];
      expect(keys.length).toBeGreaterThanOrEqual(2);
      expect(keys.length).toBeLessThanOrEqual(3);
      let value = 0;
      for (const k of keys) {
        const q = o.items[k]!;
        expect(q).toBeGreaterThanOrEqual(5);
        expect(q).toBeLessThanOrEqual(20);
        if (k in CROPS) expect(isUnlocked(s, { crop: k as CropId })).toBe(true);
        value += q * price(k);
      }
      expect(o.coins).toBe(Math.round(1.5 * value));
      expect(o.xp).toBeGreaterThanOrEqual(10);
    }
  });
  it('products only when makeable: no cheese without a dairy, cheese possible with dairy + cow', () => {
    const s = newTestState({ level: 15 });
    for (let i = 0; i < 50; i++) {
      const keys = Object.keys(makeOrder(s, seqRng(i + 1))!.items);
      for (const p of ['cheese', 'flour', 'egg', 'milk', 'wool']) expect(keys).not.toContain(p);
    }
    const s2 = newTestState({ level: 15, buildings: [bld('dairy')], animals: [animal('cow')] });
    const all = new Set<string>();
    for (let i = 0; i < 200; i++) Object.keys(makeOrder(s2, seqRng(i + 1))!.items).forEach((k) => all.add(k));
    expect(all.has('cheese')).toBe(true);
    expect(all.has('milk')).toBe(true);
    expect(all.has('egg')).toBe(false);
  });
  it('fewer than 2 eligible items -> uses what exists, never throws', () => {
    const s = newTestState({ level: 1 });
    const o = makeOrder(s, seqRng(3))!;
    expect(Object.keys(o.items)).toEqual(['wheat']);
  });
  it('crops only when plantable now or already in storage: winter has no strawberry/sunflower', () => {
    const winter = newTestState({ level: 15, timeMs: seasonAt(3), buildings: [bld('dairy')], animals: [animal('cow')] });
    const all = new Set<string>();
    for (let i = 0; i < 200; i++) Object.keys(makeOrder(winter, seqRng(i + 1))!.items).forEach((k) => all.add(k));
    for (const c of Object.keys(CROPS)) expect(all.has(c)).toBe(false); // nothing grows in winter
    expect([...all].sort()).toEqual(['cheese', 'milk']);

    winter.storage.strawberry = 1;
    const withStock = new Set<string>();
    for (let i = 0; i < 200; i++) Object.keys(makeOrder(winter, seqRng(i + 1))!.items).forEach((k) => withStock.add(k));
    expect(withStock.has('strawberry')).toBe(true);
    expect(withStock.has('sunflower')).toBe(false);
  });
  it('every crop asked for can be planted now or is in storage (all seasons)', () => {
    for (let season = 0; season < 4; season++) {
      const s = newTestState({ level: 15, timeMs: seasonAt(season), buildings: [bld('mill')] });
      s.storage.corn = 2;
      for (let i = 0; i < 100; i++) {
        const o = makeOrder(s, seqRng(i + 1))!;
        for (const k of Object.keys(o.items)) {
          if (k in CROPS) expect(canPlantNow(s, k as CropId).ok || s.storage[k as CropId] >= 1).toBe(true);
        }
      }
    }
  });
  it('summer: sunflower and corn can be asked for; spring: not unless in storage', () => {
    const keysOver = (s: GameState) => {
      const all = new Set<string>();
      for (let i = 0; i < 200; i++) Object.keys(makeOrder(s, seqRng(i + 1))!.items).forEach((k) => all.add(k));
      return all;
    };
    const summer = keysOver(newTestState({ level: 15, timeMs: seasonAt(1) }));
    expect(summer.has('sunflower')).toBe(true);
    expect(summer.has('corn')).toBe(true);
    const spring = keysOver(newTestState({ level: 15, timeMs: seasonAt(0) }));
    expect(spring.has('sunflower')).toBe(false);
    expect(spring.has('corn')).toBe(false);
    expect(spring.has('strawberry')).toBe(true);
  });
  it('nothing eligible (winter, empty storage, no animals): no order, board retries after the refill delay', () => {
    const s = newTestState({ level: 15, timeMs: seasonAt(3) });
    expect(makeOrder(s, seqRng(1))).toBeNull();
    updateOrders(s, ctx());
    expect(s.orders).toHaveLength(0);
    expect(s.ordersAtMs).toBe(s.timeMs + ORDERS.refillMs);
    s.storage.wheat = 3;
    s.timeMs = s.ordersAtMs;
    updateOrders(s, ctx());
    expect(Object.keys(s.orders[0].items)).toEqual(['wheat']);
  });
  it('deterministic for the same rng', () => {
    const a = newTestState({ level: 15 });
    const b = newTestState({ level: 15 });
    expect(makeOrder(a, seqRng(7))).toEqual(makeOrder(b, seqRng(7)));
  });
});

describe('fulfill / discard', () => {
  const withOrder = () => {
    const s = newTestState({ level: 15, coins: 10 });
    s.orders = [{ id: 'o1', items: { wheat: 5, carrot: 6 }, coins: 100, xp: 20 }];
    return s;
  };
  it('unknown id -> invalid', () => {
    const s = withOrder();
    expectUnchanged(s, () => fulfillOrder(s, ctx(), 'zz'), 'invalid');
    expectUnchanged(s, () => discardOrder(s, ctx(), 'zz'), 'invalid');
  });
  it('missing goods -> no-item, unchanged', () => {
    const s = withOrder();
    s.storage.wheat = 5;
    s.storage.carrot = 5;
    expectUnchanged(s, () => fulfillOrder(s, ctx(), 'o1'), 'no-item');
  });
  it('complete: takes goods, pays coins and xp, removes order, delays refill, emits gain', () => {
    const s = withOrder();
    s.storage.wheat = 7;
    s.storage.carrot = 6;
    s.timeMs = 50000;
    const c = ctx();
    const xp0 = s.xp;
    expect(fulfillOrder(s, c, 'o1')).toEqual({ ok: true });
    expect(s.storage.wheat).toBe(2);
    expect(s.storage.carrot).toBe(0);
    expect(s.coins).toBe(110);
    expect(s.xp).toBe(xp0 + 20);
    expect(s.orders).toHaveLength(0);
    expect(s.ordersAtMs).toBe(50000 + ORDERS.refillMs);
    expect(c.events.some((e) => e.type === 'gain')).toBe(true);
  });
  it('discard removes and delays refill', () => {
    const s = withOrder();
    s.timeMs = 1000;
    expect(discardOrder(s, ctx(), 'o1')).toEqual({ ok: true });
    expect(s.orders).toHaveLength(0);
    expect(s.ordersAtMs).toBe(1000 + ORDERS.refillMs);
  });
  it('updateOrders does not add while the timer is pending', () => {
    const s = newTestState({ level: 15, ordersAtMs: 5000 });
    updateOrders(s, ctx());
    expect(s.orders).toHaveLength(0);
  });
});
