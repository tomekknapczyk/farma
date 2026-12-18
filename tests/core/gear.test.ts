import { describe, expect, it } from 'vitest';
import { GEAR, XP } from '../../src/core/config';
import { buyGear, equipGear, gearForSlot } from '../../src/core/gear';
import { newHorseFields } from '../../src/core/state';
import { ctx, expectUnchanged, newTestState } from '../../src/core/testutil';
import type { Animal, GameState } from '../../src/core/types';

function farm(patch: Partial<GameState> = {}): GameState {
  const s = newTestState({ level: 5, coins: 1000, ...patch });
  for (const id of ['h1', 'h2']) {
    s.animals.push({
      id, species: 'horse', breed: 'pony', buildingId: 'b1', youngMsLeft: 0, sick: false, cycleMs: -1,
      productReady: false, treat: false, bornOnFarm: false, ...newHorseFields(id, 1, 'Iskra'),
    } as Animal);
  }
  s.animals.push({
    id: 'c1', species: 'chicken', breed: null, buildingId: 'b2', youngMsLeft: 0, sick: false, cycleMs: 0,
    productReady: false, treat: false, bornOnFarm: false,
  } as Animal);
  return s;
}
const outfitOf = (s: GameState, id: string) => s.animals.find((a) => a.id === id)!.outfit!;

describe('buyGear', () => {
  it('buys for coins, gives xp, second time invalid', () => {
    const s = farm();
    const xp = s.xp;
    expect(buyGear(s, ctx(), 'blanket-red')).toEqual({ ok: true });
    expect(s.ownedGear).toEqual(['blanket-red']);
    expect(s.coins).toBe(1000 - GEAR['blanket-red'].coins!);
    expect(s.xp).toBe(xp + XP.buy);
    expectUnchanged(s, () => buyGear(s, ctx(), 'blanket-red'), 'invalid');
  });
  it('locked below level 5, unknown id invalid, no money', () => {
    const low = farm({ level: 4 });
    expectUnchanged(low, () => buyGear(low, ctx(), 'blanket-red'), 'locked');
    const s = farm();
    expectUnchanged(s, () => buyGear(s, ctx(), 'nope'), 'invalid');
    const poor = farm({ coins: 10 });
    expectUnchanged(poor, () => buyGear(poor, ctx(), 'blanket-red'), 'no-money');
  });
  it('gold items cost rosettes atomically', () => {
    const s = farm();
    expectUnchanged(s, () => buyGear(s, ctx(), 'blanket-gold'), 'no-item');
    s.rosettes.gold = 1;
    expect(buyGear(s, ctx(), 'blanket-gold')).toEqual({ ok: true });
    expect(s.rosettes.gold).toBe(0);
    expect(s.coins).toBe(1000);
    expect(s.ownedGear).toContain('blanket-gold');
  });
  it('partial rosettes leave state unchanged', () => {
    const s = farm();
    s.rosettes.gold = 1; // saddle-gold needs 2
    expectUnchanged(s, () => buyGear(s, ctx(), 'saddle-gold'), 'no-item');
  });
});

describe('equipGear', () => {
  it('equips, unequips, same item on two horses', () => {
    const s = farm();
    buyGear(s, ctx(), 'blanket-red');
    const xp = s.xp;
    expect(equipGear(s, ctx(), 'h1', 'blanket-red', 'blanket')).toEqual({ ok: true });
    expect(equipGear(s, ctx(), 'h2', 'blanket-red', 'blanket')).toEqual({ ok: true });
    expect(outfitOf(s, 'h1').blanket).toBe('blanket-red');
    expect(outfitOf(s, 'h2').blanket).toBe('blanket-red');
    expect(equipGear(s, ctx(), 'h1', null, 'blanket')).toEqual({ ok: true });
    expect(outfitOf(s, 'h1').blanket).toBeNull();
    expect(s.xp).toBe(xp);
  });
  it('rejects slot mismatch, not owned, unknown horse, non-horse', () => {
    const s = farm();
    buyGear(s, ctx(), 'blanket-red');
    expectUnchanged(s, () => equipGear(s, ctx(), 'h1', 'blanket-red', 'saddle'), 'invalid');
    expectUnchanged(s, () => equipGear(s, ctx(), 'h1', 'saddle-red', 'saddle'), 'invalid');
    expectUnchanged(s, () => equipGear(s, ctx(), 'zzz', 'blanket-red', 'blanket'), 'invalid');
    expectUnchanged(s, () => equipGear(s, ctx(), 'c1', 'blanket-red', 'blanket'), 'invalid');
    expectUnchanged(s, () => equipGear(s, ctx(), 'c1', null, 'blanket'), 'invalid');
  });
});

describe('gearForSlot', () => {
  it('lists ids of that slot only', () => {
    const ids = gearForSlot('saddle');
    expect(ids).toContain('saddle-gold');
    expect(ids.every((g) => GEAR[g].slot === 'saddle')).toBe(true);
    expect(ids.length).toBe(6);
  });
});
