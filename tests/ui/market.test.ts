// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: { Scene: class {} } }));
import { SEASON_MS, TRANSITION_MS } from '../../src/core/config';
import { GameController } from '../../src/game/controller';
import type { FarmScene } from '../../src/game/FarmScene';
import { closeModal } from '../../src/ui/dom';
import { openShop } from '../../src/ui/shop';

const PHASE = SEASON_MS + TRANSITION_MS;

function setup(timeMs: number) {
  const store = { getItem: vi.fn(() => null), setItem: vi.fn() };
  const c = new GameController(store, { speed: 1, seed: 1, debug: false });
  c.state.level = 5;
  c.state.coins = 500;
  c.state.timeMs = timeMs;
  openShop(c, {} as FarmScene, 'market');
  const row = (crop: string) => [...document.querySelectorAll('.buy-row')]
    .find((r) => r.querySelector('img')?.getAttribute('src') !== null && r.getAttribute('data-crop') === crop) as HTMLElement;
  return { c, row };
}

describe('market tab', () => {
  afterEach(() => { closeModal(); document.body.replaceChildren(); });

  it('in winter wheat costs 12 with the winter badge; „Kup 10” takes 120 coins', () => {
    const { c, row } = setup(3 * PHASE + 1000);
    const wheat = row('wheat');
    expect(wheat.querySelector('.market-price')?.textContent).toBe('12');
    expect(wheat.querySelector('.season-badge.winter')?.textContent).toBe('Drożej zimą');
    (wheat.querySelector('.btn.q-plus10') as HTMLElement).click();
    const go = wheat.querySelector('.btn.buy-go') as HTMLElement;
    expect(go.textContent).toBe('Kup 10 → 120');
    const wheat0 = c.state.storage.wheat;
    go.click();
    expect(c.state.coins).toBe(380);
    expect(c.state.storage.wheat).toBe(wheat0 + 10);
    expect(go.textContent).toBe('Kup 0 → 0');
    c.dispose();
  });

  it('in season: no badge, double price; locked crops are not listed; „Za tyle monet” fills what the coins buy', () => {
    const { c, row } = setup(1000); // spring
    const wheat = row('wheat');
    expect(wheat.querySelector('.market-price')?.textContent).toBe('8');
    expect(wheat.querySelector('.season-badge')).toBeNull();
    expect(row('strawberry')).toBeUndefined(); // level 5: not unlocked yet
    (wheat.querySelector('.btn.q-afford') as HTMLElement).click();
    expect((wheat.querySelector('input') as HTMLInputElement).value).toBe('62');
    c.dispose();
  });

  it('a purchase that fails (too few coins) keeps the chosen amount', () => {
    const { c, row } = setup(3 * PHASE + 1000);
    c.state.coins = 50;
    const wheat = row('wheat');
    (wheat.querySelector('.btn.q-plus10') as HTMLElement).click();
    const go = wheat.querySelector('.btn.buy-go') as HTMLElement;
    expect(go.classList.contains('short')).toBe(true);
    go.click();
    expect(c.state.coins).toBe(50);
    expect((wheat.querySelector('input') as HTMLInputElement).value).toBe('10');
    expect(go.textContent).toBe('Kup 10 → 120');
    c.dispose();
  });

  it('market and gear tabs are locked below their level', () => {
    const store = { getItem: vi.fn(() => null), setItem: vi.fn() };
    const c = new GameController(store, { speed: 1, seed: 1, debug: false });
    c.state.level = 1;
    openShop(c, {} as FarmScene, 'buy');
    const tab = (t: string) => document.querySelector(`.btn.tab-${t}`) as HTMLElement;
    expect(tab('market').classList.contains('locked')).toBe(true);
    expect(tab('gear').textContent).toContain('Od poziomu 5');
    tab('market').click();
    expect(document.querySelector('.buy-row')).toBeNull();
    c.dispose();
  });

  it('gear tab: buys a blanket for coins, then shows „Kupione”; gold costs rosettes', () => {
    const store = { getItem: vi.fn(() => null), setItem: vi.fn() };
    const c = new GameController(store, { speed: 1, seed: 1, debug: false });
    c.state.level = 5;
    c.state.coins = 500;
    openShop(c, {} as FarmScene, 'gear');
    const card = (id: string) => document.querySelector(`.btn.gear-${id}`) as HTMLElement;
    expect(card('blanket-blue').textContent).toBe('150');
    expect(card('blanket-gold').querySelector('.rosette-price')?.textContent).toBe('1');
    card('blanket-blue').click();
    expect(c.state.ownedGear).toEqual(['blanket-blue']);
    expect(c.state.coins).toBe(350);
    expect(card('blanket-blue').textContent).toBe('Kupione');
    card('blanket-blue').click();
    expect(c.state.coins).toBe(350);
    c.dispose();
  });
});
