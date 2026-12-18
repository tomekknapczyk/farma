// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: { Scene: class {} } }));
type Launch = { horseId: string; mode?: string; kind?: string; onFinish(score: number, max: number): void; onCancel(): void };
const launches: { data: Launch; modalOpen: boolean }[] = [];
vi.mock('../../src/game/launch', () => ({
  launchJump: (_scene: unknown, data: never) => { launches.push({ data, modalOpen: !!document.querySelector('.backdrop') }); },
  launchTraining: (_scene: unknown, data: never) => { launches.push({ data, modalOpen: !!document.querySelector('.backdrop') }); },
}));
import { SEASON_MS, TRAINING, TRANSITION_MS } from '../../src/core/config';
import { newHorseFields } from '../../src/core/state';
import type { Animal } from '../../src/core/types';
import { GameController } from '../../src/game/controller';
import type { FarmScene } from '../../src/game/FarmScene';
import { openArenaPanel } from '../../src/ui/arena';
import { closeModal } from '../../src/ui/dom';
import { openBuildingPanel } from '../../src/ui/panels';

const PHASE = SEASON_MS + TRANSITION_MS;

function setup() {
  launches.length = 0;
  const store = { getItem: vi.fn(() => null), setItem: vi.fn() };
  const c = new GameController(store, { speed: 1, seed: 1, debug: false });
  c.state.level = 6;
  c.state.timeMs = 1000; // year 0, spring
  c.state.buildings.push({ id: 'st', kind: 'stable', x: 0, y: 0, upgraded: false, trough: 0 });
  c.state.buildings.push({ id: 'ar', kind: 'arena', x: 4, y: 0, upgraded: false, trough: 0 });
  const horse = (id: string, name: string, patch: Partial<Animal> = {}): Animal => {
    const a: Animal = {
      id, species: 'horse', breed: 'pony', buildingId: 'st', youngMsLeft: 0, sick: false, cycleMs: -1,
      productReady: false, treat: false, bornOnFarm: false, ...newHorseFields(id, 3, name), ...patch,
    };
    c.state.animals.push(a);
    return a;
  };
  const q = (sel: string) => document.querySelector(sel) as HTMLElement;
  return { c, horse, q };
}

