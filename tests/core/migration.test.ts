import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import {
  BACKUP_V1_KEY, BACKUP_V2_KEY, CORRUPT_KEY, deserialize, loadGame, migrate, peekVersion, SAVE_KEY, saveGame, serialize,
} from '../../src/core/save';
import { levelThreshold } from '../../src/core/economy';
import { HORSE_NAMES } from '../../src/core/config';
import { createInitialState } from '../../src/core/state';

/** The parent's real v1 save (2026-11-15). Never edit the fixture. */
const RAW = readFileSync(resolve(__dirname, '../fixtures/farma-kopia-2026-11-15.json'), 'utf8');
const V1 = JSON.parse(RAW);

function fakeStore(init: Record<string, string> = {}) {
  const data = { ...init };
  return {
    data,
    getItem: vi.fn((k: string) => (k in data ? data[k] : null)),
    setItem: vi.fn((k: string, v: string) => { data[k] = v; }),
  };
}

describe('v1 -> v2 -> v3 migration on the parent save', () => {
  const s = deserialize(RAW)!;

  it('deserializes to a v3 state with nothing existing changed', () => {
    expect(s).not.toBeNull();
    expect(s.version).toBe(3);
    expect(s.level).toBe(5);
    expect(s.xp).toBe(3487); // normalizeProgress runs in loadGame/importSave, not in deserialize
    expect(s.coins).toBe(11);
    expect(s.fields).toHaveLength(64);
    expect(s.buildings.map((b) => b.kind)).toEqual(['coop', 'coop', 'barn', 'stable']);
    expect(s.animals).toHaveLength(13);
    expect(s.storage.wheat).toBe(598);
  });

  it('keeps every v1 value as it was', () => {
    for (const k of Object.keys(V1)) {
      if (k === 'version' || k === 'storage' || k === 'freeSeeds' || k === 'animals') continue;
      expect((s as unknown as Record<string, unknown>)[k]).toEqual(V1[k]);
    }
    for (const [k, v] of Object.entries(V1.storage)) expect(s.storage[k as keyof typeof s.storage]).toBe(v);
    for (const [k, v] of Object.entries(V1.freeSeeds)) expect(s.freeSeeds[k as keyof typeof s.freeSeeds]).toBe(v);
    expect(s.buildings.every((b) => b.proc === undefined)).toBe(true); // no mill/dairy in v1
    // animals: every v1 key keeps its value; only horses gain the v3 keys
    V1.animals.forEach((a: Record<string, unknown>, i: number) => {
      const m = s.animals[i] as unknown as Record<string, unknown>;
      for (const [k, v] of Object.entries(a)) expect(m[k]).toEqual(v);
      if (a.species !== 'horse') expect(Object.keys(m).sort()).toEqual(Object.keys(a).sort());
    });
  });

  it('gives the horses the v3 defaults and the farm empty v3 collections', () => {
    const horses = s.animals.filter((a) => a.species === 'horse');
    expect(horses).toHaveLength(2);
    for (const h of horses) {
      expect(HORSE_NAMES).toContain(h.name);
      expect(h.happiness).toBe(2);
      expect(h.skill).toBe(0);
      expect(h.careAtMs).toEqual({ brush: 0, hooves: 0 });
      expect(h.trainAtMs).toBe(0);
      expect(h.outfit).toEqual({ blanket: null, saddle: null, ribbon: null, halter: null });
    }
    expect(s.rosettes).toEqual({ gold: 0, silver: 0, bronze: 0 });
    expect(s.trophies).toEqual([]);
    expect(s.ownedGear).toEqual([]);
    expect(s.competition).toBeNull();
  });

  it('migrated horse names are deterministic', () => {
    const again = deserialize(RAW)!;
    expect(again.animals.map((a) => a.name)).toEqual(s.animals.map((a) => a.name));
  });

  it('the migrated save round-trips as v3', () => {
    expect(deserialize(serialize(s))).toEqual(s);
  });

  it('adds the new keys with defaults', () => {
    expect(s.storage.wool).toBe(0);
    expect(s.storage.cheese).toBe(0);
    expect(s.storage.flour).toBe(0);
    expect(s.storage.potato).toBe(0);
    expect(s.storage.sunflower).toBe(0);
    expect(s.storage.strawberry).toBe(0);
    expect(s.freeSeeds.potato).toBe(0);
    expect(s.freeSeeds.sunflower).toBe(0);
    expect(s.freeSeeds.strawberry).toBe(0);
    expect(s.hasHarvester).toBe(false);
    expect(s.orders).toEqual([]);
    expect(s.ordersAtMs).toBe(0);
  });

  it('loadGame: same level, xp normalized, not read-only, raw v1 text kept as v1 and v2 backups', () => {
    const st = fakeStore({ [SAVE_KEY]: RAW });
    const r = loadGame(st, 1);
    expect(r.readOnly).toBe(false);
    expect(r.state.version).toBe(3);
    expect(r.state.level).toBe(5);
    expect(r.state.coins).toBe(11);
    expect(r.state.fields).toHaveLength(64);
    expect(r.state.animals).toHaveLength(13);
    expect(r.state.rosettes).toEqual({ gold: 0, silver: 0, bronze: 0 });
    for (const [k, v] of Object.entries(V1.storage)) expect(r.state.storage[k as keyof typeof r.state.storage]).toBe(v);
    expect(r.state.xp).toBe(3575);
    expect(st.data[BACKUP_V1_KEY]).toBe(RAW);
    expect(st.data[BACKUP_V2_KEY]).toBe(RAW);
    expect(st.data[SAVE_KEY]).toBe(RAW); // loading itself never rewrites the save
    expect(st.data[CORRUPT_KEY]).toBeUndefined();
  });

  it('a second loadGame does not overwrite the backup', () => {
    const st = fakeStore({ [SAVE_KEY]: RAW, [BACKUP_V1_KEY]: 'older backup' });
    loadGame(st, 1);
    expect(st.data[BACKUP_V1_KEY]).toBe('older backup');
    const st2 = fakeStore({ [SAVE_KEY]: RAW });
    loadGame(st2, 1);
    loadGame(st2, 1);
    expect(st2.setItem.mock.calls.filter(([k]) => k === BACKUP_V1_KEY)).toHaveLength(1);
    expect(st2.setItem.mock.calls.filter(([k]) => k === BACKUP_V2_KEY)).toHaveLength(1);
  });

  it('a second loadGame does not overwrite the v2 backup', () => {
    const st = fakeStore({ [SAVE_KEY]: RAW, [BACKUP_V2_KEY]: 'older backup' });
    loadGame(st, 1);
    expect(st.data[BACKUP_V2_KEY]).toBe('older backup');
  });

  it('migrate does not touch a v3 object and fills only missing keys', () => {
    const v3 = { version: 3, foo: 1 };
    expect(migrate(v3)).toEqual(v3);
    const m = migrate(JSON.parse(RAW));
    expect(m.version).toBe(3);
    expect((m.storage as Record<string, number>).wheat).toBe(598);
  });

  it('migrate gives mill/dairy without proc an empty proc', () => {
    const o = JSON.parse(RAW);
    o.buildings.push({ id: 'b99', kind: 'mill', x: 0, y: 12, upgraded: false, trough: 0 });
    const m = migrate(o);
    expect((m.buildings as { proc?: unknown }[]).at(-1)!.proc).toEqual({ queued: 0, progressMs: 0, ready: 0 });
    expect((m.buildings as { proc?: unknown }[])[0].proc).toBeUndefined();
  });

  it('a v1 save missing an old v1 key is still rejected (strict as in v1)', () => {
    const o = JSON.parse(RAW);
    delete o.storage.carrot;
    expect(deserialize(JSON.stringify(o))).toBeNull();
  });

  it('peekVersion', () => {
    expect(peekVersion(RAW)).toBe(1);
    expect(peekVersion('{"version":3}')).toBe(3);
    expect(peekVersion('{"version":4}')).toBe(4);
    expect(peekVersion('{oops')).toBeNull();
    expect(peekVersion('[1]')).toBeNull();
    expect(peekVersion('{"version":"2"}')).toBeNull();
  });
});

