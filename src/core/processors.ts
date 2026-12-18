import { PRODUCTS, PROCESSORS } from './config';
import { addXp } from './economy';
import type { ActionResult, Building, Ctx, GameState, ProcessorKind } from './types';

function procOf(s: GameState, id: string): { b: Building; kind: ProcessorKind } | null {
  const b = s.buildings.find((x) => x.id === id);
  if (!b || !b.proc || !(b.kind in PROCESSORS)) return null;
  return { b, kind: b.kind as ProcessorKind };
}

/** Moves up to `batches` portions of input from storage into the queue. n = portions added. */
export function loadProcessor(s: GameState, _ctx: Ctx, buildingId: string, batches: number): ActionResult {
  const p = procOf(s, buildingId);
  if (!p) return { ok: false, reason: 'invalid' };
  const def = PROCESSORS[p.kind];
  const proc = p.b.proc!;
  const room = def.queueCap - proc.queued;
  if (room <= 0) return { ok: false, reason: 'full' };
  const k = Math.min(Math.floor(batches), room, Math.floor(s.storage[def.input] / def.inputQty));
  if (!(k >= 1)) return { ok: false, reason: 'no-item' };
  s.storage[def.input] -= k * def.inputQty;
  proc.queued += k;
  return { ok: true, n: k };
}

/** Moves all finished products to storage and awards XP. n = amount collected. */
export function collectProcessor(s: GameState, ctx: Ctx, buildingId: string): ActionResult {
  return collectProcessorBy(s, ctx, buildingId, false);
}

/** collectProcessor's rules; a worker (byWorker) earns no XP and its gain event has no xp. */
export function collectProcessorBy(s: GameState, ctx: Ctx, buildingId: string, byWorker: boolean): ActionResult {
  const p = procOf(s, buildingId);
  if (!p) return { ok: false, reason: 'invalid' };
  const proc = p.b.proc!;
  if (proc.ready <= 0) return { ok: false, reason: 'not-ready' };
  const output = PROCESSORS[p.kind].output;
  const n = proc.ready;
  const xp = n * PRODUCTS[output].xp;
  s.storage[output] += n;
  proc.ready = 0;
  if (byWorker) {
    ctx.events.push({ type: 'gain', x: p.b.x, y: p.b.y, item: output, qty: n });
  } else {
    addXp(s, ctx, xp);
    ctx.events.push({ type: 'gain', x: p.b.x, y: p.b.y, item: output, qty: n, xp });
  }
  return { ok: true, n };
}

export function updateProcessors(s: GameState, _ctx: Ctx, dt: number): void {
  for (const b of s.buildings) {
    if (!b.proc || !(b.kind in PROCESSORS)) continue;
    const def = PROCESSORS[b.kind as ProcessorKind];
    const proc = b.proc;
    if (proc.queued <= 0 || proc.ready >= def.readyCap) continue;
    proc.progressMs += dt;
    while (proc.progressMs >= def.ms && proc.queued > 0 && proc.ready < def.readyCap) {
      proc.progressMs -= def.ms;
      proc.queued -= 1;
      proc.ready += 1;
    }
    if (proc.queued === 0 || proc.ready >= def.readyCap) proc.progressMs = 0;
  }
}

export function processorStatus(b: Building): 'idle' | 'working' | 'ready' | 'full' {
  const proc = b.proc;
  if (!proc || !(b.kind in PROCESSORS)) return 'idle';
  if (proc.ready >= PROCESSORS[b.kind as ProcessorKind].readyCap) return 'full';
  if (proc.ready > 0) return 'ready';
  return proc.queued > 0 ? 'working' : 'idle';
}
