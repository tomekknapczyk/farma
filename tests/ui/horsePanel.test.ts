// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: { Scene: class {} } }));
import { HORSE_CARE, HORSE_NAMES } from '../../src/core/config';
import { newHorseFields } from '../../src/core/state';
import type { Animal } from '../../src/core/types';
import { GameController } from '../../src/game/controller';
import type { FarmScene } from '../../src/game/FarmScene';
import { closeModal } from '../../src/ui/dom';
import { openHorsePanel } from '../../src/ui/horse';
import '../../src/ui/panels'; // fills nav.openBuildingPanel (the way back to the stable), as the toolbar does in the app
import { askName, clearNamePrompts, onBornEvent } from '../../src/ui/namePrompt';
import { openShop } from '../../src/ui/shop';

function setup(patch: Partial<Animal> = {}) {
  const store = { getItem: vi.fn(() => null), setItem: vi.fn() };
  const c = new GameController(store, { speed: 1, seed: 1, debug: false });
  c.state.level = 5;
  c.state.timeMs = 10_000_000;
  c.state.buildings.push({ id: 'st', kind: 'stable', x: 0, y: 0, upgraded: false, trough: 0 });
  const a: Animal = {
    id: 'h1', species: 'horse', breed: 'pony', buildingId: 'st', youngMsLeft: 0, sick: false, cycleMs: -1,
    productReady: false, treat: false, bornOnFarm: false, ...newHorseFields('h1', 1, 'Iskra'), ...patch,
  };
  c.state.animals.push(a);
  const notify = () => (c as unknown as { notify(): void }).notify();
  const q = (sel: string) => document.querySelector(sel) as HTMLElement;
  return { c, a, notify, q };
}

const fire = (t: EventTarget, type: string, x = 0, y = 0, timeStamp?: number) => {
  const e = new Event(type, { bubbles: true }) as Event & Record<string, unknown>;
  Object.defineProperty(e, 'clientX', { value: x });
  Object.defineProperty(e, 'clientY', { value: y });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  if (timeStamp !== undefined) Object.defineProperty(e, 'timeStamp', { value: timeStamp });
  t.dispatchEvent(e);
};

describe('horse panel', () => {
  afterEach(() => { closeModal(); clearNamePrompts(); document.body.replaceChildren(); });

  it('Szczotka is on after the rest, off with the time left before', () => {
    const { c, a, notify, q } = setup();
    openHorsePanel(c, {} as FarmScene, 'h1');
    expect(q('.btn.care-brush').classList.contains('disabled')).toBe(false);
    a.careAtMs!.brush = c.state.timeMs + 90_000;
    notify();
    const brush = q('.btn.care-brush');
    expect(brush.classList.contains('disabled')).toBe(true);
    expect(brush.textContent).toContain('1:30');
    c.dispose();
  });

  it('sick: brushing and hooves say „Najpierw weterynarz”', () => {
    const { c, q } = setup({ sick: true });
    openHorsePanel(c, {} as FarmScene, 'h1');
    for (const k of ['care-brush', 'care-hooves']) {
      expect(q(`.btn.${k}`).classList.contains('disabled')).toBe(true);
      expect(q(`.btn.${k}`).textContent).toContain('Najpierw weterynarz');
    }
    c.dispose();
  });

  it('brushing: 2 s of moving with the finger down fills the meter and brushes (+1 heart, rest starts)', () => {
    const { c, a, q } = setup();
    openHorsePanel(c, {} as FarmScene, 'h1');
    q('.btn.care-brush').click();
    const hero = q('.horse-hero');
    fire(hero, 'pointerdown', 10, 10, 0);
    // holding still does not count
    fire(hero, 'pointermove', 10, 10, 80);
    expect(a.happiness).toBe(1);
    let t = 80;
    for (let i = 0; i < 19; i++) { t += 100; fire(hero, 'pointermove', 20 + (i % 2) * 20, 10, t); }
    expect(q('.brush-meter .meter-fill').style.width).toBe('95%');
    expect(a.happiness).toBe(1);
    fire(hero, 'pointermove', 50, 10, t + 100);
    expect(a.happiness).toBe(2);
    expect(a.careAtMs!.brush).toBe(c.state.timeMs + HORSE_CARE.brushCooldownMs);
    c.dispose();
  });

  it('hooves: the four lit hooves tapped in order clean them; a wrong one is ignored', () => {
    const { c, a, q } = setup();
    openHorsePanel(c, {} as FarmScene, 'h1');
    q('.btn.care-hooves').click();
    q('.btn.hoof-2').click(); // not lit yet
    expect(q('.btn.hoof-0').classList.contains('lit')).toBe(true);
    for (let i = 0; i < 3; i++) q(`.btn.hoof-${i}`).click();
    expect(a.happiness).toBe(1);
    q('.btn.hoof-3').click();
    expect(a.happiness).toBe(1.5);
    expect(document.querySelector('.hooves')).toBeNull();
    c.dispose();
  });

  it('wears owned gear in a slot and clears it', () => {
    const { c, a, q } = setup();
    c.state.ownedGear.push('blanket-blue');
    openHorsePanel(c, {} as FarmScene, 'h1');
    q('.btn.slot-blanket').click();
    q('.btn.gear-blanket-blue').click();
    expect(a.outfit!.blanket).toBe('blanket-blue');
    q('.btn.slot-blanket').click();
    q('.btn.gear-pick.none').click();
    expect(a.outfit!.blanket).toBeNull();
    c.dispose();
  });
});

