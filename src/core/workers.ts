import { CROPS, MAP_SIZE, WORKERS, WORKER_LOOKS, WORKER_NAMES, XP, YEAR_MS } from './config';
import { addXp, spend } from './economy';
import { cleanName } from './horsecare';
import { newId } from './state';
import type {
  ActionResult, Building, BuildingKind, CropId, Ctx, GameState, Rng, Worker, WorkerCandidate, WorkerJob,
} from './types';

/** Hire slots the barracks gives at the current level (0 without barracks). */
export function workerSlots(s: GameState): number {
  if (!barracksOf(s)) return 0;
  let n = 0;
  for (const slot of WORKERS.slots) if (s.level >= slot.level) n = slot.n;
  return n;
}

export function barracksOf(s: GameState): Building | undefined {
  return s.buildings.find((b) => b.kind === 'barracks');
}

/** The tile in front of the barracks, where workers start and go to sleep (kept on the map). */
export function homeSpot(s: GameState): { x: number; y: number } {
  const b = barracksOf(s);
  if (!b) return { x: 0, y: 0 };
  return { x: Math.min(MAP_SIZE - 1, b.x + 1), y: Math.min(MAP_SIZE - 1, b.y + 2) };
}

/** WORKERS.candidates different names (one rng draw per name, then one per look), unused ones first. */
export function hireCandidates(s: GameState, rng: Rng): WorkerCandidate[] {
  const used = new Set(s.workers.map((w) => w.name));
  const pool = WORKER_NAMES.filter((n) => !used.has(n));
  for (const n of WORKER_NAMES) if (pool.length < WORKERS.candidates && !pool.includes(n)) pool.push(n);
  const pick = <T>(list: T[]): T => list[Math.min(Math.floor(rng.next() * list.length), list.length - 1)];
  const out: WorkerCandidate[] = [];
  while (out.length < WORKERS.candidates) {
    const name = pick(pool);
    pool.splice(pool.indexOf(name), 1);
    out.push({ name, look: pick(WORKER_LOOKS) });
  }
  return out;
}

export function hireWorker(s: GameState, ctx: Ctx, c: WorkerCandidate): ActionResult {
  if (!barracksOf(s)) return { ok: false, reason: 'locked' };
  if (!WORKER_LOOKS.includes(c.look)) return { ok: false, reason: 'invalid' };
  if (s.workers.length >= workerSlots(s)) return { ok: false, reason: 'full' };
  if (!spend(s, WORKERS.wage)) return { ok: false, reason: 'no-money' };
  const home = homeSpot(s);
  s.workers.push({
    id: newId(s, 'w'), name: cleanName(c.name, WORKER_NAMES[0]), look: c.look, contractUntilMs: s.timeMs + YEAR_MS,
    job: null, x: home.x, y: home.y, tx: home.x, ty: home.y, nextActMs: s.timeMs, need: null, working: false,
  });
  addXp(s, ctx, XP.buy);
  return { ok: true };
}

export function renewWorker(s: GameState, ctx: Ctx, id: string): ActionResult {
  const w = s.workers.find((v) => v.id === id);
  if (!w) return { ok: false, reason: 'invalid' };
  if (s.timeMs < w.contractUntilMs) return { ok: false, reason: 'not-ready' };
  if (!spend(s, WORKERS.wage)) return { ok: false, reason: 'no-money' };
  w.contractUntilMs = s.timeMs + YEAR_MS;
  w.need = null;
  addXp(s, ctx, XP.buy);
  return { ok: true };
}

/** No refund. */
export function dismissWorker(s: GameState, ctx: Ctx, id: string): ActionResult {
  void ctx;
  const i = s.workers.findIndex((v) => v.id === id);
  if (i < 0) return { ok: false, reason: 'invalid' };
  s.workers.splice(i, 1);
  return { ok: true };
}

const ANIMAL_KINDS: BuildingKind[] = ['coop', 'barn', 'pen'];
const MILLER_KINDS: BuildingKind[] = ['mill', 'dairy'];

/** Who works at this building or field (by id), if anyone. */
export function workerAt(s: GameState, targetId: string): Worker | undefined {
  return s.workers.find((w) => {
    const j = w.job;
    if (!j) return false;
    return j.kind === 'farmer' ? j.fieldIds.includes(targetId) : j.buildingId === targetId;
  });
}

/** null clears the job. A worker may re-assign themselves onto what they already hold. */
export function assignJob(s: GameState, ctx: Ctx, id: string, job: WorkerJob | null): ActionResult {
  void ctx;
  const w = s.workers.find((v) => v.id === id);
  if (!w) return { ok: false, reason: 'invalid' };
  if (job !== null) {
    if (s.timeMs >= w.contractUntilMs) return { ok: false, reason: 'not-ready' };
    const check = checkJob(s, w, job);
    if (check) return { ok: false, reason: check };
  }
  w.job = job === null ? null : { ...job, ...(job.kind === 'farmer' ? { fieldIds: [...job.fieldIds] } : {}) } as WorkerJob;
  w.need = null;
  w.nextActMs = s.timeMs;
  return { ok: true };
}

function checkJob(s: GameState, w: Worker, job: WorkerJob): 'invalid' | 'locked' | 'occupied' | null {
  const taken = (targetId: string) => {
    const o = workerAt(s, targetId);
    return o !== undefined && o.id !== w.id;
  };
  if (job.kind === 'farmer') {
    const ids = job.fieldIds;
    if (!(job.crop in CROPS) || ids.length < 1 || ids.length > WORKERS.farmerFields) return 'invalid';
    if (new Set(ids).size !== ids.length || !ids.every((f) => s.fields.some((v) => v.id === f))) return 'invalid';
    if (s.level < CROPS[job.crop as CropId].level) return 'locked';
    return ids.some(taken) ? 'occupied' : null;
  }
  const b = s.buildings.find((v) => v.id === job.buildingId);
  const kinds = job.kind === 'animals' ? ANIMAL_KINDS : MILLER_KINDS;
  if (!b || !kinds.includes(b.kind)) return 'invalid';
  return taken(b.id) ? 'occupied' : null;
}

export function contractLeftMs(s: GameState, w: Worker): number {
  return Math.max(0, w.contractUntilMs - s.timeMs);
}
