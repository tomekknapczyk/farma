import { describe, it, expect, vi } from 'vitest';
import { serialize, deserialize, loadGame, saveGame, exportFileName, SAVE_KEY, CORRUPT_KEY, SAVE_VERSION, storedSaveIsNewer } from '../../src/core/save';
import { createInitialState } from '../../src/core/state';
import { tick } from '../../src/core/tick';
import { ctx } from '../../src/core/testutil';
import type { GameState } from '../../src/core/types';
import { GEAR, GEAR_SLOTS, HORSE_NAMES, HORSE_NAME_MAX } from '../../src/core/config';
import { buyHorse } from '../../src/core/horses';
import { buildBuilding } from '../../src/core/animals';
import { defaultHorseName, nameChars } from '../../src/core/state';

function fakeStore(init: Record<string, string> = {}) {
  const data = { ...init };
  return {
    data,
    getItem: vi.fn((k: string) => (k in data ? data[k] : null)),
    setItem: vi.fn((k: string, v: string) => { data[k] = v; }),
  };
}

describe('save', () => {
  it('round-trips', () => {
    const s = createInitialState(1);
    s.coins = 123; s.xp = 7;
    expect(deserialize(serialize(s))).toEqual(s);
  });
  it('rejects bad JSON', () => { expect(deserialize('{')).toBeNull(); });
  it('rejects wrong version', () => {
    expect(deserialize(JSON.stringify({ ...createInitialState(1), version: 0 }))).toBeNull();
    expect(deserialize(JSON.stringify({ ...createInitialState(1), version: 6 }))).toBeNull();
    expect(deserialize(JSON.stringify({ ...createInitialState(1), version: '5' }))).toBeNull();
  });
  it('v5 round-trip keeps version 5 and the v2 + v3 fields', () => {
    const s = createInitialState(1);
    s.hasHarvester = true; s.ordersAtMs = 1234;
    s.orders = [{ id: 'o1', items: { wheat: 5, wool: 2 }, coins: 99, xp: 12 }];
    s.buildings.push({ id: 'b9', kind: 'mill', x: 8, y: 8, upgraded: false, trough: 0,
      proc: { queued: 2, progressMs: 500, ready: 1 } });
    s.rosettes = { gold: 1, silver: 2, bronze: 0 };
    s.trophies = [{ id: 't1', year: 1, season: 'spring', place: 2, horseName: 'Iskra' }];
    s.ownedGear = ['saddle-red', 'blanket-gold'];
    s.competition = { year: 1, season: 'summer', done: false };
    const r = deserialize(serialize(s));
    expect(r).toEqual(s);
    expect(r!.version).toBe(5);
    expect(SAVE_VERSION).toBe(5);
  });
  it('rejects wrong parcels length', () => {
    const s = { ...createInitialState(1), parcels: [true, false, false] };
    expect(deserialize(JSON.stringify(s))).toBeNull();
  });
  it('rejects negative coins and missing storage keys', () => {
    expect(deserialize(JSON.stringify({ ...createInitialState(1), coins: -1 }))).toBeNull();
    const s = createInitialState(1);
    const bad = { ...s, storage: { wheat: 1 } };
    expect(deserialize(JSON.stringify(bad))).toBeNull();
  });
  it('loadGame with no save returns new state', () => {
    const st = fakeStore();
    expect(loadGame(st, 1)).toEqual({ state: createInitialState(1), readOnly: false });
  });
  it('loadGame with corrupt entry keeps raw text and returns new state', () => {
    const st = fakeStore({ [SAVE_KEY]: '{oops' });
    const r = loadGame(st, 1);
    expect(r.state.coins).toBe(50);
    expect(r.readOnly).toBe(false);
    expect(st.data[CORRUPT_KEY]).toBe('{oops');
  });
  it('saveGame then loadGame restores', () => {
    const st = fakeStore();
    const s = createInitialState(1); s.coins = 999;
    saveGame(st, s);
    expect(loadGame(st, 1).state.coins).toBe(999);
  });
  it('bad import does not touch the store', () => {
    const st = fakeStore();
    expect(deserialize('not json')).toBeNull();
    expect(st.setItem).not.toHaveBeenCalled();
  });
  it('loadGame normalizes xp that is behind the stored level (curve changed)', () => {
    const st = fakeStore();
    const s = createInitialState(1); s.level = 5; s.xp = 3487;
    saveGame(st, s);
    const l = loadGame(st, 1).state;
    expect(l.level).toBe(5);
    expect(l.xp).toBe(3575);
  });
  it('loadGame on a newer version (6): read-only fresh farm, writes nothing at all', () => {
    const raw = JSON.stringify({ ...createInitialState(1), version: 6, coins: 777, futureField: { x: 1 } });
    const st = fakeStore({ [SAVE_KEY]: raw });
    const r = loadGame(st, 1);
    expect(r.readOnly).toBe(true);
    expect(r.state).toEqual(createInitialState(1));
    expect(st.data[CORRUPT_KEY]).toBeUndefined();
    expect(st.data[SAVE_KEY]).toBe(raw);
    expect(st.setItem).not.toHaveBeenCalled();
  });
  it('loadGame on a v5 save writes no backup', () => {
    const st = fakeStore();
    saveGame(st, createInitialState(1));
    st.setItem.mockClear();
    expect(loadGame(st, 1).readOnly).toBe(false);
    expect(st.setItem).not.toHaveBeenCalled();
  });
  it('exportFileName', () => {
    expect(exportFileName(new Date('2026-11-15'))).toBe('farma-kopia-2026-11-15.json');
  });
});

