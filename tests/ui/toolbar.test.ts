// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: { Scene: class {} } }));
import { GameController } from '../../src/game/controller';
import { EV_DRAG_START, EV_OBJECT_TAP, EV_TILE_DRAG, EV_TILE_TAP, type FarmScene, type Tool } from '../../src/game/FarmScene';
import { closeModal } from '../../src/ui/dom';
import { mountToolbar } from '../../src/ui/toolbar';

function setup(level = 15) {
  const store = { getItem: vi.fn(() => null), setItem: vi.fn() };
  const c = new GameController(store, { speed: 1, seed: 1, debug: false });
  c.state.level = level;
  c.state.buildings.push({ id: 'm1', kind: 'mill', x: 8, y: 8, upgraded: false, trough: 0, proc: { queued: 0, progressMs: 0, ready: 0 } });
  const handlers: Record<string, (...a: unknown[]) => void> = {};
  const scene = { currentTool: 'hand' as Tool, events: { on: (n: string, f: (...a: unknown[]) => void) => { handlers[n] = f; } } };
  const root = document.createElement('div');
  document.body.append(root);
  mountToolbar(root, c, scene as unknown as FarmScene);
  const notify = () => (c as unknown as { notify(): void }).notify();
  const proc = c.state.buildings[c.state.buildings.length - 1].proc!;
  const labels = () => [...root.querySelectorAll('.tools .btn-label')].map((e) => e.textContent);
  return { c, scene, handlers, root, notify, proc, labels };
}

describe('toolbar v2', () => {
  afterEach(() => { closeModal(); document.body.replaceChildren(); });

  it('tap on a processor with Ręka collects when ready, otherwise opens its panel', () => {
    const t = setup();
    t.proc.ready = 2;
    t.handlers[EV_OBJECT_TAP]({ kind: 'building', id: 'm1' });
    expect(t.c.state.storage.flour).toBe(2);
    expect(document.querySelector('.modal')).toBeNull();
    t.handlers[EV_OBJECT_TAP]({ kind: 'building', id: 'm1' });
    expect(document.querySelector('.proc-load')).not.toBeNull();
    t.c.dispose();
  });

  it('drag with Zbierz over a processor with ready products collects it once', () => {
    const t = setup();
    t.scene.currentTool = 'harvest';
    t.proc.ready = 4;
    t.handlers[EV_DRAG_START]();
    t.handlers[EV_TILE_DRAG](8, 8);
    t.handlers[EV_TILE_DRAG](9, 8);
    expect(t.c.state.storage.flour).toBe(4);
    t.c.dispose();
  });

  it('shows Kombajn only with a harvester; the tool harvests the 3x3 around the tap', () => {
    const t = setup();
    expect(t.labels()).not.toContain('Kombajn');
    t.c.state.hasHarvester = true;
    t.notify();
    expect(t.labels()).toContain('Kombajn');
    const f = t.c.state.fields[0];
    f.crop = 'wheat';
    f.growthMs = 10 ** 9;
    t.scene.currentTool = 'harvester';
    t.handlers[EV_TILE_TAP](f.x + 1, f.y + 1);
    expect(f.crop).toBeNull();
    expect(t.c.state.storage.wheat).toBeGreaterThan(0);
    t.c.dispose();
  });

  it('"Zamówienia" appears from level 15 with the number of orders ready to hand in', () => {
    const lo = setup(14);
    expect(lo.labels()).not.toContain('Zamówienia');
    lo.c.dispose();
    document.body.replaceChildren();
    const t = setup(15);
    expect(t.labels()).toContain('Zamówienia');
    expect(t.root.querySelector('.orders-badge')).toBeNull();
    t.c.state.orders = [{ id: 'o1', items: { wheat: 3 }, coins: 18, xp: 10 }];
    t.c.state.storage.wheat = 3;
    t.notify();
    expect(t.root.querySelector('.orders-badge')?.textContent).toBe('1');
    (t.root.querySelector('.btn.orders') as HTMLButtonElement).click();
    expect(document.querySelectorAll('.order-card')).toHaveLength(1);
    t.c.dispose();
  });
});
