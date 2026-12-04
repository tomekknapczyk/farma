import { describe, it, expect, vi } from 'vitest';
import { serialize, deserialize, loadGame, saveGame, exportFileName, SAVE_KEY, CORRUPT_KEY } from '../../src/core/save';
import { createInitialState } from '../../src/core/state';
import { tick } from '../../src/core/tick';
import { ctx } from '../../src/core/testutil';
import type { GameState } from '../../src/core/types';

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
    expect(deserialize(JSON.stringify({ ...createInitialState(1), version: 3 }))).toBeNull();
    expect(deserialize(JSON.stringify({ ...createInitialState(1), version: '2' }))).toBeNull();
  });
  it('v2 round-trip keeps version 2 and the v2 fields', () => {
    const s = createInitialState(1);
    s.hasHarvester = true; s.ordersAtMs = 1234;
    s.orders = [{ id: 'o1', items: { wheat: 5, wool: 2 }, coins: 99, xp: 12 }];
    s.buildings.push({ id: 'b9', kind: 'mill', x: 8, y: 8, upgraded: false, trough: 0,
      proc: { queued: 2, progressMs: 500, ready: 1 } });
    const r = deserialize(serialize(s));
    expect(r).toEqual(s);
    expect(r!.version).toBe(2);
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
  it('loadGame on a newer version (3): read-only fresh farm, writes nothing at all', () => {
    const raw = JSON.stringify({ ...createInitialState(1), version: 3, coins: 777, futureField: { x: 1 } });
    const st = fakeStore({ [SAVE_KEY]: raw });
    const r = loadGame(st, 1);
    expect(r.readOnly).toBe(true);
    expect(r.state).toEqual(createInitialState(1));
    expect(st.data[CORRUPT_KEY]).toBeUndefined();
    expect(st.data[SAVE_KEY]).toBe(raw);
    expect(st.setItem).not.toHaveBeenCalled();
  });
  it('loadGame on a v2 save writes no backup', () => {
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
});

/** A valid state with one of everything, so each check below breaks exactly one thing. */
function richState(): GameState {
  const s = createInitialState(1);
  s.fields[0].crop = 'wheat';
  s.buildings.push({ id: 'b9', kind: 'stable', x: 4, y: 4, upgraded: false, trough: 3 });
  s.buildings.push({ id: 'b10', kind: 'coop', x: 4, y: 6, upgraded: true, trough: 0 });
  s.animals.push({ id: 'a11', species: 'horse', breed: 'pony', buildingId: 'b9', youngMsLeft: 0, sick: false,
    cycleMs: -1, productReady: false, treat: false, bornOnFarm: false });
  s.animals.push({ id: 'a12', species: 'chicken', breed: null, buildingId: 'b10', youngMsLeft: 0, sick: false,
    cycleMs: 100, productReady: true, treat: false, bornOnFarm: true });
  s.buildings.push({ id: 'b13', kind: 'dairy', x: 8, y: 4, upgraded: false, trough: 0,
    proc: { queued: 1, progressMs: 10, ready: 2 } });
  s.ownedBreeds = ['pony'];
  s.orders = [{ id: 'o14', items: { cheese: 2, potato: 5 }, coins: 300, xp: 20 }];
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
    ['duplicate ids', (o: any) => { o.buildings[1].id = o.buildings[0].id; o.animals[1].buildingId = o.buildings[0].id; }],
  ])('rejects %s', (_name, fn) => {
    expect(deserialize(broken(fn))).toBeNull();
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
