import { BUILDINGS, CROPS, MAP_SIZE, PROCESSORS, WORKERS, WORKER_LOOKS, WORKER_NAMES, XP, YEAR_MS } from './config';
import { collectProductBy, fillTroughBy, troughCap } from './animals';
import { canPlantNow, harvestBy, isReady, plantBy, water } from './crops';
import { addXp, spend } from './economy';
import { cleanName } from './horsecare';
import { collectProcessorBy, loadProcessor } from './processors';
import { newId } from './state';
import type {
  ActionResult, Building, BuildingKind, CropId, Ctx, Field, GameState, ProcessorKind, Rng, Worker, WorkerCandidate,
  WorkerJob, WorkerNeed,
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
  return b ? homeSpotOf(b) : { x: 0, y: 0 };
}

/** homeSpot for a given barracks position (also used by the save repair, which has no GameState yet). */
export function homeSpotOf(b: { x: number; y: number }): { x: number; y: number } {
  return { x: Math.min(MAP_SIZE - 1, b.x + 1), y: Math.min(MAP_SIZE - 1, b.y + 2) };
}

/**
 * WORKERS.candidates different names (unused ones first) with pairwise different looks; per candidate one rng
 * draw for the name, then one for the look (from the looks not yet given out in this draw).
 */
export function hireCandidates(s: GameState, rng: Rng): WorkerCandidate[] {
  const used = new Set(s.workers.map((w) => w.name));
  const pool = WORKER_NAMES.filter((n) => !used.has(n));
  for (const n of WORKER_NAMES) if (pool.length < WORKERS.candidates && !pool.includes(n)) pool.push(n);
  const pick = <T>(list: T[]): T => list[Math.min(Math.floor(rng.next() * list.length), list.length - 1)];
  const looks = [...WORKER_LOOKS];
  const out: WorkerCandidate[] = [];
  while (out.length < WORKERS.candidates) {
    const name = pick(pool);
    pool.splice(pool.indexOf(name), 1);
    const look = looks.length > 0 ? pick(looks) : pick(WORKER_LOOKS);
    looks.splice(looks.indexOf(look), 1);
    out.push({ name, look });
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

/** Building kinds a building job may point at; null for farmer or an unknown kind (corrupt data). */
function buildingKindsFor(kind: string): BuildingKind[] | null {
  if (kind === 'animals') return ANIMAL_KINDS;
  if (kind === 'miller') return MILLER_KINDS;
  return null;
}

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
    if (!Object.hasOwn(CROPS, job.crop) || ids.length < 1 || ids.length > WORKERS.farmerFields) return 'invalid';
    if (new Set(ids).size !== ids.length || !ids.every((f) => s.fields.some((v) => v.id === f))) return 'invalid';
    if (s.level < CROPS[job.crop as CropId].level) return 'locked';
    return ids.some(taken) ? 'occupied' : null;
  }
  const kinds = buildingKindsFor(job.kind);
  const b = s.buildings.find((v) => v.id === job.buildingId);
  if (!kinds || !b || !kinds.includes(b.kind)) return 'invalid';
  return taken(b.id) ? 'occupied' : null;
}

export function contractLeftMs(s: GameState, w: Worker): number {
  return Math.max(0, w.contractUntilMs - s.timeMs);
}

// ---- walking and working (spec 4.2, 4.3) ----

const ROUND_MS: Record<WorkerJob['kind'], number> = {
  animals: WORKERS.animalsRoundMs, miller: WORKERS.millerRoundMs, farmer: WORKERS.farmerStepMs,
};
/** Sideways steps a keeper/miller takes in front of the building, one per round (a little stroll). */
const WANDER = [0, -0.5, 0.5];

/**
 * Called by tick after updateProcessors. Workers walk straight to their target and work only while standing
 * there. They never earn XP; their gain events carry no xp.
 */