describe('save with failing store', () => {
  const bad = {
    getItem: () => { throw new Error('denied'); },
    setItem: () => { throw new Error('quota'); },
  };
  it('saveGame returns false and does not throw', () => {
    expect(saveGame(bad, createInitialState(1))).toBe(false);
  });
  it('saveGame returns true on success', () => {
    expect(saveGame(fakeStore(), createInitialState(1))).toBe(true);
  });
  it('loadGame falls back to a fresh state when getItem throws', () => {
    expect(loadGame(bad, 1).state.coins).toBe(50);
  });
  it('storedSaveIsNewer: only a stored save with a higher version', () => {
    expect(storedSaveIsNewer(fakeStore())).toBe(false);
    expect(storedSaveIsNewer(bad)).toBe(false);
    expect(storedSaveIsNewer(fakeStore({ [SAVE_KEY]: '{oops' }))).toBe(false);
    expect(storedSaveIsNewer(fakeStore({ [SAVE_KEY]: serialize(createInitialState(1)) }))).toBe(false);
    expect(storedSaveIsNewer(fakeStore({ [SAVE_KEY]: JSON.stringify({ version: SAVE_VERSION + 1 }) }))).toBe(true);
  });
});

/** A valid state with one of everything, so each check below breaks exactly one thing. */
function richState(): GameState {
  const s = createInitialState(1);
  s.fields[0].crop = 'wheat';
  s.buildings.push({ id: 'b9', kind: 'stable', x: 4, y: 4, upgraded: false, trough: 3 });
  s.buildings.push({ id: 'b10', kind: 'coop', x: 4, y: 6, upgraded: true, trough: 0 });
  s.animals.push({ id: 'a11', species: 'horse', breed: 'pony', buildingId: 'b9', youngMsLeft: 0, sick: false,
    cycleMs: -1, productReady: false, treat: false, bornOnFarm: false, name: 'Iskra', happiness: 2.5, skill: 12,
    careAtMs: { brush: 100, hooves: 0 }, trainAtMs: 5, outfit: { blanket: 'blanket-red', saddle: null, ribbon: null, halter: null } });
  s.animals.push({ id: 'a12', species: 'chicken', breed: null, buildingId: 'b10', youngMsLeft: 0, sick: false,
    cycleMs: 100, productReady: true, treat: false, bornOnFarm: true });
  s.buildings.push({ id: 'b13', kind: 'dairy', x: 8, y: 4, upgraded: false, trough: 0,
    proc: { queued: 1, progressMs: 10, ready: 2 } });
  s.ownedBreeds = ['pony'];
  s.orders = [{ id: 'o14', items: { cheese: 2, potato: 5 }, coins: 300, xp: 20 }];
  s.rosettes = { gold: 1, silver: 0, bronze: 3 };
  s.trophies = [{ id: 't15', year: 1, season: 'autumn', place: 1, horseName: 'Iskra' }];
  s.ownedGear = ['blanket-red', 'ribbon-pink'];
  s.competition = { year: 1, season: 'autumn', done: true };
  s.buildings.push({ id: 'b16', kind: 'arena', x: 10, y: 4, upgraded: false, trough: 0 });
  return s;
}
const broken = (fn: (o: any) => void): string => {
  const o = JSON.parse(serialize(richState()));
  fn(o);
  return JSON.stringify(o);
};

