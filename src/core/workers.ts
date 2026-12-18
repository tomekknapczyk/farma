import {
  BUILDINGS, CROPS, KEEPER_SPECIES, MAP_SIZE, PROCESSORS, SPECIES, WORKERS, WORKER_LOOKS, WORKER_NAMES, XP, YEAR_MS,
} from './config';
import { callVet, collectProductBy, fillTroughBy, troughCap } from './animals';
import { canPlantNow, harvestBy, isReady, plantBy, water } from './crops';
import { addXp, spend } from './economy';
import { cleanName } from './horsecare';
import { collectProcessorBy, loadProcessor } from './processors';
import { newId } from './state';
import type {
  ActionResult, Building, BuildingKind, CropId, Ctx, Field, GameState, KeeperSpecies, ProcessorKind, Rng, Worker,
  WorkerCandidate, WorkerJob, WorkerNeed,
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

const MILLER_KINDS: BuildingKind[] = ['mill', 'dairy'];
const isKeeperSpecies = (v: unknown): v is KeeperSpecies => (KEEPER_SPECIES as unknown[]).includes(v);

/**
 * The buildings a job covers, in s.buildings order: every building of the keeper's species (also ones built
 * later), every mill and dairy for the miller, none for a farmer (or an unknown job).
 */
export function jobBuildings(s: GameState, job: WorkerJob): Building[] {
  if (job.kind === 'animals') {
    if (!isKeeperSpecies(job.species)) return [];
    const kind = SPECIES[job.species].building;
    return s.buildings.filter((b) => b.kind === kind);
  }
  if (job.kind === 'miller') return s.buildings.filter((b) => MILLER_KINDS.includes(b.kind));
  return [];
}

/** Who works at this building or field (by id), if anyone. */
export function workerAt(s: GameState, targetId: string): Worker | undefined {
  return s.workers.find((w) => {
    const j = w.job;
    if (!j) return false;
    return j.kind === 'farmer' ? j.fieldIds.includes(targetId) : jobBuildings(s, j).some((b) => b.id === targetId);
  });
}

/** Two jobs are the same post: the same species keeper, or the miller. */
const samePost = (a: WorkerJob, b: WorkerJob) =>
  a.kind === b.kind && (a.kind !== 'animals' || a.species === (b as typeof a).species);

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
  w.job = job === null ? null
    : job.kind === 'farmer' ? { kind: 'farmer', crop: job.crop, fieldIds: [...job.fieldIds] }
      : job.kind === 'animals' ? { kind: 'animals', species: job.species } : { kind: 'miller' };
  w.need = null;
  w.nextActMs = s.timeMs;
  return { ok: true };
}

/** Keepers: one per species, species unlocked by level; miller: one per farm. No buildings yet is fine (rests). */
function checkJob(s: GameState, w: Worker, job: WorkerJob): 'invalid' | 'locked' | 'occupied' | null {
  if (job.kind === 'farmer') {
    const taken = (targetId: string) => {
      const o = workerAt(s, targetId);
      return o !== undefined && o.id !== w.id;
    };
    const ids = job.fieldIds;
    if (!Object.hasOwn(CROPS, job.crop) || ids.length < 1 || ids.length > WORKERS.farmerFields) return 'invalid';
    if (new Set(ids).size !== ids.length || !ids.every((f) => s.fields.some((v) => v.id === f))) return 'invalid';
    if (s.level < CROPS[job.crop as CropId].level) return 'locked';
    return ids.some(taken) ? 'occupied' : null;
  }
  if (job.kind === 'animals') {
    if (!isKeeperSpecies(job.species)) return 'invalid';
    if (s.level < SPECIES[job.species].level) return 'locked';
  } else if (job.kind !== 'miller') return 'invalid';
  return s.workers.some((o) => o.id !== w.id && o.job && samePost(o.job, job)) ? 'occupied' : null;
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
    else updateRounds(s, ctx, w, job, dt);
  }
}