describe('level thresholds 1-10 unchanged from v1', () => {
  it('matches the v1 table', () => {
    const t = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(levelThreshold);
    expect(t).toEqual([0, 150, 672, 1756, 3575, 6293, 10067, 15047, 21381, 29210]);
  });
});

describe('level thresholds 11-15 unchanged from v2', () => {
  it('matches the v2 table', () => {
    expect([11, 12, 13, 14, 15].map(levelThreshold)).toEqual([33942, 39560, 46130, 53719, 62390]);
  });
});

/** A v2-shaped save (what the v2 game writes): two horses, a mill with work in progress, an order. */
function v2Save(): Record<string, any> {
  const s = createInitialState(1) as unknown as Record<string, any>;
  for (const k of ['rosettes', 'trophies', 'ownedGear', 'competition']) delete s[k];
  s.version = 2;
  s.level = 12; s.xp = 40000; s.coins = 1234; s.timeMs = 5_000_000;
  s.storage.wheat = 40; s.storage.flour = 3;
  s.buildings.push({ id: 'b10', kind: 'stable', x: 4, y: 4, upgraded: true, trough: 7 });
  s.buildings.push({ id: 'b11', kind: 'mill', x: 8, y: 4, upgraded: false, trough: 0,
    proc: { queued: 2, progressMs: 1500, ready: 1 } });
  s.buildings.push({ id: 'b12', kind: 'coop', x: 4, y: 8, upgraded: false, trough: 2 });
  s.animals.push({ id: 'a13', species: 'horse', breed: 'pony', buildingId: 'b10', youngMsLeft: 0, sick: false,
    cycleMs: 400, productReady: false, treat: true, bornOnFarm: false });
  s.animals.push({ id: 'a14', species: 'horse', breed: 'arabian', buildingId: 'b10', youngMsLeft: 1000, sick: true,
    cycleMs: -1, productReady: false, treat: false, bornOnFarm: true });
  s.animals.push({ id: 'a15', species: 'chicken', breed: null, buildingId: 'b12', youngMsLeft: 0, sick: false,
    cycleMs: 10, productReady: true, treat: false, bornOnFarm: false });
  s.ownedBreeds = ['pony', 'arabian'];
  s.hasTractor = true; s.hasHarvester = false;
  s.orders = [{ id: 'o16', items: { wheat: 5, flour: 1 }, coins: 50, xp: 12 }];
  s.ordersAtMs = 99_000;
  s.nextId = 17;
  return s;
}

