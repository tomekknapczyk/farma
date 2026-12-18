import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import {
  BACKUP_V1_KEY, BACKUP_V2_KEY, BACKUP_V3_KEY, BACKUP_V4_KEY, CORRUPT_KEY, deserialize, loadGame, migrate, peekVersion, SAVE_KEY, saveGame, serialize,
} from '../../src/core/save';
import { levelThreshold } from '../../src/core/economy';
import { HORSE_NAMES, WORKER_NAMES } from '../../src/core/config';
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

describe('v1 -> v2 -> v3 -> v4 -> v5 migration on the parent save', () => {
  const s = deserialize(RAW)!;

  it('deserializes to a v5 state with nothing existing changed', () => {
    expect(s).not.toBeNull();
    expect(s.version).toBe(5);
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
    expect(s.workers).toEqual([]);
  });

  it('migrated horse names are deterministic', () => {
    const again = deserialize(RAW)!;
    expect(again.animals.map((a) => a.name)).toEqual(s.animals.map((a) => a.name));
  });

  it('the migrated save round-trips as v5', () => {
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
    expect(r.state.version).toBe(5);
    expect(r.state.level).toBe(5);
    expect(r.state.coins).toBe(11);
    expect(r.state.fields).toHaveLength(64);
    expect(r.state.animals).toHaveLength(13);
    expect(r.state.rosettes).toEqual({ gold: 0, silver: 0, bronze: 0 });
    expect(r.state.workers).toEqual([]);
    expect(st.data[BACKUP_V3_KEY]).toBe(RAW);
    expect(st.data[BACKUP_V4_KEY]).toBe(RAW);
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
    expect(st2.setItem.mock.calls.filter(([k]) => k === BACKUP_V4_KEY)).toHaveLength(1);
  });

  it('a second loadGame does not overwrite the v2 backup', () => {
    const st = fakeStore({ [SAVE_KEY]: RAW, [BACKUP_V2_KEY]: 'older backup' });
    loadGame(st, 1);
    expect(st.data[BACKUP_V2_KEY]).toBe('older backup');
  });

  it('migrate only adds workers to a v3 object, and does not touch a v5 object', () => {
    expect(migrate({ version: 3, foo: 1 })).toEqual({ version: 5, foo: 1, workers: [] });
    expect(migrate({ version: 4, foo: 1 })).toEqual({ version: 5, foo: 1 });
    const v5 = { version: 5, foo: 1 };
    expect(migrate(v5)).toEqual({ version: 5, foo: 1 });
    const m = migrate(JSON.parse(RAW));
    expect(m.version).toBe(5);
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
    expect(peekVersion('{"version":5}')).toBe(5);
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
    expect(s.version).toBe(5);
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
    expect(r.state.version).toBe(5);
    expect(st.data[BACKUP_V2_KEY]).toBe(RAW2);
    expect(st.data[BACKUP_V1_KEY]).toBeUndefined();
    expect(st.data[SAVE_KEY]).toBe(RAW2);
    loadGame(st, 1);
    expect(st.setItem.mock.calls.filter(([k]) => k === BACKUP_V2_KEY)).toHaveLength(1);
    const st2 = fakeStore({ [SAVE_KEY]: RAW2, [BACKUP_V2_KEY]: 'older' });
    loadGame(st2, 1);
    expect(st2.data[BACKUP_V2_KEY]).toBe('older');
  });

  it('loadGame on a v5 save writes no backup', () => {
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

describe('newer save (v6)', () => {
  it('is read-only and nothing is written', () => {
    const raw = JSON.stringify({ ...createInitialState(1), version: 6, coins: 777 });
    const st = fakeStore({ [SAVE_KEY]: raw });
    const r = loadGame(st, 1);
    expect(r.readOnly).toBe(true);
    expect(r.state).toEqual(createInitialState(1));
    expect(st.setItem).not.toHaveBeenCalled();
    expect(deserialize(raw)).toBeNull();
  });
});

/** A v3 save: today's initial state with the v3 data a real farm has, minus the v4 `workers` field. */
function v3Save() {
  const s = createInitialState(1) as unknown as Record<string, unknown> & ReturnType<typeof createInitialState>;
  s.version = 3 as never;
  s.level = 9; s.xp = 25_000; s.coins = 321; s.timeMs = 9_000_000;
  s.buildings.push({ id: 'b1', kind: 'stable', x: 8, y: 8, upgraded: false, trough: 4 });
  s.animals.push({ id: 'a1', species: 'horse', breed: 'pony', buildingId: 'b1', youngMsLeft: 0, sick: false,
    cycleMs: -1, productReady: false, treat: false, bornOnFarm: false, name: 'Iskra', happiness: 1.5, skill: 12,
    careAtMs: { brush: 1, hooves: 2 }, trainAtMs: 3,
    outfit: { blanket: 'blanket-red', saddle: null, ribbon: 'ribbon-gold', halter: null } });
  s.rosettes = { gold: 1, silver: 0, bronze: 2 };
  s.trophies = [{ id: 't1', year: 1, season: 'summer', place: 1, horseName: 'Iskra' }];
  s.ownedGear = ['blanket-red', 'ribbon-gold'];
  s.competition = { year: 1, season: 'summer', done: true };
  delete (s as Record<string, unknown>).workers;
  return s;
}

describe('v3 -> v4 migration', () => {
  const RAW3 = JSON.stringify(v3Save());
  const V3 = JSON.parse(RAW3);

  it('keeps every v3 value (horses, trophies, gear) and adds workers', () => {
    const s = deserialize(RAW3)!;
    expect(s.version).toBe(5);
    expect(s.workers).toEqual([]);
    for (const k of Object.keys(V3)) {
      if (k === 'version') continue;
      expect((s as unknown as Record<string, unknown>)[k]).toEqual(V3[k]);
    }
  });

  it('loadGame: v3 text backed up once under BACKUP_V3_KEY, no older backups, save not rewritten', () => {
    const st = fakeStore({ [SAVE_KEY]: RAW3 });
    const r = loadGame(st, 1);
    expect(r.readOnly).toBe(false);
    expect(r.state.level).toBe(9);
    expect(st.data[BACKUP_V3_KEY]).toBe(RAW3);
    expect(st.data[BACKUP_V1_KEY]).toBeUndefined();
    expect(st.data[BACKUP_V2_KEY]).toBeUndefined();
    expect(st.data[SAVE_KEY]).toBe(RAW3);
    loadGame(st, 1);
    expect(st.setItem.mock.calls.filter(([k]) => k === BACKUP_V3_KEY)).toHaveLength(1);
    const st2 = fakeStore({ [SAVE_KEY]: RAW3, [BACKUP_V3_KEY]: 'older' });
    loadGame(st2, 1);
    expect(st2.data[BACKUP_V3_KEY]).toBe('older');
  });

  it('a v2 save also gets the v3 backup', () => {
    const st = fakeStore({ [SAVE_KEY]: JSON.stringify(v2Save()) });
    loadGame(st, 1);
    expect(st.data[BACKUP_V3_KEY]).toBe(st.data[SAVE_KEY]);
  });
});

function workerSave() {
  const s = createInitialState(1);
  s.level = 14;
  s.buildings.push(
    { id: 'b1', kind: 'barracks', x: 4, y: 4, upgraded: false, trough: 0 },
    { id: 'b2', kind: 'coop', x: 8, y: 8, upgraded: false, trough: 0 },
    { id: 'b3', kind: 'stable', x: 10, y: 8, upgraded: false, trough: 0 },
  );
  s.workers = [{
    id: 'w1', name: 'Ala', look: 'beret', contractUntilMs: 5_000_000, job: { kind: 'animals', species: 'chicken' },
    x: 5.5, y: 6, tx: 8, ty: 9, nextActMs: 100, need: 'feed', working: true,
  }, {
    id: 'w2', name: 'Bolek', look: 'cap', contractUntilMs: 6_000_000,
    job: { kind: 'farmer', crop: 'wheat', fieldIds: ['f1', 'f2'] },
    x: 5, y: 6, tx: 5, ty: 6, nextActMs: 0, need: null, working: false,
  }];
  return s;
}

describe('v5 workers', () => {
  it('round-trips', () => {
    const s = workerSave();
    expect(deserialize(serialize(s))).toEqual(s);
  });

  const load = (mutate: (w: Record<string, unknown>[]) => void) => {
    const o = JSON.parse(serialize(workerSave()));
    mutate(o.workers);
    return deserialize(JSON.stringify(o));
  };

  it('repairs name, look, job (missing building, removed field) instead of rejecting the farm', () => {
    const s = load((w) => {
      w[0].name = 42; w[0].look = 'crown'; w[0].job = { kind: 'animals', species: 'dragon' };
      w[1].job = { kind: 'farmer', crop: 'wheat', fieldIds: ['f1', 'f2', 'f99'] };
    })!;
    expect(s).not.toBeNull();
    expect(WORKER_NAMES).toContain(s.workers[0].name);
    expect(s.workers[0].look).toBe('hat');
    expect(s.workers[0].job).toBeNull();
    expect(s.workers[1].job).toEqual({ kind: 'farmer', crop: 'wheat', fieldIds: ['f1', 'f2'] });
  });

  it('the repaired name is stable for the same id', () => {
    const a = load((w) => { w[0].name = ''; })!;
    const b = load((w) => { w[0].name = '   '; })!;
    expect(a.workers[0].name).toBe(b.workers[0].name);
  });

  it('horse or v4-shaped keeper job, unknown crop, or only removed fields -> null', () => {
    const s = load((w) => {
      w[0].job = { kind: 'animals', species: 'horse' }; // horses stay with the player
      w[1].job = { kind: 'farmer', crop: 'bananas', fieldIds: ['f1'] };
    })!;
    expect(s.workers.map((w) => w.job)).toEqual([null, null]);
    const t = load((w) => { w[1].job = { kind: 'farmer', crop: 'wheat', fieldIds: ['nope'] }; })!;
    expect(t.workers[1].job).toBeNull();
    const u = load((w) => { w[0].job = { kind: 'animals', buildingId: 'b2' }; w[1].job = 'x'; })!;
    expect(u.workers.map((w) => w.job)).toEqual([null, null]);
  });

  it('repairs v5 jobs: extra keys dropped, a second keeper of a species or a second miller -> null', () => {
    const s = load((w) => {
      w[0].job = { kind: 'miller', buildingId: 'b2' };
      w[1].job = { kind: 'animals', species: 'cow', extra: 1 };
      w.push({ ...w[0], id: 'w3', job: { kind: 'miller' } }, { ...w[0], id: 'w4', job: { kind: 'animals', species: 'cow' } },
        { ...w[0], id: 'w5', job: { kind: 'animals', species: 'sheep' } });
    })!;
    expect(s.workers.map((w) => w.job)).toEqual([
      { kind: 'miller' }, { kind: 'animals', species: 'cow' }, null, null, { kind: 'animals', species: 'sheep' },
    ]);
  });

  it('position off the map or not finite -> home spot in front of the barracks; target follows; numbers -> timeMs; bad need -> null', () => {
    const o = JSON.parse(serialize(workerSave()));
    o.timeMs = 777;
    o.workers[0].x = 99; o.workers[0].y = null;
    o.workers[0].contractUntilMs = 'x'; o.workers[0].nextActMs = null; o.workers[0].need = 'party';
    o.workers[1].tx = -3;
    const s = deserialize(JSON.stringify(o))!;
    const [a, b] = s.workers;
    expect({ x: a.x, y: a.y }).toEqual({ x: 5, y: 6 });
    expect(a.contractUntilMs).toBe(777);
    expect(a.nextActMs).toBe(777);
    expect(a.need).toBeNull();
    expect({ tx: b.tx, ty: b.ty }).toEqual({ tx: 5, ty: 6 });
  });

  it('no barracks: bad position -> (0,0)', () => {
    const o = JSON.parse(serialize(workerSave()));
    o.buildings = o.buildings.filter((b: { kind: string }) => b.kind !== 'barracks');
    o.workers[0].x = 'a';
    const s = deserialize(JSON.stringify(o))!;
    expect({ x: s.workers[0].x, y: s.workers[0].y }).toEqual({ x: 0, y: 0 });
  });

  it('workers that is not an array -> []; a worker without a string id is dropped', () => {
    const o = JSON.parse(serialize(workerSave()));
    o.workers = { a: 1 };
    expect(deserialize(JSON.stringify(o))!.workers).toEqual([]);
    const s = load((w) => { delete w[0].id; })!;
    expect(s.workers.map((w) => w.id)).toEqual(['w2']);
  });
});

/** A v4 save as the v3b game writes it: keepers and a miller tied to one building each. */
function v4WorkerSave() {
  const o = JSON.parse(serialize(workerSave()));
  o.version = 4;
  o.level = 14;
  o.buildings.push(
    { id: 'b4', kind: 'coop', x: 12, y: 8, upgraded: false, trough: 0 },
    { id: 'b5', kind: 'barn', x: 0, y: 10, upgraded: false, trough: 0 },
    { id: 'b6', kind: 'mill', x: 12, y: 12, upgraded: false, trough: 0, proc: { queued: 0, progressMs: 0, ready: 0 } },
  );
  const base = o.workers[0];
  o.workers = [
    { ...base, id: 'w1', job: { kind: 'animals', buildingId: 'b2' } },
    { ...base, id: 'w2', job: { kind: 'animals', buildingId: 'b4' } },
    { ...base, id: 'w3', job: { kind: 'animals', buildingId: 'b5' } },
    { ...base, id: 'w4', job: { kind: 'miller', buildingId: 'b6' } },
    { ...base, id: 'w5', job: { kind: 'farmer', crop: 'wheat', fieldIds: ['f1', 'f2'] } },
    { ...base, id: 'w6', job: { kind: 'animals', buildingId: 'gone' } },
  ];
  return o;
}

describe('v4 -> v5 migration (workers)', () => {
  it('keeper of a building -> keeper of its species; second of a species, removed building -> null', () => {
    const s = deserialize(JSON.stringify(v4WorkerSave()))!;
    expect(s.version).toBe(5);
    expect(s.workers.map((w) => w.job)).toEqual([
      { kind: 'animals', species: 'chicken' }, null, { kind: 'animals', species: 'cow' }, { kind: 'miller' },
      { kind: 'farmer', crop: 'wheat', fieldIds: ['f1', 'f2'] }, null,
    ]);
  });
  it('migrate alone maps the jobs (pen -> sheep, second miller -> null, dairy ok)', () => {
    const o = v4WorkerSave();
    o.buildings.push({ id: 'b7', kind: 'pen', x: 0, y: 0, upgraded: false, trough: 0 },
      { id: 'b8', kind: 'dairy', x: 2, y: 0, upgraded: false, trough: 0, proc: { queued: 0, progressMs: 0, ready: 0 } });
    o.workers = [
      { id: 'w1', job: { kind: 'animals', buildingId: 'b7' } },
      { id: 'w2', job: { kind: 'miller', buildingId: 'b8' } },
      { id: 'w3', job: { kind: 'miller', buildingId: 'b6' } },
      { id: 'w4', job: null },
    ];
    const m = migrate(o) as { version: number; workers: { job: unknown }[] };
    expect(m.version).toBe(5);
    expect(m.workers.map((w) => w.job)).toEqual([{ kind: 'animals', species: 'sheep' }, { kind: 'miller' }, null, null]);
  });
  it('everything but the jobs stays as it was', () => {
    const o = v4WorkerSave();
    const s = deserialize(JSON.stringify(o))! as unknown as Record<string, unknown>;
    for (const k of Object.keys(o)) if (k !== 'version' && k !== 'workers') expect(s[k]).toEqual(o[k]);
    (s.workers as Record<string, unknown>[]).forEach((w, i) => {
      for (const [k, v] of Object.entries(o.workers[i] as Record<string, unknown>)) if (k !== 'job') expect(w[k]).toEqual(v);
    });
  });
  it('loadGame: v4 text backed up once under BACKUP_V4_KEY, older backups untouched, save not rewritten', () => {
    const RAW4 = JSON.stringify(v4WorkerSave());
    const st = fakeStore({ [SAVE_KEY]: RAW4 });
    const r = loadGame(st, 1);
    expect(r.readOnly).toBe(false);
    expect(r.state.version).toBe(5);
    expect(st.data[BACKUP_V4_KEY]).toBe(RAW4);
    expect(st.data[BACKUP_V3_KEY]).toBeUndefined();
    expect(st.data[SAVE_KEY]).toBe(RAW4);
    loadGame(st, 1);
    expect(st.setItem.mock.calls.filter(([k]) => k === BACKUP_V4_KEY)).toHaveLength(1);
    const st2 = fakeStore({ [SAVE_KEY]: RAW4, [BACKUP_V4_KEY]: 'older' });
    loadGame(st2, 1);
    expect(st2.data[BACKUP_V4_KEY]).toBe('older');
  });
  it('BACKUP_V4_KEY', () => {
    expect(BACKUP_V4_KEY).toBe('farma.save.backup-v4');
  });
});
