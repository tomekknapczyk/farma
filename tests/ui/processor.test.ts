// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: { Scene: class {} } }));
import { GameController } from '../../src/game/controller';
import type { FarmScene } from '../../src/game/FarmScene';
import { closeModal } from '../../src/ui/dom';
import { openProcessorPanel } from '../../src/ui/panels';

function setup() {
  const store = { getItem: vi.fn(() => null), setItem: vi.fn() };
  const c = new GameController(store, { speed: 1, seed: 1, debug: false });
  c.state.level = 12;
  c.state.storage.wheat = 7;
  c.state.buildings.push({ id: 'm1', kind: 'mill', x: 8, y: 8, upgraded: false, trough: 0, proc: { queued: 0, progressMs: 0, ready: 0 } });
  openProcessorPanel(c, {} as FarmScene, 'm1');
  const notify = () => (c as unknown as { notify(): void }).notify();
  const q = (sel: string) => document.querySelector(sel) as HTMLElement;
  return { c, notify, q };
}

describe('processor panel', () => {
  afterEach(() => { closeModal(); document.body.replaceChildren(); });

  it('"Włóż 5" with 7 wheat loads 2 portions and updates the numbers in place', () => {
    const { c, q } = setup();
    const five = q('.proc-load .btn.load-5');
    const queued = q('.proc-queued .row-count');
    const stock = q('.proc-input .row-count');
    expect(queued.textContent).toBe('0/5');
    expect(stock.textContent).toBe('×7');
    five.click();
    const proc = c.state.buildings[c.state.buildings.length - 1].proc!;
    expect(proc.queued).toBe(2);
    expect(c.state.storage.wheat).toBe(1);
    expect(q('.proc-load .btn.load-5')).toBe(five); // not rebuilt under the finger
    expect(q('.proc-queued .row-count')).toBe(queued);
    expect(queued.textContent).toBe('2/5');
    expect(stock.textContent).toBe('×1');
    expect(five.classList.contains('disabled')).toBe(true); // 1 wheat < one portion
    c.dispose();
  });

  it('"Odbierz" moves ready flour to storage; disabled while nothing is ready', () => {
    const { c, notify, q } = setup();
    const take = q('.btn.proc-take');
    expect(take.classList.contains('disabled')).toBe(true);
    const proc = c.state.buildings[c.state.buildings.length - 1].proc!;
    proc.ready = 3;
    notify();
    expect(q('.proc-ready .row-count').textContent).toBe('3/10');
    expect(take.classList.contains('disabled')).toBe(false);
    take.click();
    expect(c.state.storage.flour).toBe(3);
    expect(proc.ready).toBe(0);
    expect(q('.proc-ready .row-count').textContent).toBe('0/10');
    c.dispose();
  });
});