describe('name prompt', () => {
  afterEach(() => { closeModal(); clearNamePrompts(); document.body.replaceChildren(); });

  it('typing „Burza” and OK names the horse', () => {
    const { c, a } = setup();
    askName(c, 'h1');
    const input = document.querySelector('.name-card input') as HTMLInputElement;
    expect(input.value).toBe('Iskra');
    input.value = 'Burza';
    (document.querySelector('.btn.name-ok') as HTMLElement).click();
    expect(a.name).toBe('Burza');
    expect(document.querySelector('.name-card')).toBeNull();
    c.dispose();
  });

  it('empty -> the suggestion; „Losuj” fills a listed name', () => {
    const { c, a } = setup();
    askName(c, 'h1');
    const input = document.querySelector('.name-card input') as HTMLInputElement;
    (document.querySelector('.btn.name-random') as HTMLElement).click();
    expect(HORSE_NAMES).toContain(input.value);
    const shown = input.placeholder;
    expect(HORSE_NAMES).toContain(shown);
    input.value = '   ';
    (document.querySelector('.btn.name-ok') as HTMLElement).click();
    expect(a.name).toBe(shown);
    c.dispose();
  });

  it('the field keeps its node, focus and text while the game re-renders the open horse panel', () => {
    const { c, a, notify } = setup();
    openHorsePanel(c, {} as FarmScene, 'h1');
    (document.querySelector('.btn.rename') as HTMLElement).click();
    const input = document.querySelector('.name-card input') as HTMLInputElement;
    input.focus();
    input.value = 'Wich';
    a.happiness = 2.5; // panel key changes -> re-render
    notify();
    expect(document.querySelector('.name-card input')).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('Wich');
    c.dispose();
  });

  it('queues: a born foal waits until the first prompt is done; other species are ignored', () => {
    const { c } = setup();
    c.state.animals.push({ ...c.state.animals[0], id: 'h2', youngMsLeft: 1000, ...newHorseFields('h2', 2, 'Kropka') });
    c.state.animals.push({ id: 'k1', species: 'chicken', breed: null, buildingId: 'x', youngMsLeft: 0, sick: false, cycleMs: -1, productReady: false, treat: false, bornOnFarm: true });
    askName(c, 'h1');
    onBornEvent(c, { type: 'born', animalId: 'k1' });
    onBornEvent(c, { type: 'born', animalId: 'h2' });
    expect(document.querySelectorAll('.name-card').length).toBe(1);
    (document.querySelector('.btn.name-ok') as HTMLElement).click();
    expect((document.querySelector('.name-card input') as HTMLInputElement).value).toBe('Kropka');
    (document.querySelector('.name-card .btn.close') as HTMLElement).click();
    expect(document.querySelector('.name-card')).toBeNull();
    c.dispose();
  });

  it('buying a horse in the shop asks for its name (the shop stays open)', () => {
    const { c } = setup();
    c.state.coins = 5000;
    openShop(c, {} as FarmScene, 'buy');
    const pony = [...document.querySelectorAll('.btn.card')].find((b) => b.textContent?.startsWith('Kuc')) as HTMLElement;
    pony.click();
    expect(c.state.animals.filter((a) => a.species === 'horse')).toHaveLength(2);
    expect(document.querySelector('.name-card')).not.toBeNull();
    expect(document.querySelector('.backdrop')).not.toBeNull();
    c.dispose();
  });

  it('import / new game drops queued prompts and closes the card; a same-id horse of the new farm keeps its name', () => {
    const { c } = setup();
    c.state.animals.push({ ...c.state.animals[0], id: 'h2', ...newHorseFields('h2', 1, 'Kropka') });
    askName(c, 'h1');
    askName(c, 'h2');
    const notify = () => (c as unknown as { notify(): void }).notify();
    c.reset(1); // generation++ and notify
    expect(document.querySelector('.name-card')).toBeNull();
    // the new farm reuses the ids
    for (const [id, name] of [['h1', 'Grom'], ['h2', 'Mewa']]) {
      c.state.animals.push({
        id, species: 'horse', breed: 'pony', buildingId: 'st', youngMsLeft: 0, sick: false, cycleMs: -1,
        productReady: false, treat: false, bornOnFarm: false, ...newHorseFields(id, 1, name),
      });
    }
    notify();
    expect(document.querySelector('.name-card')).toBeNull();
    expect(c.state.animals.filter((a) => a.species === 'horse').map((a) => a.name)).toEqual(['Grom', 'Mewa']);
    askName(c, 'h1'); // prompts for the new farm still work
    expect((document.querySelector('.name-card input') as HTMLInputElement).value).toBe('Grom');
    c.dispose();
  });

  it('the stable herd shows horse names; the horse panel has a labelled way back to the stable', () => {
    const { c } = setup();
    openHorsePanel(c, {} as FarmScene, 'h1');
    expect((document.querySelector('.btn.to-stable') as HTMLElement).textContent).toBe('Do stajni');
    (document.querySelector('.btn.to-stable') as HTMLElement).click();
    expect((document.querySelector('.herd .btn.animal') as HTMLElement).textContent).toBe('Iskra');
    c.dispose();
  });
});