describe('deserialize: enum and reference checks', () => {
  it('accepts the rich valid state', () => {
    expect(deserialize(serialize(richState()))).toEqual(richState());
  });
  it('a repaired horse leaves the other animals untouched', () => {
    const r = deserialize(broken((o) => { o.animals[0].name = 7; }))!;
    expect(r.animals[1]).toEqual(richState().animals[1]);
  });
  it('accepts a horse name with surrounding spaces when the trimmed name fits', () => {
    expect(deserialize(broken((o) => { o.animals[0].name = '  Kasztanka  '; }))).not.toBeNull();
  });
  it('accepts competition null and a horse with 0 or 3 hearts', () => {
    expect(deserialize(broken((o) => { o.competition = null; o.animals[0].happiness = 3; }))).not.toBeNull();
    expect(deserialize(broken((o) => { o.animals[0].happiness = 0; }))).not.toBeNull();
  });
  it.each([
    ['unknown crop', (o: any) => { o.fields[0].crop = 'banana'; }],
    ['non-finite field growth', (o: any) => { o.fields[0].growthMs = 'x'; }],
    ['field coordinates not numbers', (o: any) => { o.fields[0].x = null; }],
    ['field watered not boolean', (o: any) => { o.fields[0].watered = 1; }],
    ['field id missing', (o: any) => { delete o.fields[0].id; }],
    ['unknown building kind', (o: any) => { o.buildings[0].kind = 'castle'; }],
    ['building trough not a number', (o: any) => { o.buildings[0].trough = null; }],
    ['building upgraded not boolean', (o: any) => { o.buildings[0].upgraded = 'yes'; }],
    ['unknown species', (o: any) => { o.animals[1].species = 'dragon'; }],
    ['unknown breed', (o: any) => { o.animals[0].breed = 'zebra'; }],
    ['horse without a breed', (o: any) => { o.animals[0].breed = null; }],
    ['animal in a missing building', (o: any) => { o.animals[1].buildingId = 'b99'; }],
    ['animal cycle not a number', (o: any) => { o.animals[1].cycleMs = 'soon'; }],
    ['animal flags not boolean', (o: any) => { o.animals[1].productReady = 'no'; }],
    ['unknown weather', (o: any) => { o.weather.kind = 'tornado'; }],
    ['unknown lastSeason', (o: any) => { o.lastSeason = 'monsoon'; }],
    ['unknown owned breed', (o: any) => { o.ownedBreeds = ['zebra']; }],
    ['non-finite storage (null from Infinity)', (o: any) => { o.storage.egg = null; }],
    ['level out of range', (o: any) => { o.level = 0; }],
    ['mill without proc', (o: any) => { o.buildings.push({ id: 'b20', kind: 'mill', x: 8, y: 8, upgraded: false, trough: 0 }); }],
    ['dairy with negative proc', (o: any) => { o.buildings.push({ id: 'b20', kind: 'dairy', x: 8, y: 8, upgraded: false, trough: 0, proc: { queued: -1, progressMs: 0, ready: 0 } }); }],
    ['proc value not a number', (o: any) => { o.buildings.push({ id: 'b20', kind: 'mill', x: 8, y: 8, upgraded: false, trough: 0, proc: { queued: 0, progressMs: 'x', ready: 0 } }); }],
    ['order with quantity 0', (o: any) => { o.orders = [{ id: 'o1', items: { wheat: 0 }, coins: 10, xp: 10 }]; }],
    ['order with unknown item', (o: any) => { o.orders = [{ id: 'o1', items: { banana: 3 }, coins: 10, xp: 10 }]; }],
    ['order without id', (o: any) => { o.orders = [{ items: { wheat: 3 }, coins: 10, xp: 10 }]; }],
    ['order coins not a number', (o: any) => { o.orders = [{ id: 'o1', items: { wheat: 3 }, coins: null, xp: 10 }]; }],
    ['order with no items', (o: any) => { o.orders = [{ id: 'o1', items: {}, coins: 10, xp: 10 }]; }],
    ['order with negative coins', (o: any) => { o.orders = [{ id: 'o1', items: { wheat: 3 }, coins: -1, xp: 10 }]; }],
    ['order with negative xp', (o: any) => { o.orders = [{ id: 'o1', items: { wheat: 3 }, coins: 10, xp: -5 }]; }],
    ['orders not an array', (o: any) => { o.orders = {}; }],
    ['v2 save missing hasHarvester', (o: any) => { delete o.hasHarvester; }],
    ['hasHarvester not boolean', (o: any) => { o.hasHarvester = 1; }],
    ['ordersAtMs not a number', (o: any) => { o.ordersAtMs = null; }],
    ['v2 save missing a v2 storage key', (o: any) => { delete o.storage.wool; }],
    ['v2 save missing a v2 free seed key', (o: any) => { delete o.freeSeeds.potato; }],
    ['level above MAX_LEVEL', (o: any) => { o.level = 16; }],
    ['negative skill', (o: any) => { o.animals[0].skill = -1; }],
    ['careAtMs missing a key', (o: any) => { o.animals[0].careAtMs = { brush: 0 }; }],
    ['trainAtMs not a number', (o: any) => { o.animals[0].trainAtMs = null; }],
    ['rosettes missing', (o: any) => { delete o.rosettes; }],
    ['negative rosettes', (o: any) => { o.rosettes.gold = -1; }],
    ['trophies not an array', (o: any) => { o.trophies = null; }],
    ['trophy place 0', (o: any) => { o.trophies[0].place = 0; }],
    ['trophy with unknown season', (o: any) => { o.trophies[0].season = 'monsoon'; }],
    ['ownedGear missing', (o: any) => { delete o.ownedGear; }],
    ['competition with unknown season', (o: any) => { o.competition.season = 'monsoon'; }],
    ['competition done not boolean', (o: any) => { o.competition.done = 'yes'; }],
    ['competition missing', (o: any) => { delete o.competition; }],
    ['duplicate ids', (o: any) => { o.buildings[1].id = o.buildings[0].id; o.animals[1].buildingId = o.buildings[0].id; }],
  ])('rejects %s', (_name, fn) => {
    expect(deserialize(broken(fn))).toBeNull();
  });
});