/** The job still fits the farm (a loaded copy may have lost fields). Two workers on one post are tolerated. */
function jobStillValid(s: GameState, job: WorkerJob): boolean {
  if (job.kind === 'farmer') {
    // Unlike the load-time repairJob (which filters out missing fields), any missing field drops the whole job:
    // no in-game action removes a field, and imported saves always go through repairJob first.
    return Object.hasOwn(CROPS, job.crop) && Array.isArray(job.fieldIds)
      && job.fieldIds.every((id) => s.fields.some((f) => f.id === id));
  }
  if (job.kind === 'animals') return isKeeperSpecies(job.species);
  return job.kind === 'miller';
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
/** The spot in front of a building, shifted sideways by a stroll step. */
const spotX = (b: Building, wander = 0) => clampTile(b.x + 1 + wander);
const spotY = (b: Building) => clampTile(b.y + 2);

/** The building whose spot (any stroll step) is at (x, y): where a keeper/miller stands or is heading. */
function buildingAtSpot(list: Building[], x: number, y: number): Building | undefined {
  return list.find((b) => y === spotY(b) && Math.abs(x - spotX(b)) <= 0.5);
}

/**
 * Keeper and miller (v3c spec 3.1, 3.3): once per round pick the next building with work (s.buildings order,
 * starting after the one at the worker's spot, round and round), walk there and work on arrival. Nothing to do:
 * stand by the last building with a little stroll. No building of the job: rest at the barracks.
 */
function updateRounds(s: GameState, ctx: Ctx, w: Worker, job: Exclude<WorkerJob, { kind: 'farmer' }>, dt: number): void {
  const list = jobBuildings(s, job);
  if (list.length === 0) {
    goHome(s, w, null);
    walk(w, dt);
    return;
  }
  const round = ROUND_MS[job.kind];
  const hasWork = (b: Building) => (job.kind === 'animals' ? keeperHasWork(s, b) : millerHasWork(s, b));
  const work = (b: Building) => {
    if (job.kind === 'animals') keeperRound(s, ctx, b);
    else millerRound(s, ctx, b);
    w.working = true;
    w.nextActMs = s.timeMs + round;
  };
  const cur = buildingAtSpot(list, w.tx, w.ty);
  if (s.timeMs >= w.nextActMs && (standing(w) || !cur)) {
    const here = cur ? list.indexOf(cur) : -1;
    let pick: Building | undefined;
    for (let i = 0; i < list.length && !pick; i++) {
      const b = list[(here + 1 + i) % list.length];
      if (hasWork(b)) pick = b;
    }
    if (pick && pick === cur) work(pick);
    else if (pick) {
      w.tx = spotX(pick);
      w.ty = spotY(pick);
    } else {
      // nothing to do: a stroll step by the last building (the first one when coming from the barracks)
      const b = cur ?? list[0];
      w.nextActMs = s.timeMs + round;
      w.tx = spotX(b, WANDER[Math.floor(w.nextActMs / round) % WANDER.length]);
      w.ty = spotY(b);
    }
  }
  if (walk(w, dt) && s.timeMs >= w.nextActMs) {
    const b = buildingAtSpot(list, w.x, w.y);
    if (b && hasWork(b)) work(b);
  }
  w.need = job.kind === 'animals' ? keeperNeed(s, list) : millerNeed(s, list);
}

const vetFor = (s: GameState, b: Building) =>
  s.animals.filter((a) => a.buildingId === b.id && a.sick && a.species !== 'horse');
const lowTrough = (b: Building) => b.trough < troughCap(b) / 2;
const hasFeed = (s: GameState, b: Building) => BUILDINGS[b.kind].feeds.some((item) => s.storage[item] > 0);

function keeperHasWork(s: GameState, b: Building): boolean {
  if (s.animals.some((a) => a.buildingId === b.id && a.productReady)) return true;
  if (lowTrough(b) && hasFeed(s, b)) return true;
  return vetFor(s, b).some((a) => s.coins >= SPECIES[a.species].vet);
}

/** Collect (no XP), call the vet for sick animals while there are coins (no XP), top up a trough below half. */
function keeperRound(s: GameState, ctx: Ctx, b: Building): void {
  for (const a of s.animals) if (a.buildingId === b.id && a.productReady) collectProductBy(s, ctx, a.id, true);
  for (const a of vetFor(s, b)) if (s.coins >= SPECIES[a.species].vet) callVet(s, ctx, a.id);
  const cap = troughCap(b);
  if (!lowTrough(b)) return;
  // largest stock first; the stable sort keeps the config order on ties
  const feeds = [...BUILDINGS[b.kind].feeds].sort((p, q) => s.storage[q] - s.storage[p]);
  for (const item of feeds) {
    if (b.trough >= cap) break;
    if (s.storage[item] > 0) fillTroughBy(s, ctx, b.id, item, s.storage[item], true);
  }
}

/** First need by priority over all the keeper's buildings: a sick animal without coins for the vet, then no feed. */
function keeperNeed(s: GameState, list: Building[]): WorkerNeed | null {
  if (list.some((b) => vetFor(s, b).some((a) => s.coins < SPECIES[a.species].vet))) return 'sick';
  return list.some((b) => lowTrough(b) && !hasFeed(s, b)) ? 'feed' : null;
}

function millerHasWork(s: GameState, b: Building): boolean {
  if (!b.proc) return false;
  const def = PROCESSORS[b.kind as ProcessorKind];
  return b.proc.ready > 0 || (b.proc.queued < def.queueCap && s.storage[def.input] >= def.inputQty);
}

function millerRound(s: GameState, ctx: Ctx, b: Building): void {
  collectProcessorBy(s, ctx, b.id, true);
  loadProcessor(s, ctx, b.id, PROCESSORS[b.kind as ProcessorKind].queueCap);
}

/** A mill/dairy with an empty queue and not enough input in storage (what blocks the miller). */
function lacksInput(s: GameState, b: Building): boolean {
  const def = PROCESSORS[b.kind as ProcessorKind];
  return !!b.proc && b.proc.queued === 0 && s.storage[def.input] < def.inputQty;
}

/** The first mill/dairy of the miller's job that lacks input (null for other jobs or when none does). */
export function millerShortBuilding(s: GameState, job: WorkerJob): Building | null {
  if (job.kind !== 'miller') return null;
  return jobBuildings(s, job).find((b) => lacksInput(s, b)) ?? null;
}

function millerNeed(s: GameState, list: Building[]): WorkerNeed | null {
  return list.some((b) => lacksInput(s, b)) ? 'input' : null;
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
