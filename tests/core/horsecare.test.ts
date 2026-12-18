import { describe, expect, it } from 'vitest';
import { giveTreat } from '../../src/core/animals';
import { BREEDS, HORSE_CARE, HORSE_NAMES, HORSE_NAME_MAX, XP } from '../../src/core/config';
import { brushHorse, cleanHooves, cleanName, heartsOf, horseSalePrice, renameHorse, suggestName, updateHorseCare } from '../../src/core/horsecare';
import { buyHorse, sellHorse } from '../../src/core/horses';
import { newHorseFields, nameChars } from '../../src/core/state';
import { tick } from '../../src/core/tick';
import { ctx, expectUnchanged, newTestState } from '../../src/core/testutil';
import type { Animal, GameState } from '../../src/core/types';

function farm(): GameState {
  const s = newTestState({ level: 7, coins: 5000, parcels: new Array(16).fill(true) });
  s.buildings.push({ id: 'b1', kind: 'stable', x: 0, y: 0, upgraded: false, trough: 0 });
  return s;
}
function addHorse(s: GameState, id: string, patch: Partial<Animal> = {}): Animal {
  const a: Animal = {
    id, species: 'horse', breed: 'pony', buildingId: 'b1', youngMsLeft: 0, sick: false, cycleMs: -1,
    productReady: false, treat: false, bornOnFarm: false, ...newHorseFields(id, 1, 'Iskra'), ...patch,
  };
  s.animals.push(a);
  return a;
}

describe('cleanName', () => {
  it('trims, falls back, cuts to 12', () => {
    expect(cleanName('  Iskra  ', 'X')).toBe('Iskra');
    expect(cleanName('', 'Burza')).toBe('Burza');
    expect(cleanName('   ', 'Burza')).toBe('Burza');
    expect(cleanName('abcdefghijklmnopqrst', 'X')).toBe('abcdefghijkl');
  });
  it('counts emoji as one and never splits a cluster', () => {
    const fam = '👨‍👩‍👧';
    const out = cleanName('ab' + fam.repeat(20), 'X');
    expect(nameChars(out).length).toBe(HORSE_NAME_MAX);
    expect(out).toBe('ab' + fam.repeat(10));
    expect(cleanName('🐴🐴🐴', 'X')).toBe('🐴🐴🐴');
  });
  it('removes control characters', () => {
    expect(cleanName('Is\u0000kr\na\u007f', 'X')).toBe('Iskra');
    expect(cleanName('\u0001\u0002', 'Y')).toBe('Y');
  });
  it('removes zero-width and bidi control characters; a name of only those falls back', () => {
    expect(cleanName('Is\u200bkra', 'X')).toBe('Iskra');
    expect(cleanName('\u202eIskra\u202c', 'X')).toBe('Iskra');
    expect(cleanName('\u2066Burza\u2069\ufeff', 'X')).toBe('Burza');
    expect(cleanName('\u200e\u200f', 'Y')).toBe('Y');
    expect(cleanName(' \u200b \ufeff ', 'Y')).toBe('Y');
    expect(cleanName('\u202a\u202b\u202d\u2067\u2068', 'Y')).toBe('Y');
    expect(cleanName('\u200d', 'Y')).toBe('Y'); // a lone ZWJ is not a name
    expect(cleanName('\u200dIskra\u200d', 'X')).toBe('Iskra');
    // a ZWJ inside an emoji family is part of the cluster and is kept
    expect(cleanName('👨‍👩‍👧', 'X')).toBe('👨‍👩‍👧');
  });
});

describe('suggestName', () => {
  it('picks an unused name', () => {
    const s = farm();
    HORSE_NAMES.slice(0, 39).forEach((n, i) => addHorse(s, 'h' + i, { name: n }));
    expect(suggestName(s, ctx([0]).rng)).toBe(HORSE_NAMES[39]);
  });
  it('still returns a listed name when all are used', () => {
    const s = farm();
    HORSE_NAMES.forEach((n, i) => addHorse(s, 'h' + i, { name: n }));
    expect(HORSE_NAMES).toContain(suggestName(s, ctx([0.5]).rng));
  });
});