describe('cosmetic horse fields are repaired, never discard the farm', () => {
  const horse = (fn: (o: any) => void) => {
    const r = deserialize(broken(fn));
    expect(r).not.toBeNull();
    return r!.animals[0];
  };
  it('an emoji-family name of 12 graphemes / 30 code points loads unchanged', () => {
    const fam = '👨‍👩‍👧‍👦'; // 1 grapheme, 7 code points
    const n12 = 'Iskra' + fam.repeat(3) + 'Abxy'; // 5 + 3 + 4 graphemes; 5 + 21 + 4 code points
    expect(nameChars(n12)).toHaveLength(12);
    expect([...n12].length).toBe(30);
    expect(horse((o) => { o.animals[0].name = n12; }).name).toBe(n12);
  });
  it('a name of 100 code points loads cut to 64 (never splitting a surrogate pair)', () => {
    expect(horse((o) => { o.animals[0].name = 'a'.repeat(100); }).name).toBe('a'.repeat(64));
    const r = horse((o) => { o.animals[0].name = '🐴'.repeat(100); }).name!;
    expect([...r]).toHaveLength(64);
    expect(r).toBe('🐴'.repeat(64));
  });
  it('a name over 12 characters but within 64 is kept', () => {
    expect(horse((o) => { o.animals[0].name = 'Bardzo długie imię'; }).name).toBe('Bardzo długie imię');
  });
  it('missing, blank or non-string name -> default name for the id', () => {
    for (const fn of [(o: any) => { delete o.animals[0].name; }, (o: any) => { o.animals[0].name = '   '; },
      (o: any) => { o.animals[0].name = 7; }, (o: any) => { o.animals[0].name = null; }]) {
      expect(horse(fn).name).toBe(defaultHorseName('a11'));
    }
  });
  it('happiness clamped to 0..3, missing or non-finite -> 2', () => {
    expect(horse((o) => { o.animals[0].happiness = 3.5; }).happiness).toBe(3);
    expect(horse((o) => { o.animals[0].happiness = -0.5; }).happiness).toBe(0);
    expect(horse((o) => { delete o.animals[0].happiness; }).happiness).toBe(2);
    expect(horse((o) => { o.animals[0].happiness = null; }).happiness).toBe(2); // Infinity serializes as null
    expect(horse((o) => { o.animals[0].happiness = 'x'; }).happiness).toBe(2);
  });
  it('outfit: wrong-slot or unknown gear -> that slot null; missing slot or outfit -> null slots', () => {
    const full = { blanket: null, saddle: null, ribbon: null, halter: null };
    expect(horse((o) => { o.animals[0].outfit.blanket = 'saddle-red'; }).outfit).toEqual(full);
    expect(horse((o) => { o.animals[0].outfit.ribbon = 'ribbon-plaid'; }).outfit)
      .toEqual({ ...full, blanket: 'blanket-red' });
    expect(horse((o) => { delete o.animals[0].outfit.halter; }).outfit).toEqual({ ...full, blanket: 'blanket-red' });
    expect(horse((o) => { delete o.animals[0].outfit; }).outfit).toEqual(full);
    expect(horse((o) => { o.animals[0].outfit = 'pretty'; }).outfit).toEqual(full);
  });
  it('the rest of the farm is unchanged by a repair', () => {
    const r = deserialize(broken((o) => { o.animals[0].name = 7; o.animals[0].outfit.saddle = 'x'; }))!;
    const want = richState();
    want.animals[0].name = defaultHorseName('a11');
    expect(r).toEqual(want);
  });
  it('unknown gear ids are dropped from ownedGear, the rest kept, the farm loads', () => {
    const r = deserialize(broken((o) => { o.ownedGear = ['crown-gold', 'blanket-red', 7, null, 'ribbon-pink']; }))!;
    expect(r).not.toBeNull();
    expect(r.ownedGear).toEqual(['blanket-red', 'ribbon-pink']);
    expect({ ...r, ownedGear: richState().ownedGear }).toEqual(richState());
  });
  it('a trophy horse name that is not a string becomes ?, a long one is capped at 64 code points', () => {
    for (const fn of [(o: any) => { delete o.trophies[0].horseName; }, (o: any) => { o.trophies[0].horseName = 5; }]) {
      const r = deserialize(broken(fn))!;
      expect(r).not.toBeNull();
      expect(r.trophies[0]).toEqual({ ...richState().trophies[0], horseName: '?' });
    }
    expect(deserialize(broken((o) => { o.trophies[0].horseName = '🐴'.repeat(100); }))!.trophies[0].horseName)
      .toBe('🐴'.repeat(64));
  });
  it('trophies with structurally bad year/season/place are still rejected', () => {
    expect(deserialize(broken((o) => { o.trophies[0].year = 'x'; }))).toBeNull();
    expect(deserialize(broken((o) => { o.trophies[0].season = 'monsoon'; }))).toBeNull();
    expect(deserialize(broken((o) => { o.trophies[0].place = 0; }))).toBeNull();
    expect(deserialize(broken((o) => { o.ownedGear = 'all'; }))).toBeNull();
  });
  it('still rejects structural horse corruption', () => {
    expect(deserialize(broken((o) => { o.animals[0].skill = -1; }))).toBeNull();
    expect(deserialize(broken((o) => { delete o.animals[0].careAtMs; }))).toBeNull();
    expect(deserialize(broken((o) => { delete o.animals[0].id; }))).toBeNull();
    expect(deserialize(broken((o) => { o.animals[0] = 'horse'; }))).toBeNull();
  });
});

