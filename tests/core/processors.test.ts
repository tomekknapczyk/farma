import { describe, expect, it } from 'vitest';
import { buildBuilding } from '../../src/core/animals';
import { collectProcessor, loadProcessor, processorStatus, updateProcessors } from '../../src/core/processors';
import { tick } from '../../src/core/tick';
import { ctx, expectUnchanged, newTestState } from '../../src/core/testutil';

function procState(kind: 'mill' | 'dairy', patch = {}) {
  const s = newTestState({ level: 13, coins: 5000, parcels: new Array(16).fill(true), ...patch });
  expect(buildBuilding(s, ctx(), kind, 0, 0)).toEqual({ ok: true });
  return { s, id: s.buildings[0].id };
}
function run(s: ReturnType<typeof newTestState>, c: ReturnType<typeof ctx>, ms: number) {
  for (let i = 0; i < ms / 1000; i++) tick(s, c, 1000);
}

describe('processor building', () => {
  it('mill is locked at 11, builds at 12 for 800 with empty proc', () => {
    const l = newTestState({ level: 11, coins: 5000, parcels: new Array(16).fill(true) });
    expectUnchanged(l, () => buildBuilding(l, ctx(), 'mill', 0, 0), 'locked');
    const s = newTestState({ level: 12, coins: 1000, parcels: new Array(16).fill(true) });
    expect(buildBuilding(s, ctx(), 'mill', 0, 0)).toEqual({ ok: true });
    expect(s.coins).toBe(200);
    expect(s.buildings[0].proc).toEqual({ queued: 0, progressMs: 0, ready: 0 });
  });
});

describe('mill', () => {
  it('loads portions limited by stock, produces flour, collects with xp', () => {
    const { s, id } = procState('mill');
    s.storage.wheat = 7;
    const c = ctx();
    expect(loadProcessor(s, c, id, 5)).toEqual({ ok: true, n: 2 });
    expect(s.storage.wheat).toBe(1);
    expect(s.buildings[0].proc!.queued).toBe(2);
    expect(processorStatus(s.buildings[0])).toBe('working');
    run(s, c, 120000);
    expect(s.buildings[0].proc).toMatchObject({ queued: 0, ready: 2 });
    expect(processorStatus(s.buildings[0])).toBe('ready');
    const xp = s.xp;
    c.events.length = 0;
    expect(collectProcessor(s, c, id)).toEqual({ ok: true, n: 2 });
    expect(s.storage.flour).toBe(2);
    expect(s.xp).toBe(xp + 6);
    expect(c.events).toContainEqual({ type: 'gain', x: 0, y: 0, item: 'flour', qty: 2, xp: 6 });
    expectUnchanged(s, () => collectProcessor(s, ctx(), id), 'not-ready');
    expect(processorStatus(s.buildings[0])).toBe('idle');
  });
  it('rejects without input, on full queue, and for non-processors', () => {
    const { s, id } = procState('mill');
    expectUnchanged(s, () => loadProcessor(s, ctx(), id, 1), 'no-item');
    s.storage.wheat = 100;
    expect(loadProcessor(s, ctx(), id, 99)).toEqual({ ok: true, n: 5 });
    expectUnchanged(s, () => loadProcessor(s, ctx(), id, 1), 'full');
    expectUnchanged(s, () => loadProcessor(s, ctx(), 'nope', 1), 'invalid');
    const t = newTestState({ level: 3, coins: 1000, parcels: new Array(16).fill(true) });
    buildBuilding(t, ctx(), 'coop', 0, 0);
    expectUnchanged(t, () => loadProcessor(t, ctx(), t.buildings[0].id, 1), 'invalid');
    expectUnchanged(t, () => collectProcessor(t, ctx(), t.buildings[0].id), 'invalid');
  });
  it('buffer caps at readyCap, stalls, and resumes after collecting', () => {
    const { s, id } = procState('mill');
    s.buildings[0].proc = { queued: 3, progressMs: 0, ready: 10 };
    const c = ctx();
    expect(processorStatus(s.buildings[0])).toBe('full');
    run(s, c, 600000);
    expect(s.buildings[0].proc).toEqual({ queued: 3, progressMs: 0, ready: 10 });
    expect(collectProcessor(s, c, id)).toEqual({ ok: true, n: 10 });
    run(s, c, 60000);
    expect(s.buildings[0].proc).toMatchObject({ queued: 2, ready: 1 });
  });
  it('carries leftover dt into the next portion', () => {
    const { s } = procState('mill');
    s.buildings[0].proc = { queued: 2, progressMs: 50000, ready: 0 };
    updateProcessors(s, ctx(), 20000);
    expect(s.buildings[0].proc).toEqual({ queued: 1, progressMs: 10000, ready: 1 });
  });
});

describe('dairy', () => {
  it('4 milk -> 2 portions -> 2 cheese after 180 s', () => {
    const { s, id } = procState('dairy');
    s.storage.milk = 4;
    const c = ctx();
    expect(loadProcessor(s, c, id, 5)).toEqual({ ok: true, n: 2 });
    expect(s.storage.milk).toBe(0);
    run(s, c, 180000);
    expect(collectProcessor(s, c, id)).toEqual({ ok: true, n: 2 });
    expect(s.storage.cheese).toBe(2);
  });
});
