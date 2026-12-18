// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: { Math: { Clamp: (v: number, a: number, b: number) => Math.max(a, Math.min(b, v)) } } }));

import { SEASON_MS, TRANSITION_MS } from '../../src/core/config';
import { createInitialState } from '../../src/core/state';
import type { Animal, GameState } from '../../src/core/types';
import { animalBodyTexture, gearLayers, gearTint, statusIcon } from '../../src/game/render/animalArt';
import { FarmView } from '../../src/game/render/farmView';
import { fakeScene } from './fakeScene';

const WINTER_MS = 3 * (SEASON_MS + TRANSITION_MS) + 1000;

function horse(over: Partial<Animal> = {}): Animal {
  return {
    id: 'a10', species: 'horse', breed: 'arabian', buildingId: 'b9', youngMsLeft: 0, sick: false, cycleMs: 0,
    productReady: false, treat: false, bornOnFarm: false, name: 'Iskra', happiness: 2, skill: 0,
    careAtMs: { brush: 0, hooves: 0 }, trainAtMs: 0,
    outfit: { blanket: null, saddle: null, ribbon: null, halter: null },
    ...over,
  };
}

function stableWith(a: Animal, timeMs = 0): GameState {
  const s = createInitialState(1);
  s.parcels[6] = true;
  s.timeMs = timeMs;
  s.buildings.push({ id: 'b9', kind: 'stable', x: 4, y: 4, upgraded: false, trough: 10 });
  s.animals.push(a);
  return s;
}

describe('horse gear and mood (render helpers)', () => {
  it('gear layers follow GEAR_SLOTS order with the GEAR colour as tint; foals wear none', () => {
    const a = horse({ outfit: { blanket: 'blanket-red', saddle: null, ribbon: 'ribbon-gold', halter: null } });
    expect(gearLayers(a)).toEqual([
      { key: 'gear-blanket', tint: 0xd83a3a }, null, { key: 'gear-ribbon', tint: 0xe8b830 }, null,
    ]);
    expect(gearLayers({ ...a, youngMsLeft: 1000 })).toEqual([null, null, null, null]);
    expect(gearTint('#3a6fd8')).toBe(0x3a6fd8);
  });

  it('ignores an unknown or mismatched gear id (stale save)', () => {
    expect(gearLayers(horse({ outfit: { blanket: 'saddle-red', saddle: 'nope', ribbon: null, halter: null } }))).toEqual([null, null, null, null]);
  });

  it('a custom blanket replaces the winter blanket (plain body in winter)', () => {
    expect(animalBodyTexture(horse(), 'winter')).toBe('horse-arabian@winter');
    const blanketed = horse({ outfit: { blanket: 'blanket-pink', saddle: null, ribbon: null, halter: null } });
    expect(animalBodyTexture(blanketed, 'winter')).toBe('horse-arabian');
    expect(animalBodyTexture(horse({ outfit: { blanket: null, saddle: 'saddle-red', ribbon: null, halter: null } }), 'winter'))
      .toBe('horse-arabian@winter');
  });

  it('a horse at 0 hearts shows the sad icon; sick and hungry win over it', () => {
    expect(statusIcon(horse({ happiness: 0 }))).toBe('icon-sad');
    expect(statusIcon(horse({ happiness: 0.4 }))).toBeNull(); // still shows half a heart
    expect(statusIcon(horse({ happiness: 0.0001 }))).toBeNull();
    expect(statusIcon(horse({ happiness: 0.5 }))).toBeNull();
    expect(statusIcon(horse({ happiness: 0, sick: true }))).toBe('icon-sick');
  });
});

describe('FarmView horse gear overlays', () => {
  it('draws worn gear over the horse, tinted, following it; hides it when taken off', () => {
    const { scene, live } = fakeScene();
    const view = new FarmView(scene);
    const a = horse({ outfit: { blanket: 'blanket-blue', saddle: 'saddle-red', ribbon: null, halter: null } });
    const s = stableWith(a, WINTER_MS);
    view.refresh(s, 0);
    const body = live('horse-arabian');
    expect(body).toHaveLength(1); // no @winter body: the blue blanket replaces the winter one
    const blanket = live('gear-blanket').filter((o) => o.visible);
    const saddle = live('gear-saddle').filter((o) => o.visible);
    expect(blanket).toHaveLength(1);
    expect(saddle).toHaveLength(1);
    expect(blanket[0].depth).toBeGreaterThan(body[0].depth);
    expect(saddle[0].depth).toBeGreaterThan(blanket[0].depth);

    view.update(500);
    view.update(500);
    expect([blanket[0].x, blanket[0].y]).toEqual([body[0].x, body[0].y]);

    a.outfit = { blanket: null, saddle: null, ribbon: null, halter: null };
    view.refresh(s, 0);
    expect(live('gear-blanket').filter((o) => o.visible)).toHaveLength(0);
    expect(live('gear-saddle').filter((o) => o.visible)).toHaveLength(0);
    expect(live('horse-arabian@winter')).toHaveLength(1);
  });

  it('no gear images for horses without gear; the sad icon above a horse at 0 hearts', () => {
    const { scene, objs } = fakeScene();
    const view = new FarmView(scene);
    view.refresh(stableWith(horse({ happiness: 0 })), 0);
    expect(objs.filter((o) => o.texture.key.startsWith('gear-'))).toHaveLength(0);
    expect(objs.filter((o) => o.texture.key === 'icon-sad' && o.visible)).toHaveLength(1);
  });

  it('gear views are destroyed with the horse', () => {
    const { scene, live } = fakeScene();
    const view = new FarmView(scene);
    const s = stableWith(horse({ outfit: { blanket: null, saddle: null, ribbon: 'ribbon-pink', halter: 'halter-gold' } }));
    view.refresh(s, 0);
    expect(live('gear-ribbon')).toHaveLength(1);
    s.animals = [];
    view.refresh(s, 0);
    expect(live('gear-ribbon')).toHaveLength(0);
    expect(live('gear-halter')).toHaveLength(0);
  });
});