describe('orders produced by play still validate', () => {
  it('a level-15 farm ticked through all four seasons keeps a loadable save', () => {
    const s = createInitialState(1);
    s.level = 15;
    s.storage.wheat = 3; // keeps something eligible in winter too
    const c = ctx([0.1, 0.5, 0.9, 0.3, 0.7]);
    let seen = 0;
    for (let t = 0; t < 4 * 3_900_000; t += 1000) {
      tick(s, c, 1000);
      if (s.orders.length === 3) { s.orders.splice(0, 1); seen++; } // keep the board refilling
      if (t % 600_000 === 0) expect(deserialize(serialize(s))).not.toBeNull();
    }
    expect(seen).toBeGreaterThan(10);
    expect(deserialize(serialize(s))).toEqual(s);
  });
});

describe('v3 data', () => {
  it('GEAR: 4 slots x at least 6 colours, hex colours, coins or rosettes, ids match the slot', () => {
    for (const slot of GEAR_SLOTS) {
      const items = Object.entries(GEAR).filter(([, g]) => g.slot === slot);
      expect(items.length).toBeGreaterThanOrEqual(6);
      expect(items.some(([, g]) => g.rosettes !== undefined)).toBe(true);
      for (const [id, g] of items) {
        expect(id.startsWith(`${slot}-`)).toBe(true);
        expect(g.color).toMatch(/^#[0-9a-f]{6}$/);
        expect((g.coins !== undefined) !== (g.rosettes !== undefined)).toBe(true);
      }
    }
  });
  it('HORSE_NAMES: at least 30 unique names, each 1-12 characters', () => {
    expect(HORSE_NAMES.length).toBeGreaterThanOrEqual(30);
    expect(new Set(HORSE_NAMES).size).toBe(HORSE_NAMES.length);
    for (const n of HORSE_NAMES) expect(nameChars(n).length).toBeLessThanOrEqual(HORSE_NAME_MAX);
  });
  it('defaultHorseName is stable and from the list', () => {
    expect(defaultHorseName('a78')).toBe(defaultHorseName('a78'));
    expect(HORSE_NAMES).toContain(defaultHorseName('a78'));
  });
  it('nameChars counts an emoji as one character', () => {
    expect(nameChars('Iskra🐴')).toHaveLength(6);
  });
  it('a horse bought in play and an arena keep the save loadable', () => {
    const s = createInitialState(1);
    s.level = 5; s.coins = 5000; s.parcels.fill(true);
    expect(buildBuilding(s, ctx(), 'stable', 0, 0).ok).toBe(true);
    expect(buildBuilding(s, ctx(), 'arena', 8, 0).ok).toBe(true);
    expect(buyHorse(s, ctx(), 'pony', s.buildings[0].id).ok).toBe(true);
    expect(deserialize(serialize(s))).toEqual(s);
  });
  it('a foal born in play keeps the save loadable', () => {
    const s = createInitialState(1);
    s.level = 5; s.coins = 5000; s.parcels.fill(true);
    buildBuilding(s, ctx(), 'stable', 0, 0);
    const b = s.buildings[0];
    buyHorse(s, ctx(), 'pony', b.id); buyHorse(s, ctx(), 'pony', b.id);
    b.trough = 10;
    const c = ctx([0.5, 0.0]); // not sick, birth succeeds
    for (let t = 0; t < 400_000 && s.animals.length < 3; t += 1000) tick(s, c, 1000);
    expect(s.animals.length).toBe(3);
    expect(s.animals[2].bornOnFarm).toBe(true);
    expect(deserialize(serialize(s))).toEqual(s);
  });
});
