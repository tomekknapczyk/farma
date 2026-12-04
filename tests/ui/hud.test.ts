// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { createInitialState } from '../../src/core/state';
import type { GameController } from '../../src/game/controller';
import { memoryStore } from '../../src/game/storage';
import { T } from '../../src/ui/copy';
import { mountHud } from '../../src/ui/hud';
import { iconUrl } from '../../src/ui/icons';

function fakeController() {
  const state = createInitialState(1);
  let fn: () => void = () => {};
  const c = { state, subscribe: (f: () => void) => { fn = f; return () => {}; } } as unknown as GameController;
  return { c, state, notify: () => fn() };
}

describe('HUD storage bar', () => {
  it('compact layout (stacked icon + count) from 7 goods on: level 10 has 6, level 11 has 8, level 15 has 12', () => {
    const { c, state, notify } = fakeController();
    const root = document.createElement('div');
    mountHud(root, c, () => {});
    const bar = root.querySelector('.pill.storage') as HTMLButtonElement;
    const count = () => bar.querySelectorAll('.store-item').length;
    state.level = 10; notify();
    expect([count(), bar.classList.contains('compact')]).toEqual([6, false]);
    state.level = 11; notify();
    expect([count(), bar.classList.contains('compact')]).toEqual([8, true]);
    state.level = 15; notify();
    expect([count(), bar.classList.contains('compact')]).toEqual([12, true]);
  });
  it('shows all six items, dims zeros, bumps on increase without rebuilding, opens shop on tap', () => {
    const { c, state, notify } = fakeController();
    const root = document.createElement('div');
    const onTap = vi.fn();
    mountHud(root, c, onTap);
    const bar = root.querySelector('.pill.storage') as HTMLButtonElement;
    const items = () => [...bar.querySelectorAll('.store-item')];
    expect(items()).toHaveLength(6);
    expect(items().map((i) => i.textContent)).toEqual(['0', '0', '0', '0', '0', '0']);
    expect(items().every((i) => i.classList.contains('zero'))).toBe(true);
    expect(items().some((i) => i.classList.contains('bump'))).toBe(false);

    const first = items()[0];
    state.storage.wheat = 3;
    notify();
    expect(items()[0]).toBe(first); // same node: tap-safe
    expect(first.textContent).toBe('3');
    expect(first.classList.contains('zero')).toBe(false);
    expect(first.classList.contains('bump')).toBe(true);
    expect(items()[1].classList.contains('bump')).toBe(false);

    bar.click();
    expect(onTap).toHaveBeenCalledTimes(1);
  });
});

describe('HUD storage bar by level', () => {
  const icons = (root: HTMLElement) => [...root.querySelectorAll('.store-item')];
  it('has 6 items on level 10 and 8 on level 11 (potato after the crops, wool after the products)', () => {
    const { c, state, notify } = fakeController();
    state.level = 10;
    const root = document.createElement('div');
    mountHud(root, c, () => {});
    expect(icons(root)).toHaveLength(6);
    const bar = root.querySelector('.pill.storage');
    state.level = 11;
    state.storage.wool = 2;
    notify();
    expect(root.querySelector('.pill.storage')).toBe(bar); // the bar itself stays (tap target)
    const items = icons(root) as HTMLElement[];
    expect(items).toHaveLength(8);
    expect(items.map((i) => i.dataset.item)).toEqual(['wheat', 'carrot', 'corn', 'pumpkin', 'potato', 'egg', 'milk', 'wool']);
    expect(items[7].textContent).toBe('2');
    expect(items[7].classList.contains('zero')).toBe(false);
  });

  it('shows all 12 items on level 15', () => {
    const { c, state } = fakeController();
    state.level = 15;
    const root = document.createElement('div');
    mountHud(root, c, () => {});
    expect(icons(root)).toHaveLength(12);
  });
});

describe('HUD XP bar', () => {
  it('fills with a two-decimal width and updates when a gain crosses a 0.5% step', () => {
    const { c, state, notify } = fakeController();
    const root = document.createElement('div');
    mountHud(root, c, () => {});
    const fill = root.querySelector('.xp-fill') as HTMLElement;
    state.xp = 18; // 18 / 150 = 12%
    notify();
    expect(fill.style.width).toBe('12.00%');
    state.xp = 19; // 12.666...% -> key 12.5, a new step, so it re-renders
    notify();
    expect(fill.style.width).toBe('12.67%');
  });
});

describe('HUD music button', () => {
  function fakeMusic(on: boolean) {
    let enabled = on;
    const m = {
      unlock: vi.fn(), pause: vi.fn(), resume: vi.fn(), setSeason: vi.fn(),
      setEnabled: vi.fn((v: boolean) => { enabled = v; }),
      isEnabled: () => enabled,
    };
    return m;
  }

  it('shows the speaker state, toggles music on tap (unlocking audio) and saves farma.music', () => {
    const { c } = fakeController();
    const root = document.createElement('div');
    const store = memoryStore();
    const music = fakeMusic(true);
    mountHud(root, c, () => {}, { music, store });
    const b = root.querySelector('button.music') as HTMLButtonElement;
    expect(b).not.toBeNull();
    expect(b.getAttribute('aria-label')).toBe(T.music);
    expect(b.getAttribute('aria-pressed')).toBe('true');
    const img = b.querySelector('img') as HTMLImageElement;
    expect(img.src).toBe(iconUrl('icon-music-on'));

    b.click();
    expect(music.unlock).toHaveBeenCalled();
    expect(music.setEnabled).toHaveBeenLastCalledWith(false);
    expect(store.getItem('farma.music')).toBe('off');
    expect(b.querySelector('img')).toBe(img); // same node, only the picture changes
    expect(img.src).toBe(iconUrl('icon-music-off'));
    expect(b.getAttribute('aria-pressed')).toBe('false');

    b.click();
    expect(music.setEnabled).toHaveBeenLastCalledWith(true);
    expect(store.getItem('farma.music')).toBe('on');
    expect(img.src).toBe(iconUrl('icon-music-on'));
  });

  it('starts with the off icon when music is off, and is absent without a music player', () => {
    const { c } = fakeController();
    const root = document.createElement('div');
    mountHud(root, c, () => {}, { music: fakeMusic(false), store: memoryStore() });
    expect((root.querySelector('button.music img') as HTMLImageElement).src).toBe(iconUrl('icon-music-off'));
    const root2 = document.createElement('div');
    mountHud(root2, c, () => {});
    expect(root2.querySelector('button.music')).toBeNull();
  });
});