describe('arena panel', () => {
  afterEach(() => { closeModal(); document.body.replaceChildren(); });

  it('lists horses; foals and sick ones are greyed with the reason; resting ones show the time', () => {
    const { c, horse, q } = setup();
    horse('h1', 'Iskra');
    horse('h2', 'Kropka', { youngMsLeft: 5000 });
    horse('h3', 'Grom', { sick: true });
    horse('h4', 'Wicher', { trainAtMs: 61_000 });
    openArenaPanel(c, {} as FarmScene, 'ar');
    const cards = [...document.querySelectorAll('.btn.arena-horse')] as HTMLElement[];
    expect(cards.map((b) => b.querySelector('.btn-label')?.textContent)).toEqual(['Iskra', 'Kropka', 'Grom', 'Wicher']);
    expect(cards[0].classList.contains('active')).toBe(true);
    expect(cards[1].classList.contains('disabled')).toBe(true);
    expect(cards[1].textContent).toContain('Jeszcze młode');
    expect(cards[2].textContent).toContain('Najpierw weterynarz');
    expect(cards[3].textContent).toContain('Odpoczywa 1:00');
    cards[3].click();
    expect(q('.btn.arena-train').classList.contains('disabled')).toBe(true);
    c.dispose();
  });

  it('shows the four trainings with icons: Skoki, Slalom, Cross, Przysmaki', () => {
    const { c, horse } = setup();
    horse('h1', 'Iskra');
    openArenaPanel(c, {} as FarmScene, 'ar');
    const btns = [...document.querySelectorAll('.btn.arena-train')] as HTMLElement[];
    expect(btns.map((b) => b.querySelector('.btn-label')?.textContent)).toEqual(['Skoki', 'Slalom', 'Cross', 'Przysmaki']);
    for (const b of btns) {
      expect(b.querySelector('img.btn-icon')).not.toBeNull();
      expect(b.classList.contains('disabled')).toBe(false);
    }
    c.dispose();
  });

  it('„Slalom” launches the slalom training; onFinish(5, 10) books 4 points (skill and XP)', () => {
    const { c, horse, q } = setup();
    const a = horse('h1', 'Iskra');
    openArenaPanel(c, {} as FarmScene, 'ar');
    const xp0 = c.state.xp;
    q('.btn.arena-train.train-slalom').click();
    expect(launches).toHaveLength(1);
    expect(launches[0].modalOpen).toBe(false);
    expect(launches[0].data).toMatchObject({ horseId: 'h1', kind: 'slalom' });
    launches[0].data.onFinish(5, 10);
    expect(a.skill).toBe(4);
    expect(c.state.xp - xp0).toBe(4);
    expect(document.querySelector('.toast')?.textContent ?? '').toContain('Punkty: 4/8');
    c.dispose();
  });

  it('the rest after any training blocks all four trainings', () => {
    const { c, horse, q } = setup();
    horse('h1', 'Iskra');
    openArenaPanel(c, {} as FarmScene, 'ar');
    q('.btn.arena-train.train-treats').click();
    expect(launches[0].data).toMatchObject({ horseId: 'h1', kind: 'treats' });
    launches[0].data.onFinish(12, 12);
    const btns = [...document.querySelectorAll('.btn.arena-train')] as HTMLElement[];
    expect(btns).toHaveLength(4);
    for (const b of btns) expect(b.classList.contains('disabled')).toBe(true);
    expect(q('.arena-rest').textContent).toContain('Odpoczywa 15:00');
    q('.btn.arena-train.train-cross').click();
    expect(launches).toHaveLength(1);
    c.dispose();
  });

  it('a training left with „Wyjdź” consumes nothing', () => {
    const { c, horse, q } = setup();
    const a = horse('h1', 'Iskra');
    openArenaPanel(c, {} as FarmScene, 'ar');
    q('.btn.arena-train.train-cross').click();
    launches[0].data.onCancel();
    expect(a.skill).toBe(0);
    expect(a.trainAtMs ?? 0).toBe(0);
    expect(q('.btn.arena-train.train-cross').classList.contains('disabled')).toBe(false);
    c.dispose();
  });

  it('Skoki closes the panel, runs the jumps and books points', () => {
    const { c, horse, q } = setup();
    const a = horse('h1', 'Iskra');
    openArenaPanel(c, {} as FarmScene, 'ar');
    q('.btn.arena-train.train-jumps').click();
    expect(launches).toHaveLength(1);
    expect(launches[0].modalOpen).toBe(false);
    expect(launches[0].data).toMatchObject({ horseId: 'h1', kind: 'jumps' });
    launches[0].data.onFinish(6, 8);
    expect(a.skill).toBe(6);
    expect(a.trainAtMs).toBe(c.state.timeMs + TRAINING.restMs);
    expect(document.querySelector('.btn.arena-train')).not.toBeNull(); // panel back
    c.dispose();
  });

  it('the max comes from the scene: 13 of 13 → 8 points, 6 of 13 → 4', () => {
    const { c, horse, q } = setup();
    const a = horse('h1', 'Iskra', { skill: 100 });
    openArenaPanel(c, {} as FarmScene, 'ar');
    q('.btn.arena-train').click();
    launches[0].data.onFinish(13, 13);
    expect(a.skill).toBe(108);
    a.trainAtMs = 0;
    closeModal();
    openArenaPanel(c, {} as FarmScene, 'ar');
    q('.btn.arena-train').click();
    launches[1].data.onFinish(6, 13); // round(8 * 6 / 13) = 4
    expect(a.skill).toBe(112);
    c.dispose();
  });

  it('competition: start -> run -> result screen with the place, prize and five scores', () => {
    const { c, horse, q } = setup();
    horse('h1', 'Iskra', { skill: 100 });
    openArenaPanel(c, {} as FarmScene, 'ar');
    expect(q('.competition .section-head').textContent).toContain('Zawody: Wiosna');
    q('.btn.comp-start').click();
    expect(c.state.competition).toEqual({ year: 0, season: 'spring', done: false });
    expect(launches[0].data.mode).toBe('competition');
    expect(launches[0].modalOpen).toBe(false);
    launches[0].data.onFinish(12, 12);
    expect(c.state.trophies).toHaveLength(1);
    const place = c.state.trophies[0].place;
    expect(q('.result-place').textContent).toBe(`${place}. miejsce!`);
    const rows = document.querySelectorAll('.score-row');
    expect(rows).toHaveLength(5);
    expect(document.querySelector('.score-row.me .score-name')?.textContent).toBe('Iskra');
    expect([...rows].findIndex((r) => r.classList.contains('me'))).toBe(place - 1);
    c.dispose();
  });

  it('competition done this season -> the button is off („Odbyte”)', () => {
    const { c, horse, q } = setup();
    horse('h1', 'Iskra');
    c.state.competition = { year: 0, season: 'spring', done: true };
    openArenaPanel(c, {} as FarmScene, 'ar');
    const go = q('.btn.comp-go');
    expect(go.classList.contains('disabled')).toBe(true);
    expect(go.textContent).toContain('Odbyte');
    go.click();
    expect(launches).toHaveLength(0);
    c.dispose();
  });

  it('left mid-run: „Dokończ zawody” in the same season, shown as missed after it', () => {
    const { c, horse, q } = setup();
    horse('h1', 'Iskra');
    openArenaPanel(c, {} as FarmScene, 'ar');
    q('.btn.comp-start').click();
    launches[0].data.onCancel();
    const fin = q('.btn.comp-finish');
    expect(fin.textContent).toContain('Dokończ zawody');
    fin.click();
    expect(launches).toHaveLength(2);
    launches[1].data.onCancel();
    c.state.timeMs += PHASE; // summer
    closeModal();
    openArenaPanel(c, {} as FarmScene, 'ar');
    expect(q('.comp-missed').textContent).toBe('Przegapione zawody');
    expect(q('.btn.comp-start').classList.contains('disabled')).toBe(false);
    c.dispose();
  });

  it('tapping the arena opens this panel; the stable shows the trophy cabinet', () => {
    const { c, horse, q } = setup();
    horse('h1', 'Iskra');
    c.state.rosettes.gold = 2;
    c.state.trophies.push({ id: 't1', year: 0, season: 'autumn', place: 1, horseName: 'Iskra' });
    openBuildingPanel(c, {} as FarmScene, 'ar');
    expect(q('.btn.arena-train')).not.toBeNull();
    openBuildingPanel(c, {} as FarmScene, 'st');
    expect(q('.cabinet .rosette-gold').textContent).toBe('×2');
    expect(q('.trophy-row').textContent).toBe('Iskra — Jesień, rok 1 — 1. miejsce');
    expect(q('.comp-last')).toBeNull();
    c.dispose();
  });

  it('„Dokończ zawody” rides the horse that started; „Super!” goes back to the arena', () => {
    const { c, horse, q } = setup();
    horse('h1', 'Iskra');
    horse('h2', 'Grom');
    openArenaPanel(c, {} as FarmScene, 'ar');
    q('.btn.comp-start').click();
    launches[0].data.onCancel();
    ([...document.querySelectorAll('.btn.arena-horse')] as HTMLElement[])[1].click(); // pick Grom
    expect(q('.btn.comp-finish').textContent).toContain('Iskra');
    q('.btn.comp-finish').click();
    expect(launches[1].data.horseId).toBe('h1');
    launches[1].data.onFinish(10, 12);
    expect(c.state.trophies[0].horseName).toBe('Iskra');
    q('.btn.result-ok').click();
    expect(document.querySelector('.btn.arena-train')).not.toBeNull();
    c.dispose();
  });

  it('after an import / new game the old starter is forgotten: „Dokończ zawody” rides the current pick', () => {
    const { c, horse, q } = setup();
    horse('h1', 'Iskra');
    openArenaPanel(c, {} as FarmScene, 'ar');
    q('.btn.comp-start').click();
    launches[0].data.onCancel();
    closeModal();
    // a different farm with an open competition this season and a horse that reuses the id h1
    c.reset(1);
    c.state.level = 6;
    c.state.timeMs = 1000;
    c.state.buildings.push({ id: 'st', kind: 'stable', x: 0, y: 0, upgraded: false, trough: 0 });
    c.state.buildings.push({ id: 'ar', kind: 'arena', x: 4, y: 0, upgraded: false, trough: 0 });
    c.state.competition = { year: 0, season: 'spring', done: false };
    horse('h1', 'Grom');
    horse('h2', 'Mewa');
    openArenaPanel(c, {} as FarmScene, 'ar');
    ([...document.querySelectorAll('.btn.arena-horse')] as HTMLElement[])[1].click(); // pick Mewa
    expect(q('.btn.comp-finish').textContent).toContain('Mewa');
    q('.btn.comp-finish').click();
    expect(launches[1].data.horseId).toBe('h2');
    launches[1].data.onFinish(10, 12);
    expect(c.state.trophies[0].horseName).toBe('Mewa');
    c.dispose();
  });
});