describe('buy / birth names and hearts', () => {
  it('bought pony has 1 heart and a listed name', () => {
    const s = farm();
    expect(buyHorse(s, ctx(), 'pony', 'b1')).toEqual({ ok: true });
    expect(s.animals[0].happiness).toBe(1);
    expect(HORSE_NAMES).toContain(s.animals[0].name);
  });
  it('foal is born with 2 hearts and a name unlike the stable', () => {
    const s = farm();
    addHorse(s, 'p1', { name: HORSE_NAMES[0], cycleMs: 119_950 });
    addHorse(s, 'p2', { name: HORSE_NAMES[1] });
    // rng: sick 0.99, birth 0 -> born, breed draws 0,0,0, name draw 0
    tick(s, ctx([0.99, 0, 0, 0, 0, 0]), 100);
    const foal = s.animals.find((a) => a.bornOnFarm)!;
    expect(foal).toBeDefined();
    expect(foal.happiness).toBeCloseTo(2, 2); // decays slightly in the birth tick
    expect([HORSE_NAMES[0], HORSE_NAMES[1]]).not.toContain(foal.name);
    expect(HORSE_NAMES).toContain(foal.name);
  });
  it('birth boost applies when the triggering horse has >= 2 hearts', () => {
    // chance 0.10; roll 0.14 only passes with the x1.5 boost
    const run = (hearts: number) => {
      const s = farm();
      addHorse(s, 'p1', { cycleMs: 119_950, happiness: hearts });
      addHorse(s, 'p2', { happiness: 0 });
      tick(s, ctx([0.99, 0.14, 0, 0, 0, 0]), 100);
      return s.animals.length;
    };
    expect(run(2)).toBe(3);
    expect(run(1.5)).toBe(2);
  });
});

describe('care', () => {
  it('brush: +1 heart, +XP.brush; second brush not-ready; works after 10 min', () => {
    const s = farm();
    const a = addHorse(s, 'h1');
    const c = ctx();
    expect(brushHorse(s, c, 'h1')).toEqual({ ok: true });
    expect(a.happiness).toBe(2);
    expect(s.xp).toBe(XP.brush);
    expectUnchanged(s, () => brushHorse(s, ctx(), 'h1'), 'not-ready');
    s.timeMs += HORSE_CARE.brushCooldownMs;
    expect(brushHorse(s, c, 'h1')).toEqual({ ok: true });
    expect(a.happiness).toBe(3);
  });
  it('XP only when the shown hearts go up', () => {
    const s = farm();
    const a = addHorse(s, 'h1', { happiness: 2.9 }); // shows 3
    expect(brushHorse(s, ctx(), 'h1')).toEqual({ ok: true });
    expect(a.happiness).toBe(3);
    expect(s.xp).toBe(0);
    const b = addHorse(s, 'h2', { happiness: 2.4 }); // shows 2.5 -> 3
    cleanHooves(s, ctx(), 'h2');
    expect(heartsOf(b)).toBe(3);
    expect(s.xp).toBe(XP.hooves);
  });
  it('at 3 hearts brushing works but gives no XP', () => {
    const s = farm();
    const a = addHorse(s, 'h1', { happiness: 3 });
    expect(brushHorse(s, ctx(), 'h1')).toEqual({ ok: true });
    expect(a.happiness).toBe(3);
    expect(s.xp).toBe(0);
    expect(a.careAtMs!.brush).toBe(s.timeMs + HORSE_CARE.brushCooldownMs);
  });
  it('2.5 hearts brush caps at 3 with XP', () => {
    const s = farm();
    const a = addHorse(s, 'h1', { happiness: 2.5 });
    brushHorse(s, ctx(), 'h1');
    expect(a.happiness).toBe(3);
    expect(s.xp).toBe(XP.brush);
  });
  it('hooves: +0.5, +XP.hooves, 15 min cooldown, independent of brush', () => {
    const s = farm();
    const a = addHorse(s, 'h1');
    expect(cleanHooves(s, ctx(), 'h1')).toEqual({ ok: true });
    expect(a.happiness).toBe(1.5);
    expect(s.xp).toBe(XP.hooves);
    expectUnchanged(s, () => cleanHooves(s, ctx(), 'h1'), 'not-ready');
    expect(brushHorse(s, ctx(), 'h1')).toEqual({ ok: true });
  });
  it('sick horse, young foal, invalid ids', () => {
    const s = farm();
    addHorse(s, 'sick', { sick: true });
    addHorse(s, 'foal', { youngMsLeft: 1000 });
    expectUnchanged(s, () => brushHorse(s, ctx(), 'sick'), 'sick');
    expectUnchanged(s, () => cleanHooves(s, ctx(), 'sick'), 'sick');
    expectUnchanged(s, () => brushHorse(s, ctx(), 'nope'), 'invalid');
    s.animals.push({ id: 'c', species: 'chicken', breed: null, buildingId: 'b1', youngMsLeft: 0, sick: false, cycleMs: -1, productReady: false, treat: false, bornOnFarm: false });
    expectUnchanged(s, () => brushHorse(s, ctx(), 'c'), 'invalid');
    expect(brushHorse(s, ctx(), 'foal')).toEqual({ ok: true });
  });
  it('decay: -1 heart per 20 min, floor at 0; tick applies it', () => {
    const s = farm();
    const a = addHorse(s, 'h1', { happiness: 2 });
    updateHorseCare(s, 1_200_000);
    expect(a.happiness).toBeCloseTo(1, 6);
    updateHorseCare(s, 10_000_000);
    expect(a.happiness).toBe(0);
    a.happiness = 2;
    tick(s, ctx(), 60_000);
    expect(a.happiness!).toBeLessThan(2);
  });
  it('carrot treat gives +0.5 heart on horses (capped), none on others', () => {
    const s = farm();
    s.storage.carrot = 2;
    const a = addHorse(s, 'h1', { happiness: 2.5 });
    expect(giveTreat(s, ctx(), 'h1')).toEqual({ ok: true });
    expect(a.happiness).toBe(3);
    const b = addHorse(s, 'h2', { happiness: 1 });
    giveTreat(s, ctx(), 'h2');
    expect(b.happiness).toBe(1.5);
  });
});