export function updateWorkers(s: GameState, ctx: Ctx, dt: number): void {
  for (const w of s.workers) {
    if (w.job && !jobStillValid(s, w.job)) w.job = null;
    const job = w.job;
    const expired = s.timeMs >= w.contractUntilMs;
    if (expired || !job) {
      goHome(s, w, expired ? 'contract' : null);
      walk(w, dt);
      continue;
    }
    if (w.working && s.timeMs >= w.nextActMs - ROUND_MS[job.kind] + WORKERS.workMs) w.working = false;
    if (job.kind === 'farmer') updateFarmer(s, ctx, w, job, dt);
    else updateAtBuilding(s, ctx, w, s.buildings.find((b) => b.id === job.buildingId)!, dt);
  }
}

/** The job's building / fields still exist (a loaded copy may have lost them). Two workers on one target are tolerated. */
function jobStillValid(s: GameState, job: WorkerJob): boolean {
  if (job.kind === 'farmer') {
    // Unlike the load-time repairJob (which filters out missing fields), any missing field drops the whole job:
    // no in-game action removes a field, and imported saves always go through repairJob first.
    return Object.hasOwn(CROPS, job.crop) && Array.isArray(job.fieldIds)
      && job.fieldIds.every((id) => s.fields.some((f) => f.id === id));
  }
  const kinds = buildingKindsFor(job.kind);
  const b = s.buildings.find((v) => v.id === job.buildingId);
  return kinds !== null && b !== undefined && kinds.includes(b.kind);
}

function goHome(s: GameState, w: Worker, need: WorkerNeed | null): void {
  const home = homeSpot(s);
  w.tx = home.x;
  w.ty = home.y;
  w.need = need;
  w.working = false;
}

const standing = (w: Worker) => w.x === w.tx && w.y === w.ty;

/** Straight towards (tx, ty) at WORKERS.speedTilesPerMs, never past it. True when it arrived during this call. */
function walk(w: Worker, dt: number): boolean {
  const dx = w.tx - w.x;
  const dy = w.ty - w.y;
  const d = Math.hypot(dx, dy);
  if (d === 0) return false;
  const step = dt * WORKERS.speedTilesPerMs;
  if (step >= d) {
    w.x = w.tx;
    w.y = w.ty;
    return true;
  }
  w.x += (dx / d) * step;
  w.y += (dy / d) * step;
  return false;
}

const clampTile = (v: number) => Math.min(MAP_SIZE - 1, Math.max(0, v));

/** Keeper and miller: stand in front of the building, act once per round. */
function updateAtBuilding(s: GameState, ctx: Ctx, w: Worker, b: Building, dt: number): void {
  const round = ROUND_MS[w.job!.kind];
  if (!w.working) { // the next stroll step waits until the work animation is over
    w.tx = clampTile(b.x + 1 + WANDER[Math.floor(w.nextActMs / round) % WANDER.length]);
    w.ty = clampTile(b.y + 2);
  }
  walk(w, dt);
  if (standing(w) && s.timeMs >= w.nextActMs) {
    if (w.job!.kind === 'animals') keeperRound(s, ctx, b);
    else millerRound(s, ctx, b);
    w.working = true;
    w.nextActMs = s.timeMs + round;
  }
  w.need = w.job!.kind === 'animals' ? keeperNeed(s, b) : millerNeed(s, b);
}

function keeperRound(s: GameState, ctx: Ctx, b: Building): void {
  for (const a of s.animals) if (a.buildingId === b.id && a.productReady) collectProductBy(s, ctx, a.id, true);
  const cap = troughCap(b);
  if (b.trough >= cap / 2) return;
  // largest stock first; the stable sort keeps the config order on ties
  const feeds = [...BUILDINGS[b.kind].feeds].sort((p, q) => s.storage[q] - s.storage[p]);
  for (const item of feeds) {
    if (b.trough >= cap) break;
    if (s.storage[item] > 0) fillTroughBy(s, ctx, b.id, item, s.storage[item], true);
  }
}

