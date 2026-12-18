// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: { Math: { Clamp: (v: number, a: number, b: number) => Math.max(a, Math.min(b, v)) } } }));

import { createInitialState } from '../../src/core/state';
import type { Building, GameState, Worker } from '../../src/core/types';
import { isoToScreen, TILE_W } from '../../src/game/iso';
import { FarmView, objectDepth } from '../../src/game/render/farmView';
import { BUBBLE_DY, WALK_FRAME_MS } from '../../src/game/render/workerView';
import { fakeScene } from './fakeScene';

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

  describe('workers', () => {
    const worker = (id: string, x: number, y: number, extra: Partial<Worker> = {}): Worker => ({
      id, name: 'Bartek', look: 'cap', contractUntilMs: 1e9, job: null, x, y, tx: x, ty: y, nextActMs: 0, need: null,
      working: false, ...extra,
    });

    it('draws each worker once at the tile centre, moves it per frame from the state, and destroys it when dismissed', () => {
      const { scene, live } = fakeScene();
      const view = new FarmView(scene);
      const s = farmWith({ id: 'b9', kind: 'barracks', x: 4, y: 4 });
      s.workers.push(worker('w1', 5, 6, { tx: 8, ty: 6 }));
      view.refresh(s, 0);
      const spr = live('worker-cap-walk0').concat(live('worker-cap-walk1'));
      expect(spr).toHaveLength(1);
      const c = isoToScreen(5.5, 6.5);
      expect([spr[0].x, spr[0].y]).toEqual([c.sx, c.sy]);
      expect(spr[0].flipX).toBe(false); // walking +x = screen right
      s.workers[0].x = 6;
      view.update(16);
      expect(spr[0].x).toBe(isoToScreen(6.5, 6.5).sx);
      expect(spr[0].depth).toBeGreaterThan(objectDepth(6, 6));
      view.update(WALK_FRAME_MS);
      view.refresh(s, 0);
      expect(live('worker-cap-walk0').concat(live('worker-cap-walk1'))).toHaveLength(1); // reused, not re-created
      s.workers[0].tx = 6; // arrived, working
      s.workers[0].working = true;
      view.update(16);
      expect(spr[0].texture.key).toBe('worker-cap-work');
      s.workers = [];
      view.refresh(s, 0);
      expect(spr[0].destroyed).toBe(true);
    });

    it('shows the need bubble over the head (none without a need)', () => {
      const { scene, live } = fakeScene();
      const view = new FarmView(scene);
      const s = farmWith({ id: 'b9', kind: 'barracks', x: 4, y: 4 });
      s.workers.push(worker('w1', 5, 6));
      view.refresh(s, 0);
      expect(live('worker-cap-idle')).toHaveLength(1);
      const visibleBubbles = () => live('bubble-feed').concat(live('bubble-sick')).filter((o) => o.visible);
      expect(visibleBubbles()).toHaveLength(0);
      s.workers[0].need = 'feed';
      view.update(16);
      const b = visibleBubbles();
      expect(b).toHaveLength(1);
      expect(b[0].y).toBe(isoToScreen(5.5, 6.5).sy - BUBBLE_DY);
      s.workers[0].need = null;
      view.update(16);
      expect(visibleBubbles()).toHaveLength(0);
    });

    it('a tap on a worker wins over the building behind it', () => {
      const { scene } = fakeScene();
      const view = new FarmView(scene);
      const s = farmWith({ id: 'b9', kind: 'barracks', x: 4, y: 4 });
      s.workers.push(worker('w1', 5, 6));
      view.refresh(s, 0);
      const c = isoToScreen(5.5, 6.5);
      expect(view.pick(c.sx, c.sy - 5)).toEqual({ kind: 'worker', id: 'w1' });
      expect(view.pick(c.sx + 8 + 2, c.sy - 5)).toEqual({ kind: 'worker', id: 'w1' }); // slop
    });

    describe('worker vs building taps (real sprite sizes: worker 12x20, building 64x64)', () => {
      /** Coop at (4,4): its sprite covers world x -32..32, y 32..96; depth objectDepth(5,5). */
      function setup(wx: number, wy: number) {
        const { scene, objs } = fakeScene();
        const view = new FarmView(scene);
        const s = farmWith({ id: 'b9', kind: 'coop', x: 4, y: 4 });
        s.workers.push(worker('w1', wx, wy));
        view.refresh(s, 0);
        for (const o of objs) {
          if (o.texture.key.startsWith('worker-')) { o.width = 12; o.height = 20; }
          if (o.texture.key.startsWith('bld-')) { o.width = 64; o.height = 64; }
        }
        return view;
      }
      const w1 = { kind: 'worker', id: 'w1' };
      const b9 = { kind: 'building', id: 'b9' };

      it('a worker hidden behind a building roof does not steal the tap', () => {
        const view = setup(4, 3); // feet at (16, 64), drawn behind the coop
        expect(view.pick(16, 56)).toEqual(b9);
      });
      it('a keeper in front of the building: a tap on its sprite picks the worker', () => {
        const view = setup(5, 6); // feet at (-16, 96), sprite x -22..-10, y 76..96
        expect(view.pick(-16, 86)).toEqual(w1);
        expect(view.pick(-23, 86)).toEqual(w1); // within the 2 px sprite slop
      });
      it('a tap on the wall inside the worker slop box but outside its sprite picks the building', () => {
        const view = setup(5, 6);
        expect(view.pick(-5, 86)).toEqual(b9);
        expect(view.pick(-16, 73)).toEqual(b9);
      });
      it('on open grass the full worker box still applies', () => {
        const view = setup(5, 6);
        expect(view.pick(-5, 98)).toEqual(w1); // below the building sprite, outside the worker sprite
      });
    });

    it('the worker tap target is at least 48 px at zoom 2 (24x24 world px), whatever the sprite size', () => {
      const { scene, objs } = fakeScene();
      const view = new FarmView(scene);
      const s = createInitialState(1);
      s.workers.push(worker('w1', 5, 6));
      view.refresh(s, 0);
      for (const o of objs) if (o.texture.key.startsWith('worker-')) { o.width = 12; o.height = 20; } // real sprite size
      const c = isoToScreen(5.5, 6.5);
      const w1 = { kind: 'worker', id: 'w1' };
      expect(view.pick(c.sx - 11, c.sy - 10)).toEqual(w1);
      expect(view.pick(c.sx + 11, c.sy - 10)).toEqual(w1);
      expect(view.pick(c.sx, c.sy - 23)).toEqual(w1);
      expect(view.pick(c.sx, c.sy + 1)).toEqual(w1);
      expect(view.pick(c.sx - 16, c.sy - 10)?.kind).not.toBe('worker');
      expect(view.pick(c.sx + 16, c.sy - 10)?.kind).not.toBe('worker');
      expect(view.pick(c.sx, c.sy - 30)?.kind).not.toBe('worker');
    });

    it('farmer fields carry a mark; in field-pick mode only the picked fields do', () => {
      const { scene, live } = fakeScene();
      const view = new FarmView(scene);
      const s = farmWith({ id: 'b9', kind: 'barracks', x: 4, y: 4 });
      const [f1, f2, f3] = s.fields;
      s.workers.push(worker('w1', 5, 6, { job: { kind: 'farmer', crop: 'wheat', fieldIds: [f1.id, f2.id] } }));
      view.refresh(s, 0);
      const marks = () => live('mark-farmer').filter((o) => o.visible);
      expect(marks()).toHaveLength(2);
      view.setPickedFields([f3.id]);
      view.refresh(s, 0);
      expect(marks()).toHaveLength(1);
      expect(Math.abs(marks()[0].x - isoToScreen(f3.x, f3.y).sx)).toBeLessThan(TILE_W / 2); // on f3's tile
      view.setPickedFields(null);
      view.refresh(s, 0);
      expect(marks()).toHaveLength(2);
    });
  });
});
