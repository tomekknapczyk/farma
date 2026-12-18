// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({
  default: { Scene: class {}, Math: { Clamp: (v: number, a: number, b: number) => Math.max(a, Math.min(b, v)) } },
}));

import { SEASON_MS, TRANSITION_MS } from '../../src/core/config';
import { BACKUP_V1_KEY, BACKUP_V2_KEY, BACKUP_V3_KEY, BACKUP_V4_KEY, CORRUPT_KEY, SAVE_KEY } from '../../src/core/save';
import { getSeasonInfo } from '../../src/core/seasons';
import { GameController } from '../../src/game/controller';
import type { FarmScene, Tool } from '../../src/game/FarmScene';
import { FarmView } from '../../src/game/render/farmView';
import { memoryStore } from '../../src/game/storage';
import { closeModal } from '../../src/ui/dom';
import { mountHud } from '../../src/ui/hud';
import { mountToolbar } from '../../src/ui/toolbar';
import { fakeScene } from './fakeScene';

/** The parent's real v1 save (2026-11-15). Never edit the fixture. */
const RAW = readFileSync(resolve(__dirname, '../fixtures/farma-kopia-2026-11-15.json'), 'utf8');

function boot() {
  const store = memoryStore();
  store.setItem(SAVE_KEY, RAW);
  const setItem = vi.spyOn(store, 'setItem');
  const c = new GameController(store, { speed: 1, seed: 1, debug: false });
  return { store, setItem, c };
}

function expectFarmIntact(c: GameController) {
  expect(c.state.level).toBe(5);
  expect(c.state.coins).toBe(11);
  expect(c.state.fields).toHaveLength(64);
  expect(c.state.animals).toHaveLength(13);
}

describe('parent fixture: first render and first tick', () => {
  afterEach(() => { closeModal(); document.body.replaceChildren(); });

  it('loads without touching SAVE_KEY; only the v1-v4 backups are written', () => {
    const { store, setItem, c } = boot();
    expect(c.readOnly).toBe(false);
    expect(store.getItem(SAVE_KEY)).toBe(RAW);
    expect(store.getItem(BACKUP_V1_KEY)).toBe(RAW);
    expect(store.getItem(BACKUP_V2_KEY)).toBe(RAW);
    expect(store.getItem(BACKUP_V3_KEY)).toBe(RAW);
    expect(store.getItem(BACKUP_V4_KEY)).toBe(RAW);
    expect(store.getItem(CORRUPT_KEY)).toBeNull();
    expect(setItem.mock.calls.map(([k]) => k)).toEqual([BACKUP_V1_KEY, BACKUP_V2_KEY, BACKUP_V3_KEY, BACKUP_V4_KEY]);
    expectFarmIntact(c);
    c.dispose();
  });

  it('FarmView refresh + update work in all four seasons (main and transition)', () => {
    const { c } = boot();
    const { scene, objs } = fakeScene();
    const view = new FarmView(scene);
    const t0 = c.state.timeMs;
    expect(() => { view.refresh(c.state, c.generation); view.update(16); }).not.toThrow();
    const seen = new Set<string>();
    for (let i = 0; i < 4; i++) {
      for (const at of [1, SEASON_MS + TRANSITION_MS / 2]) {
        c.state.timeMs = i * (SEASON_MS + TRANSITION_MS) + at;
        seen.add(getSeasonInfo(c.state.timeMs).season);
        expect(() => { view.refresh(c.state, c.generation); view.update(16); view.update(500); }).not.toThrow();
      }
    }
    expect([...seen].sort()).toEqual(['autumn', 'spring', 'summer', 'winter']);
    expect(objs.length).toBeGreaterThan(50);
    c.state.timeMs = t0;
    expectFarmIntact(c);
    c.dispose();
  });

  it('HUD + toolbar mount, one tick runs, the farm and SAVE_KEY are unchanged', () => {
    const { store, setItem, c } = boot();
    const root = document.createElement('div');
    document.body.append(root);
    const scene = { currentTool: 'hand' as Tool, events: { on: () => {} } };
    expect(() => {
      mountHud(root, c, () => {});
      mountToolbar(root, c, scene as unknown as FarmScene);
    }).not.toThrow();
    expect(root.querySelector('.pill.storage')).not.toBeNull();
    expect(root.querySelectorAll('.tools button').length).toBeGreaterThan(0);

    const { scene: fs } = fakeScene();
    const view = new FarmView(fs);
    const t0 = c.state.timeMs;
    expect(() => {
      view.refresh(c.state, c.generation);
      c.step(16);
      view.update(16);
      view.refresh(c.state, c.generation);
      c.drainEvents();
    }).not.toThrow();
    expect(c.state.timeMs).toBeGreaterThan(t0);
    expectFarmIntact(c);
    expect(store.getItem(SAVE_KEY)).toBe(RAW);
    expect(store.getItem(CORRUPT_KEY)).toBeNull();
    expect(setItem.mock.calls.map(([k]) => k)).toEqual([BACKUP_V1_KEY, BACKUP_V2_KEY, BACKUP_V3_KEY, BACKUP_V4_KEY]);
    c.dispose();
  });
});