describe('v2 -> v3 migration', () => {
  const RAW2 = JSON.stringify(v2Save());
  const V2 = JSON.parse(RAW2);

  it('keeps every v2 value and adds the v3 defaults', () => {
    const s = deserialize(RAW2)!;
    expect(s).not.toBeNull();
    expect(s.version).toBe(3);
    for (const k of Object.keys(V2)) {
      if (k === 'version' || k === 'animals') continue;
      expect((s as unknown as Record<string, unknown>)[k]).toEqual(V2[k]);
    }
    V2.animals.forEach((a: Record<string, unknown>, i: number) => {
      const m = s.animals[i] as unknown as Record<string, unknown>;
      for (const [k, v] of Object.entries(a)) expect(m[k]).toEqual(v);
    });
    const horses = s.animals.filter((a) => a.species === 'horse');
    expect(horses).toHaveLength(2);
    for (const h of horses) {
      expect(HORSE_NAMES).toContain(h.name);
      expect(h.happiness).toBe(2);
      expect(h.skill).toBe(0);
      expect(h.outfit).toEqual({ blanket: null, saddle: null, ribbon: null, halter: null });
    }
    const chicken = s.animals.find((a) => a.species === 'chicken')!;
    expect(chicken.name).toBeUndefined();
    expect(chicken.outfit).toBeUndefined();
    expect(s.rosettes).toEqual({ gold: 0, silver: 0, bronze: 0 });
    expect(s.trophies).toEqual([]);
    expect(s.ownedGear).toEqual([]);
    expect(s.competition).toBeNull();
  });

  it('loadGame: level kept, v2 text backed up once under BACKUP_V2_KEY, no v1 backup, save not rewritten', () => {
    const st = fakeStore({ [SAVE_KEY]: RAW2 });
    const r = loadGame(st, 1);
    expect(r.readOnly).toBe(false);
    expect(r.state.level).toBe(12);
    expect(r.state.version).toBe(3);
    expect(st.data[BACKUP_V2_KEY]).toBe(RAW2);
    expect(st.data[BACKUP_V1_KEY]).toBeUndefined();
    expect(st.data[SAVE_KEY]).toBe(RAW2);
    loadGame(st, 1);
    expect(st.setItem.mock.calls.filter(([k]) => k === BACKUP_V2_KEY)).toHaveLength(1);
    const st2 = fakeStore({ [SAVE_KEY]: RAW2, [BACKUP_V2_KEY]: 'older' });
    loadGame(st2, 1);
    expect(st2.data[BACKUP_V2_KEY]).toBe('older');
  });

  it('loadGame on a v3 save writes no backup', () => {
    const st = fakeStore();
    saveGame(st, createInitialState(1));
    st.setItem.mockClear();
    loadGame(st, 1);
    expect(st.setItem).not.toHaveBeenCalled();
  });

  it('a v2 horse missing its breed is still rejected', () => {
    const o = v2Save();
    o.animals[0].breed = null;
    expect(deserialize(JSON.stringify(o))).toBeNull();
  });
});

describe('newer save (v4)', () => {
  it('is read-only and nothing is written', () => {
    const raw = JSON.stringify({ ...createInitialState(1), version: 4, coins: 777 });
    const st = fakeStore({ [SAVE_KEY]: raw });
    const r = loadGame(st, 1);
    expect(r.readOnly).toBe(true);
    expect(r.state).toEqual(createInitialState(1));
    expect(st.setItem).not.toHaveBeenCalled();
    expect(deserialize(raw)).toBeNull();
  });
});
