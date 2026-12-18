// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: { Scene: class {} } }));
import { SEASON_MS, TRANSITION_MS, WORKERS, YEAR_MS } from '../../src/core/config';
import type { Worker } from '../../src/core/types';
import { GameController } from '../../src/game/controller';
import { EV_OBJECT_TAP, type FarmScene, type FieldPick, type Tool } from '../../src/game/FarmScene';
import { openBarracksPanel, openWorkerPanel } from '../../src/ui/barracks';
import { closeModal } from '../../src/ui/dom';
import { openBuildingPanel, openProcessorPanel } from '../../src/ui/panels';
import { mountToolbar } from '../../src/ui/toolbar';

function setup(level = 8) {
  const store = { getItem: vi.fn(() => null), setItem: vi.fn() };
  const c = new GameController(store, { speed: 1, seed: 1, debug: false });
  c.state.level = level;
  c.state.coins = 5000;
  c.state.timeMs = 1_000_000;
  c.state.buildings.push({ id: 'bk', kind: 'barracks', x: 10, y: 10, upgraded: false, trough: 0 });
  c.state.buildings.push({ id: 'co', kind: 'coop', x: 14, y: 10, upgraded: false, trough: 0 });
  c.state.buildings.push({ id: 'mi', kind: 'mill', x: 14, y: 14, upgraded: false, trough: 0, proc: { queued: 0, progressMs: 0, ready: 0 } });
  let pick: FieldPick | null = null;
  const handlers: Record<string, (...a: unknown[]) => void> = {};
  const scene = {
    currentTool: 'hand' as Tool,
    setFieldPick: vi.fn((p: FieldPick | null) => { pick = p; }),
    events: { on: (n: string, f: (...a: unknown[]) => void) => { handlers[n] = f; } },
  };
  const notify = () => (c as unknown as { notify(): void }).notify();
  const q = (sel: string) => document.querySelector(sel) as HTMLElement | null;
  const all = (sel: string) => [...document.querySelectorAll(sel)] as HTMLElement[];
  const labels = () => all('.modal .btn-label').map((e) => e.textContent);
  const tap = (label: string) => {
    const b = all('.btn').find((x) => x.querySelector('.btn-label')?.textContent === label);
    if (!b) throw new Error(`no button ${label}: ${labels().join(', ')}`);
    b.click();
  };
  const addWorker = (patch: Partial<Worker> = {}): Worker => {
    const w: Worker = {
      id: `w${c.state.workers.length + 1}`, name: 'Zosia', look: 'hat', contractUntilMs: c.state.timeMs + YEAR_MS, job: null,
      x: 11, y: 12, tx: 11, ty: 12, nextActMs: 0, need: null, working: false, ...patch,
    };
    c.state.workers.push(w);
    return w;
  };
  return { c, scene: scene as unknown as FarmScene, rawScene: scene, getPick: () => pick, handlers, notify, q, all, labels, tap, addWorker };
}

