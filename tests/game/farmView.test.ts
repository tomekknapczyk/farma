// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: { Math: { Clamp: (v: number, a: number, b: number) => Math.max(a, Math.min(b, v)) } } }));

import { createInitialState } from '../../src/core/state';
import type { Building, GameState } from '../../src/core/types';
import { isoToScreen } from '../../src/game/iso';
import { FarmView } from '../../src/game/render/farmView';

/** Minimal stand-in for the Phaser game objects FarmView uses (chainable setters, position, texture). */
class FakeObj {
  visible = true; destroyed = false; depth = 0; scale = 1; width = 16; height = 16; text = ''; angle = 0;
  texture: { key: string };
  constructor(public x: number, public y: number, key: string) { this.texture = { key }; }
  get displayWidth() { return this.width * this.scale; }
  setOrigin() { return this; }
  setDepth(d: number) { this.depth = d; return this; }
  setTint() { return this; }
  setAlpha() { return this; }
  setResolution() { return this; }
  setFlipX() { return this; }
  setAngle(a: number) { this.angle = a; return this; }
  setVisible(v: boolean) { this.visible = v; return this; }
  setTexture(k: string) { this.texture.key = k; return this; }
  setPosition(x: number, y: number) { this.x = x; this.y = y; return this; }
  setX(x: number) { this.x = x; return this; }
  setScale(s: number) { this.scale = s; return this; }
  setText(t: string) { this.text = t; this.width = 6 * t.length; return this; }
  destroy() { this.destroyed = true; }
}

function fakeScene() {
  const objs: FakeObj[] = [];
  const make = (x: number, y: number, key: string) => { const o = new FakeObj(x, y, key); objs.push(o); return o; };
  const tweens: { targets: FakeObj; removed: boolean }[] = [];
  const scene = {
    add: { image: make, text: (x: number, y: number, t: string) => make(x, y, '__text').setText(t) },
    textures: { getPixelAlpha: () => 255 },
    tweens: {
      add: (cfg: { targets: FakeObj }) => {
        const t = { targets: cfg.targets, removed: false, remove: () => { t.removed = true; } };
        tweens.push(t);
        return t;
      },
    },
  };
  const live = (key: string) => objs.filter((o) => !o.destroyed && o.texture.key === key && o.depth > 0);
  return { scene: scene as never, objs, live, tweens };
}

function farmWith(b: { id: string; kind: Building['kind']; x: number; y: number }): GameState {
  const s = createInitialState(1);
  s.parcels[6] = true;
  const proc = b.kind === 'mill' || b.kind === 'dairy' ? { queued: 0, progressMs: 0, ready: 0 } : undefined;
  s.buildings.push({ ...b, upgraded: false, trough: 0, ...(proc ? { proc } : {}) });
  return s;
}

