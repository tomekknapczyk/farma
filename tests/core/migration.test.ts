import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { BACKUP_V1_KEY, CORRUPT_KEY, deserialize, loadGame, migrate, peekVersion, SAVE_KEY } from '../../src/core/save';
import { levelThreshold } from '../../src/core/economy';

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

describe('v1 -> v2 migration on the parent save', () => {
  const s = deserialize(RAW)!;

  it('deserializes to a v2 state with nothing existing changed', () => {
    expect(s).not.toBeNull();
    expect(s.version).toBe(2);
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
      if (k === 'version' || k === 'storage' || k === 'freeSeeds') continue;
      expect((s as unknown as Record<string, unknown>)[k]).toEqual(V1[k]);
    }
    for (const [k, v] of Object.entries(V1.storage)) expect(s.storage[k as keyof typeof s.storage]).toBe(v);
    for (const [k, v] of Object.entries(V1.freeSeeds)) expect(s.freeSeeds[k as keyof typeof s.freeSeeds]).toBe(v);
    expect(s.buildings.every((b) => b.proc === undefined)).toBe(true); // no mill/dairy in v1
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

  it('loadGame: same level, xp normalized, not read-only, raw v1 text kept as a backup', () => {
    const st = fakeStore({ [SAVE_KEY]: RAW });
    const r = loadGame(st, 1);
    expect(r.readOnly).toBe(false);
    expect(r.state.version).toBe(2);
    expect(r.state.level).toBe(5);
    expect(r.state.xp).toBe(3575);
    expect(st.data[BACKUP_V1_KEY]).toBe(RAW);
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
  });

  it('migrate does not touch a v2 object and fills only missing keys', () => {
    const v2 = { version: 2, foo: 1 };
    expect(migrate(v2)).toEqual(v2);
    const m = migrate(JSON.parse(RAW));
    expect(m.version).toBe(2);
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