describe('barracks panel', () => {
  afterEach(() => { closeModal(); document.body.replaceChildren(); });

  it('lvl 8 without workers: Zatrudnij -> 3 candidates; picking one costs 1000 and shows the card; no second Zatrudnij', () => {
    const t = setup();
    openBarracksPanel(t.c, t.scene, 'bk');
    expect(t.labels()).toContain('Zatrudnij');
    t.tap('Zatrudnij');
    const cands = t.all('.btn.candidate');
    expect(cands).toHaveLength(WORKERS.candidates);
    const name = cands[1].querySelector('.btn-label')!.textContent!;
    t.notify(); // a live refresh keeps the same candidates
    expect(t.all('.btn.candidate')[1].querySelector('.btn-label')!.textContent).toBe(name);
    t.all('.btn.candidate')[1].click();
    expect(t.c.state.coins).toBe(4000);
    expect(t.c.state.workers.map((w) => w.name)).toEqual([name]);
    expect(t.q('.worker-card .worker-name')!.textContent).toBe(name);
    expect(t.q('.worker-card')!.textContent).toContain('Zostało: 4 pory roku');
    expect(t.labels()).not.toContain('Zatrudnij');
    t.c.dispose();
  });

  it('a need shows together with the seasons left; at contract end only „Koniec umowy”', () => {
    const t = setup(11);
    t.addWorker({ need: 'feed', job: { kind: 'animals', species: 'chicken' } });
    t.addWorker({ name: 'Franek', need: 'input', job: { kind: 'miller' } });
    t.addWorker({ name: 'Hela', contractUntilMs: t.c.state.timeMs, need: 'contract' });
    openBarracksPanel(t.c, t.scene, 'bk');
    const [a, b, c] = t.all('.worker-card');
    expect(a.querySelector('.worker-need')!.textContent).toBe('Brak paszy');
    expect(a.querySelector('.worker-left')!.textContent).toBe('Zostało: 4 pory roku');
    expect(b.querySelector('.worker-need')!.textContent).toBe('Brak zboża');
    expect(b.querySelector('.worker-left')).not.toBeNull();
    expect(c.querySelector('.worker-need')!.textContent).toBe('Koniec umowy');
    expect(c.querySelector('.worker-left')).toBeNull();
    t.c.dispose();
  });

  it('seasons left round up', () => {
    const t = setup();
    t.addWorker({ contractUntilMs: t.c.state.timeMs + SEASON_MS + TRANSITION_MS + 1 });
    openBarracksPanel(t.c, t.scene, 'bk');
    expect(t.q('.worker-card')!.textContent).toContain('Zostało: 2 pory roku');
    t.c.dispose();
  });

  it('contract over: Zostań na rok renews for 1000; Do widzenia dismisses after a confirmation', () => {
    const t = setup(11);
    t.addWorker({ contractUntilMs: t.c.state.timeMs, need: 'contract' });
    t.addWorker({ name: 'Franek', contractUntilMs: t.c.state.timeMs - 5 });
    openBarracksPanel(t.c, t.scene, 'bk');
    expect(t.q('.worker-card')!.textContent).toContain('Koniec umowy');
    t.all('.worker-card')[0].querySelector<HTMLElement>('.btn.stay')!.click();
    expect(t.c.state.coins).toBe(4000);
    expect(t.c.state.workers[0].contractUntilMs).toBe(t.c.state.timeMs + YEAR_MS);
    const bye = () => t.all('.worker-card')[1].querySelector<HTMLElement>('.btn.bye')!;
    bye().click();
    expect(t.c.state.workers).toHaveLength(2); // asks first
    bye().click();
    expect(t.c.state.workers.map((w) => w.name)).toEqual(['Zosia']);
    expect(t.c.state.coins).toBe(4000);
    t.c.dispose();
  });

  it('dismissing during the contract warns that the wage is not returned', () => {
    const t = setup();
    t.addWorker();
    openWorkerPanel(t.c, t.scene, 'w1');
    t.tap('Do widzenia');
    expect(t.q('.btn.bye')!.textContent).toContain('Pensja nie wraca');
    expect(t.c.state.workers).toHaveLength(1);
    (t.q('.btn.bye') as HTMLElement).click();
    expect(t.c.state.workers).toHaveLength(0);
    expect(t.q('.modal')).toBeNull();
    t.c.dispose();
  });

  it('assigning to the coop: the card shows the job icon and the coop panel shows who works there', () => {
    const t = setup();
    t.addWorker({ name: 'Bartek' });
    openWorkerPanel(t.c, t.scene, 'w1');
    t.tap('Opiekun');
    t.tap('Kurnik');
    expect(t.c.state.workers[0].job).toEqual({ kind: 'animals', species: 'chicken' });
    openBarracksPanel(t.c, t.scene, 'bk');
    const card = t.q('.worker-card')!;
    expect(card.querySelector('img.job-icon:not(.off)')).not.toBeNull();
    expect(card.textContent).toContain('Kura'); // v3c: Task 2 — temporary species label
    openBuildingPanel(t.c, t.scene, 'co');
    expect(t.q('.works-here')!.textContent).toBe('Pracuje tu: Bartek');
    openProcessorPanel(t.c, t.scene, 'mi');
    expect(t.q('.works-here')).toBeNull();
    t.c.dispose();
  });

  it('several coops are told apart: ordinal + animal count in the job list, same ordinal on the worker card', () => {
    const t = setup();
    t.c.state.buildings.push({ id: 'co2', kind: 'coop', x: 2, y: 2, upgraded: false, trough: 0 });
    const hen = (id: string, buildingId: string) => ({
      id, species: 'chicken' as const, breed: null, buildingId, youngMsLeft: 0, sick: false, cycleMs: 0,
      productReady: false, treat: false, bornOnFarm: false,
    });
    t.c.state.animals.push(hen('a1', 'co'), hen('a2', 'co2'), hen('a3', 'co2'), hen('a4', 'co2'));
    t.addWorker();
    openWorkerPanel(t.c, t.scene, 'w1');
    t.tap('Opiekun');
    const targets = t.all('.btn.job-target');
    expect(targets.map((b) => b.querySelector('.btn-label')!.textContent)).toEqual(['Kurnik 1', 'Kurnik 2']);
    expect(targets.map((b) => b.querySelector('.job-count')!.textContent)).toEqual(['1', '3']);
    expect(targets[1].querySelector('.job-count img')).not.toBeNull();
    targets[1].click();
    expect(t.c.state.workers[0].job).toEqual({ kind: 'animals', species: 'chicken' }); // v3c: Task 2
    expect(t.q('.worker-top .worker-job')!.textContent).toBe('Kura');
    t.tap('Młynarz');
    expect(t.q('.btn.job-target .btn-label')!.textContent).toBe('Młyn'); // only one mill: no ordinal
    expect(t.q('.btn.job-target .job-count')).toBeNull(); // no animals in a mill
    t.c.dispose();
  });

  it('a building taken by another worker is greyed with their name', () => {
    const t = setup();
    t.addWorker({ name: 'Bartek', job: { kind: 'miller' } });
    t.addWorker({ name: 'Hela' });
    openProcessorPanel(t.c, t.scene, 'mi');
    expect(t.q('.works-here')!.textContent).toBe('Pracuje tu: Bartek');
    openWorkerPanel(t.c, t.scene, 'w2');
    t.tap('Młynarz');
    const mill = t.q('.btn.job-target')!;
    expect(mill.classList.contains('disabled')).toBe(true);
    expect(mill.textContent).toContain('Bartek');
    mill.click();
    expect(t.c.state.workers[1].job).toBeNull();
    t.c.dispose();
  });

  it('farmer: wheat, then 2 fields picked on the map -> assignJob with those fields; others\' fields are refused', () => {
    const t = setup();
    const [f1, f2, f3] = t.c.state.fields;
    t.addWorker();
    t.addWorker({ name: 'Hela', job: { kind: 'farmer', crop: 'wheat', fieldIds: [f3.id] } });
    openWorkerPanel(t.c, t.scene, 'w1');
    t.tap('Rolnik');
    t.tap('Pszenica');
    expect(t.q('.modal')).toBeNull();
    const pick = t.getPick()!;
    expect(pick.max).toBe(WORKERS.farmerFields);
    expect(t.q('.pick-bar')!.textContent).toContain('Stuknij grządki: 0/6');
    pick.onChange([f1.id, f3.id]); // f3 is Hela's
    expect(t.q('.toast')!.textContent).toBe('Tu pracuje Hela');
    expect(t.getPick()!.selected).toEqual([f1.id]);
    t.getPick()!.onChange([f1.id, f2.id]);
    expect(t.q('.pick-bar')!.textContent).toContain('Stuknij grządki: 2/6');
    t.tap('Gotowe');
    expect(t.c.state.workers[0].job).toEqual({ kind: 'farmer', crop: 'wheat', fieldIds: [f1.id, f2.id] });
    expect(t.rawScene.setFieldPick).toHaveBeenLastCalledWith(null);
    expect(t.q('.pick-bar')).toBeNull();
    t.c.dispose();
  });

  it('Odpocznij clears the job', () => {
    const t = setup();
    t.addWorker({ job: { kind: 'animals', species: 'chicken' } });
    openWorkerPanel(t.c, t.scene, 'w1');
    t.tap('Odpocznij');
    expect(t.c.state.workers[0].job).toBeNull();
    t.c.dispose();
  });

  it('tapping the barracks or a worker on the map opens their panels', () => {
    const t = setup();
    t.addWorker({ name: 'Bartek' });
    const root = document.createElement('div');
    document.body.append(root);
    mountToolbar(root, t.c, t.scene);
    t.handlers[EV_OBJECT_TAP]({ kind: 'building', id: 'bk' });
    expect(t.q('.modal h2')!.textContent).toBe('Baraki');
    t.handlers[EV_OBJECT_TAP]({ kind: 'worker', id: 'w1' });
    expect(t.q('.modal h2')!.textContent).toBe('Bartek');
    t.c.dispose();
  });
});