describe('FarmView', () => {
  it('after a state swap (import / new game) a reused building id is drawn at its new place', () => {
    const { scene, live } = fakeScene();
    const view = new FarmView(scene);
    view.refresh(farmWith({ id: 'b9', kind: 'coop', x: 4, y: 4 }), 0);
    expect(live('bld-coop')).toHaveLength(1);

    view.refresh(farmWith({ id: 'b9', kind: 'barn', x: 8, y: 5 }), 1); // other farm, same id
    expect(live('bld-coop')).toHaveLength(0);
    const barn = live('bld-barn');
    expect(barn).toHaveLength(1);
    expect(barn[0].x).toBe(isoToScreen(8, 5).sx);
  });

  it('same generation: building views are kept (no rebuild every refresh)', () => {
    const { scene, live } = fakeScene();
    const view = new FarmView(scene);
    const s = farmWith({ id: 'b9', kind: 'coop', x: 4, y: 4 });
    view.refresh(s, 0);
    const first = live('bld-coop')[0];
    view.refresh(s, 0);
    expect(live('bld-coop')[0]).toBe(first);
  });

  it('shows the next parcel price only on adjacent locked parcels, and a lock tap picks that parcel', () => {
    const { scene, objs } = fakeScene();
    const view = new FarmView(scene);
    const s = createInitialState(1); // owns parcel 5
    s.level = 2; // PARCEL_LEVEL
    view.refresh(s, 0);
    const prices = objs.filter((o) => o.texture.key === '__text' && o.visible);
    expect(prices).toHaveLength(4); // parcels 1, 4, 6, 9
    expect(prices.every((p) => p.text === '100')).toBe(true);
    const lock = isoToScreen(4 * 2 + 2, 4 * 1 + 2); // parcel 6 centre
    expect(view.pick(lock.sx, lock.sy + 10)).toEqual({ kind: 'lock', parcel: 6 });
    const owned = isoToScreen(4 + 2, 4 + 2); // parcel 5 is owned: its lock is hidden
    expect(view.pick(owned.sx, owned.sy)).toBeNull();
  });

  it('below PARCEL_LEVEL: locks are shown, but no prices', () => {
    const { scene, objs, live } = fakeScene();
    const view = new FarmView(scene);
    const s = createInitialState(1); // level 1
    view.refresh(s, 0);
    expect(objs.filter((o) => o.texture.key === '__text' && o.visible)).toHaveLength(0);
    expect(objs.filter((o) => o.texture.key === 'icon-coin' && o.visible)).toHaveLength(0);
    expect(live('icon-lock').filter((o) => o.visible)).toHaveLength(15);
  });

  it('each animal of a building stands at its own spot; a removed one keeps its head point for one refresh', () => {
    const { scene, live } = fakeScene();
    const view = new FarmView(scene);
    const s = farmWith({ id: 'b9', kind: 'coop', x: 4, y: 4 });
    for (let i = 0; i < 6; i++) {
      s.animals.push({
        id: `a${10 + i}`, species: 'chicken', breed: null, buildingId: 'b9', youngMsLeft: 0, sick: false, cycleMs: 0,
        productReady: false, treat: false, bornOnFarm: false,
      });
    }
    view.refresh(s, 0);
    const chickens = live('chicken');
    expect(chickens).toHaveLength(6);
    const spots = new Set(chickens.map((c) => `${Math.round(c.x / 8)},${Math.round(c.y / 4)}`));
    expect(spots.size).toBeGreaterThanOrEqual(5); // spread out (a few px of wander jitter allowed)
    const head = view.animalHead('a12');
    expect(head).not.toBeNull();
    s.animals = s.animals.filter((a) => a.id !== 'a12');
    view.refresh(s, 0);
    expect(live('chicken')).toHaveLength(5);
    expect(view.animalHead('a12')).toEqual(head);
    view.refresh(s, 0);
    expect(view.animalHead('a12')).toBeNull();
  });

  it('the pen has a trough; mill and dairy have none, but show their product when it is ready', () => {
    const { scene, live } = fakeScene();
    const view = new FarmView(scene);
    const s = farmWith({ id: 'b9', kind: 'pen', x: 4, y: 4 });
    s.buildings.push(
      { id: 'b10', kind: 'mill', x: 8, y: 4, upgraded: false, trough: 0, proc: { queued: 0, progressMs: 0, ready: 0 } },
      { id: 'b11', kind: 'dairy', x: 4, y: 8, upgraded: false, trough: 0, proc: { queued: 0, progressMs: 0, ready: 0 } },
    );
    view.refresh(s, 0);
    expect(live('bld-pen')).toHaveLength(1);
    expect(live('trough-empty')).toHaveLength(1); // the pen's only
    const flour = live('icon-flour');
    const cheese = live('icon-cheese');
    expect([flour.length, cheese.length]).toEqual([1, 1]);
    expect(flour[0].visible || cheese[0].visible).toBe(false);
    s.buildings[1].proc!.ready = 2;
    s.buildings[2].proc!.ready = 10; // full: still shown
    view.refresh(s, 0);
    expect(flour[0].visible && cheese[0].visible).toBe(true);
    expect(flour[0].y).toBeLessThan(isoToScreen(8, 4).sy); // above the building
  });

  it('mill sails turn only while the mill works, and rest upright when it stops; picking uses the body', () => {
    const { scene, live, tweens } = fakeScene();
    const view = new FarmView(scene);
    const s = farmWith({ id: 'b9', kind: 'mill', x: 4, y: 4 });
    view.refresh(s, 0);
    const sails = live('mill-sails');
    expect(sails).toHaveLength(1);
    expect(tweens).toHaveLength(0);
    s.buildings[0].proc!.queued = 1;
    view.refresh(s, 0);
    view.refresh(s, 0);
    expect(tweens).toHaveLength(1); // one tween, not one per refresh
    expect(tweens[0].targets).toBe(sails[0]);
    s.buildings[0].proc!.ready = 3; // products waiting, but still grinding: keeps turning
    view.refresh(s, 0);
    expect(tweens[0].removed).toBe(false);
    s.buildings[0].proc!.ready = 10; // full: stops
    view.refresh(s, 0);
    expect(tweens[0].removed).toBe(true);
    s.buildings[0].proc!.ready = 0;
    view.refresh(s, 0);
    expect(tweens).toHaveLength(2);
    sails[0].angle = -37;
    s.buildings[0].proc!.queued = 0;
    view.refresh(s, 0);
    expect(tweens[1].removed).toBe(true);
    expect(sails[0].angle).toBe(0);
    const hub = isoToScreen(4, 4);
    expect(view.pick(hub.sx, hub.sy + 20)).toEqual({ kind: 'building', id: 'b9' });
  });

  it('a sheep with wool ready shows the wool icon', () => {
    const { scene, live } = fakeScene();
    const view = new FarmView(scene);
    const s = farmWith({ id: 'b9', kind: 'pen', x: 4, y: 4 });
    s.animals.push({
      id: 'a10', species: 'sheep', breed: null, buildingId: 'b9', youngMsLeft: 0, sick: false, cycleMs: 0,
      productReady: true, treat: false, bornOnFarm: false,
    });
    view.refresh(s, 0);
    expect(live('sheep')).toHaveLength(1);
    expect(live('icon-wool').filter((o) => o.visible)).toHaveLength(1);
  });
});
