// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: { Scene: class {} } }));
import { GameController } from '../../src/game/controller';
import { closeModal } from '../../src/ui/dom';
import { openOrders } from '../../src/ui/orders';

function setup() {
  const store = { getItem: vi.fn(() => null), setItem: vi.fn() };
  const c = new GameController(store, { speed: 1, seed: 1, debug: false });
  c.state.level = 15;
  c.state.orders = [
    { id: 'o1', items: { wheat: 10, egg: 5 }, coins: 120, xp: 30 },
    { id: 'o2', items: { carrot: 50 }, coins: 450, xp: 150 },
  ];
  c.state.storage.wheat = 10;
  c.state.storage.egg = 2;
  openOrders(c);
  const notify = () => (c as unknown as { notify(): void }).notify();
  const cards = () => [...document.querySelectorAll('.order-card')] as HTMLElement[];
  return { c, notify, cards };
}

describe('order board', () => {
  afterEach(() => { closeModal(); document.body.replaceChildren(); });

  it('"Oddaj" is off while items are missing, on when complete, and the card goes away after it', async () => {
    const { c, notify, cards } = setup();
    expect(cards()).toHaveLength(2);
    const give = () => cards()[0].querySelector('.btn.order-give') as HTMLButtonElement;
    expect(cards()[0].textContent).toContain('2/5'); // have/need
    expect(give().classList.contains('disabled')).toBe(true);
    const coins = c.state.coins;
    give().click();
    expect(c.state.coins).toBe(coins); // nothing happens

    c.state.storage.egg = 5;
    notify();
    expect(give().classList.contains('disabled')).toBe(false);
    give().click();
    await new Promise((r) => setTimeout(r, 0));
    expect(c.state.coins).toBe(coins + 120);
    expect(c.state.storage.egg).toBe(0);
    expect(cards()).toHaveLength(1);
    expect(cards()[0].textContent).toContain('0/50');
    c.dispose();
  });

  it('"Odrzuć" removes an order; an empty board says "Brak zamówień"', async () => {
    const { c, cards } = setup();
    for (let i = 0; i < 2; i++) {
      (cards()[0].querySelector('.btn.order-drop') as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(c.state.orders).toHaveLength(0);
    expect(document.querySelector('.modal-body')?.textContent).toContain('Brak zamówień');
    c.dispose();
  });
});