describe('hearts, price, rename', () => {
  it('heartsOf rounds up to 0.5 (a heart shows until it is fully gone), clamped 0..3', () => {
    expect(heartsOf({ happiness: 1.74 } as Animal)).toBe(2);
    expect(heartsOf({ happiness: 1.5 } as Animal)).toBe(1.5);
    expect(heartsOf({ happiness: 1.01 } as Animal)).toBe(1.5);
    expect(heartsOf({ happiness: 2.99917 } as Animal)).toBe(3);
    expect(heartsOf({ happiness: 3 } as Animal)).toBe(3);
    expect(heartsOf({ happiness: 0.0001 } as Animal)).toBe(0.5);
    expect(heartsOf({ happiness: 0 } as Animal)).toBe(0);
    expect(heartsOf({ happiness: 7 } as Animal)).toBe(3);
    expect(heartsOf({ happiness: -1 } as Animal)).toBe(0);
    expect(heartsOf({} as Animal)).toBe(0);
    // float noise just above a half step does not show an extra half heart
    expect(heartsOf({ happiness: 2 + 1e-12 } as Animal)).toBe(2);
  });
  it('brushed to 3 hearts still shows 3 hearts a second (and a few minutes) later', () => {
    const s = farm();
    const a = addHorse(s, 'h1', { happiness: 2 });
    brushHorse(s, ctx(), 'h1');
    tick(s, ctx(), 1000);
    expect(heartsOf(a)).toBe(3);
    updateHorseCare(s, 8 * 60_000);
    expect(heartsOf(a)).toBe(3);
    updateHorseCare(s, 2 * 60_000); // 10 min + 1 s: half a heart gone
    expect(heartsOf(a)).toBe(2.5);
  });
  it('sale price counts the shown full hearts: 3 shown hearts on a farm-born horse = +30% after decay', () => {
    const s = farm();
    const born = addHorse(s, 'f', { happiness: 3, bornOnFarm: true });
    updateHorseCare(s, 60_000);
    expect(heartsOf(born)).toBe(3);
    expect(horseSalePrice(born)).toBe(Math.round(BREEDS.pony.sale * 1.3));
    born.happiness = 2.2; // shows 2.5 -> 2 full hearts
    expect(horseSalePrice(born)).toBe(Math.round(BREEDS.pony.sale * 1.2));
  });
  it('sale price: bought = base, born on farm = +10% per full heart', () => {
    const s = farm();
    const bought = addHorse(s, 'b', { happiness: 3 });
    const born = addHorse(s, 'f', { happiness: 3, bornOnFarm: true });
    const half = addHorse(s, 'g', { happiness: 2.5, bornOnFarm: true });
    expect(horseSalePrice(bought)).toBe(BREEDS.pony.sale);
    expect(horseSalePrice(born)).toBe(Math.round(BREEDS.pony.sale * 1.3));
    expect(horseSalePrice(half)).toBe(Math.round(BREEDS.pony.sale * 1.2));
    const before = s.coins;
    sellHorse(s, ctx(), 'f');
    expect(s.coins - before).toBe(horseSalePrice(born));
  });
  it('renameHorse cleans the name; rejects non-horses', () => {
    const s = farm();
    const a = addHorse(s, 'h1');
    expect(renameHorse(s, ctx(), 'h1', '  Wicher ')).toEqual({ ok: true });
    expect(a.name).toBe('Wicher');
    renameHorse(s, ctx(), 'h1', '');
    expect(HORSE_NAMES).toContain(a.name);
    expectUnchanged(s, () => renameHorse(s, ctx(), 'zzz', 'X'), 'invalid');
  });
  it('a valid rename does not draw from the game rng; an empty one draws once', () => {
    const s = farm();
    addHorse(s, 'h1');
    let draws = 0;
    const c = { rng: { next: () => { draws++; return 0.5; } }, events: [] };
    renameHorse(s, c, 'h1', 'Burza');
    expect(draws).toBe(0);
    renameHorse(s, c, 'h1', '  ');
    expect(draws).toBe(1);
  });
});