function keeperNeed(s: GameState, b: Building): WorkerNeed | null {
  if (s.animals.some((a) => a.buildingId === b.id && a.sick)) return 'sick';
  const noFeed = BUILDINGS[b.kind].feeds.every((item) => s.storage[item] <= 0);
  return b.trough < troughCap(b) / 2 && noFeed ? 'feed' : null;
}

function millerRound(s: GameState, ctx: Ctx, b: Building): void {
  collectProcessorBy(s, ctx, b.id, true);
  loadProcessor(s, ctx, b.id, PROCESSORS[b.kind as ProcessorKind].queueCap);
}

function millerNeed(s: GameState, b: Building): WorkerNeed | null {
  const def = PROCESSORS[b.kind as ProcessorKind];
  return b.proc && b.proc.queued === 0 && s.storage[def.input] < def.inputQty ? 'input' : null;
}

type FieldTask = 'harvest' | 'sow' | 'water' | 'coins' | null;

/** What the farmer would do on this field: harvest a ready one, sow his crop on an empty one, water a growing one. */
function fieldTask(s: GameState, crop: CropId, f: Field): FieldTask {
  if (isReady(f)) return 'harvest';
  if (f.crop === null) {
    if (!canPlantNow(s, crop).ok) return null;
    return s.coins >= CROPS[crop].seed ? 'sow' : 'coins';
  }
  return f.watered ? null : 'water';
}

/**
 * Every farmerStepMs: pick the first field with work (in fieldIds order, starting after the one he stands on),
 * walk there, do one thing on arrival. Out of season with nothing left to harvest or water: sleeps at home.
 */
function updateFarmer(s: GameState, ctx: Ctx, w: Worker, job: Extract<WorkerJob, { kind: 'farmer' }>, dt: number): void {
  const fields = job.fieldIds.map((id) => s.fields.find((f) => f.id === id)!);
  const can = canPlantNow(s, job.crop);
  const outOfSeason = !can.ok && can.reason === 'out-of-season';
  if (outOfSeason && !fields.some((f) => isReady(f) || (f.crop !== null && !f.watered))) {
    goHome(s, w, 'sleep');
    walk(w, dt);
    return;
  }
  const heading = fields.some((f) => f.x === w.tx && f.y === w.ty);
  if (s.timeMs >= w.nextActMs && (standing(w) || !heading)) {
    const here = standing(w) ? fields.findIndex((f) => f.x === w.x && f.y === w.y) : -1;
    let pick: Field | undefined;
    let lackCoins = false;
    for (let i = 0; i < fields.length && !pick; i++) {
      const f = fields[(here + 1 + i) % fields.length];
      const task = fieldTask(s, job.crop, f);
      if (task === 'coins') lackCoins = true;
      else if (task) pick = f;
    }
    w.need = lackCoins ? 'coins' : null;
    if (!pick) w.nextActMs = s.timeMs + WORKERS.farmerStepMs;
    else if (pick.x === w.x && pick.y === w.y) workField(s, ctx, w, job.crop, pick);
    else {
      w.tx = pick.x;
      w.ty = pick.y;
    }
  }
  if (walk(w, dt) && s.timeMs >= w.nextActMs) {
    const f = fields.find((v) => v.x === w.x && v.y === w.y);
    if (f) workField(s, ctx, w, job.crop, f);
  }
}

function workField(s: GameState, ctx: Ctx, w: Worker, crop: CropId, f: Field): void {
  const task = fieldTask(s, crop, f);
  if (task === 'coins') w.need = 'coins';
  if (task === null || task === 'coins') return;
  if (task === 'harvest') harvestBy(s, ctx, f.id, true);
  else if (task === 'sow') plantBy(s, ctx, f.id, crop, true);
  else water(s, ctx, f.id);
  w.working = true;
  w.nextActMs = s.timeMs + WORKERS.farmerStepMs;
}
