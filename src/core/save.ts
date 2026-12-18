import {
  BREEDS, BUILDINGS, CROPS, GEAR, GEAR_SLOTS, KEEPER_SPECIES, MAX_HEARTS, MAX_LEVEL, PROCESSORS, PRODUCTS, SPECIES,
  MAP_SIZE, WEATHER_TABLE, WORKERS, WORKER_LOOKS,
} from './config';
import { normalizeProgress } from './economy';
import { createInitialState, defaultHorseName, defaultWorkerName, emptyOutfit, newHorseFields } from './state';
import type { GameState } from './types';
import { homeSpotOf } from './workers';

export const SAVE_KEY = 'farma.save.v1';
export const CORRUPT_KEY = 'farma.save.corrupt';
/** Raw v1 save text, written once at the first v1 -> v2 migration and never overwritten. */
export const BACKUP_V1_KEY = 'farma.save.backup-v1';
/** Raw v1/v2 save text, written once at the first migration to v3 and never overwritten. */
export const BACKUP_V2_KEY = 'farma.save.backup-v2';
/** Raw v1/v2/v3 save text, written once at the first migration to v4 and never overwritten. */
export const BACKUP_V3_KEY = 'farma.save.backup-v3';
/** Raw v1-v4 save text, written once at the first migration to v5 and never overwritten. */
export const BACKUP_V4_KEY = 'farma.save.backup-v4';
export const SAVE_VERSION = 5;

/** readOnly = the save belongs to a newer game version: play on a fresh farm, write nothing. */
export type LoadResult = { state: GameState; readOnly: boolean };

type Store = Pick<Storage, 'getItem' | 'setItem'>;

const CROP_IDS = Object.keys(CROPS);
const ITEM_IDS = [...CROP_IDS, ...Object.keys(PRODUCTS)];
/** Keys a v1 save never has; migrate adds them as 0. Old v1 keys stay required (a missing one = corrupt, as in v1). */
const V1_CROP_IDS = ['wheat', 'carrot', 'corn', 'pumpkin'];
const V1_ITEM_IDS = [...V1_CROP_IDS, 'egg', 'milk'];
const PROCESSOR_KINDS = Object.keys(PROCESSORS);
const BUILDING_KINDS = Object.keys(BUILDINGS);
const SPECIES_IDS = Object.keys(SPECIES);
const BREED_IDS = Object.keys(BREEDS);
const SEASONS = Object.keys(WEATHER_TABLE);
const ROSETTES = ['gold', 'silver', 'bronze'];
const hasGear = (id: string): boolean => Object.prototype.hasOwnProperty.call(GEAR, id);
const WEATHER_KINDS = [...new Set(Object.values(WEATHER_TABLE).flatMap((t) => Object.keys(t)))];

export function serialize(s: GameState): string {
  return JSON.stringify(s);
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const numRecord = (v: unknown, keys: string[]): boolean => isObj(v) && keys.every((k) => isNum(v[k]));
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isStr = (v: unknown): v is string => typeof v === 'string';
const oneOf = (v: unknown, list: readonly string[]): boolean => isStr(v) && list.includes(v);

function validField(f: unknown): boolean {
  return isObj(f) && isStr(f.id) && isNum(f.x) && isNum(f.y) && (f.crop === null || oneOf(f.crop, CROP_IDS))
    && isNum(f.growthMs) && isBool(f.watered);
}

const nonNeg = (v: unknown): boolean => isNum(v) && v >= 0;

function validBuilding(b: unknown): boolean {
  if (!(isObj(b) && isStr(b.id) && oneOf(b.kind, BUILDING_KINDS) && isNum(b.x) && isNum(b.y) && isBool(b.upgraded)
    && isNum(b.trough))) return false;
  if (!PROCESSOR_KINDS.includes(b.kind as string)) return true;
  const p = b.proc;
  return isObj(p) && nonNeg(p.queued) && nonNeg(p.progressMs) && nonNeg(p.ready);
}

function validOrder(o: unknown): boolean {
  if (!isObj(o) || !isStr(o.id) || !isObj(o.items) || !nonNeg(o.coins) || !nonNeg(o.xp)) return false;
  const entries = Object.entries(o.items);
  return entries.length > 0 && entries.every(([k, n]) => ITEM_IDS.includes(k) && isNum(n) && n > 0);
}

/**
 * Brings an older save object up to the current version, in place, and returns it; steps are chained
 * (v1 -> v2 -> v3 -> v4). Each step only adds keys the older version never had; nothing present changes.
 * v1 -> v2: new items and free seeds = 0, hasHarvester, orders, ordersAtMs, proc on mill/dairy.
 * v2 -> v3: horses get name (stable pick by id), 2 hearts, skill 0, no cooldowns, empty outfit; the farm gets
 * rosettes 0, no trophies, no gear, competition null.
 * v3 -> v4: workers = [].
 * v4 -> v5: building jobs become species keepers / the miller (the only step that changes present values).
 * Anything not version 1-4 is returned untouched.
 */
export function migrate(o: Record<string, unknown>): Record<string, unknown> {
  if (o.version === 1) migrateV1toV2(o);
  if (o.version === 2) migrateV2toV3(o);
  if (o.version === 3) migrateV3toV4(o);
  if (o.version === 4) migrateV4toV5(o);
  return o;
}

function migrateV1toV2(o: Record<string, unknown>): void {
  const fill = (rec: unknown, keys: string[], old: string[]) => {
    if (!isObj(rec)) return;
    for (const k of keys) if (!old.includes(k) && !(k in rec)) rec[k] = 0;
  };
  fill(o.storage, ITEM_IDS, V1_ITEM_IDS);
  fill(o.freeSeeds, CROP_IDS, V1_CROP_IDS);
  if (!('hasHarvester' in o)) o.hasHarvester = false;
  if (!('orders' in o)) o.orders = [];
  if (!('ordersAtMs' in o)) o.ordersAtMs = 0;
  if (Array.isArray(o.buildings)) {
    for (const b of o.buildings) {
      if (isObj(b) && PROCESSOR_KINDS.includes(b.kind as string) && !('proc' in b)) {
        b.proc = { queued: 0, progressMs: 0, ready: 0 };
      }
    }
  }
  o.version = 2;
}

const V2_HAPPINESS = 2;

function migrateV2toV3(o: Record<string, unknown>): void {
  if (Array.isArray(o.animals)) {
    for (const a of o.animals) {
      if (!isObj(a) || a.species !== 'horse' || !isStr(a.id)) continue; // a bad animal is rejected by validation
      const d = newHorseFields(a.id, V2_HAPPINESS);
      for (const [k, v] of Object.entries(d)) if (!(k in a)) a[k] = v;
    }
  }
  if (!('rosettes' in o)) o.rosettes = { gold: 0, silver: 0, bronze: 0 };
  if (!('trophies' in o)) o.trophies = [];
  if (!('ownedGear' in o)) o.ownedGear = [];
  if (!('competition' in o)) o.competition = null;
  o.version = 3;
}

function migrateV3toV4(o: Record<string, unknown>): void {
  if (!('workers' in o)) o.workers = [];
  o.version = 4;
}

const SPECIES_OF_KIND: Record<string, string> = Object.fromEntries(
  KEEPER_SPECIES.map((sp) => [SPECIES[sp].building, sp]),
);

/**
 * v3c spec 2, in `workers` order: { animals, buildingId } -> { animals, species } by the building's kind,
 * { miller, buildingId } -> { miller }; a missing building or a post already taken by an earlier worker -> null.
 * Farmer jobs and anything else stay as they are (repairJob checks them).
 */
function migrateV4toV5(o: Record<string, unknown>): void {
  if (Array.isArray(o.workers)) {
    const buildings = Array.isArray(o.buildings) ? o.buildings.filter(isObj) : [];
    const kindOf = (id: unknown) => buildings.find((b) => b.id === id)?.kind as string | undefined;
    const taken = new Set<string>();
    for (const w of o.workers) {
      if (!isObj(w) || !isObj(w.job)) continue;
      const j = w.job;
      if (j.kind !== 'animals' && j.kind !== 'miller') continue;
      const kind = kindOf(j.buildingId);
      const species = j.kind === 'animals' && kind !== undefined ? SPECIES_OF_KIND[kind] : undefined;
      const ok = j.kind === 'animals' ? species !== undefined : PROCESSOR_KINDS.includes(kind as string);
      const post = j.kind === 'animals' ? `animals:${species}` : 'miller';
      if (!ok || taken.has(post)) { w.job = null; continue; }
      taken.add(post);
      w.job = j.kind === 'animals' ? { kind: 'animals', species } : { kind: 'miller' };
    }
  }
  o.version = 5;
}

/** The save's version number, or null when it is not a JSON object with a numeric version. */
export function peekVersion(json: string): number | null {
  try {
    const o: unknown = JSON.parse(json);
    return isObj(o) && isNum(o.version) ? o.version : null;
  } catch { return null; }
}

function validAnimal(a: unknown, buildingIds: Set<string>): boolean {
  if (!isObj(a) || !isStr(a.id) || !oneOf(a.species, SPECIES_IDS)) return false;
  // horses always have a breed; chickens and cows never need one
  if (a.species === 'horse' ? !oneOf(a.breed, BREED_IDS) : !(a.breed === null || oneOf(a.breed, BREED_IDS))) return false;
  if (!(isStr(a.buildingId) && buildingIds.has(a.buildingId) && isNum(a.youngMsLeft) && isNum(a.cycleMs)
    && isBool(a.sick) && isBool(a.productReady) && isBool(a.treat) && isBool(a.bornOnFarm))) return false;
  return a.species !== 'horse' || validHorseV3(a);
}

/** Generous storage cap for a horse name, in code points. The 12-character rule applies only to input (cleanName). */
export const NAME_STORE_MAX = 64;
const REPAIR_HAPPINESS = 2;

/** Cuts a stored name to NAME_STORE_MAX code points (never splits a surrogate pair). */
function capName(name: string): string {
  const cps = [...name];
  return cps.length > NAME_STORE_MAX ? cps.slice(0, NAME_STORE_MAX).join('') : name;
}

/**
 * Cosmetic horse fields never discard a farm: a bad name, hearts value or outfit is repaired in place.
 * Name: non-string or blank -> defaultHorseName(id); longer than NAME_STORE_MAX code points -> cut there (code points,
 * so a surrogate pair is never split). Hearts: non-finite -> 2, else clamped to 0..MAX_HEARTS. Outfit: not an object
 * -> empty; a slot holding unknown or wrong-slot gear -> null.
 */
function repairHorse(a: Record<string, unknown>): void {
  const id = a.id as string;
  if (!isStr(a.name) || a.name.trim() === '') a.name = defaultHorseName(id);
  else a.name = capName(a.name as string);
  if (!isNum(a.happiness)) a.happiness = REPAIR_HAPPINESS;
  else a.happiness = Math.min(MAX_HEARTS, Math.max(0, a.happiness));
  if (!isObj(a.outfit)) a.outfit = emptyOutfit();
  const outfit = a.outfit as Record<string, unknown>;
  for (const slot of GEAR_SLOTS) {
    const g = outfit[slot];
    if (!(isStr(g) && hasGear(g) && GEAR[g].slot === slot)) outfit[slot] = null;
  }
}

/** Structural v3 horse fields (cosmetic ones are repaired by repairHorse first). */
function validHorseV3(a: Record<string, unknown>): boolean {
  return nonNeg(a.skill) && numRecord(a.careAtMs, ['brush', 'hooves']) && isNum(a.trainAtMs);
}

function validTrophy(t: unknown): boolean {
  return isObj(t) && isStr(t.id) && isNum(t.year) && oneOf(t.season, SEASONS) && isNum(t.place)
    && Number.isInteger(t.place) && t.place >= 1;
}

function validCompetition(c: unknown): boolean {
  return c === null || (isObj(c) && isNum(c.year) && oneOf(c.season, SEASONS) && isBool(c.done));
}

const WORKER_NEEDS = ['feed', 'input', 'coins', 'sick', 'sleep', 'contract'];
const onMap = (v: unknown): v is number => isNum(v) && v >= 0 && v < MAP_SIZE;

/**
 * A v5 job in its clean shape, or null when it does not fit (not a keeper species, a post an earlier worker
 * already holds, unknown crop, no fields left). `taken` collects the keeper/miller posts in `workers` order.
 */
function repairJob(j: unknown, o: Record<string, unknown>, taken: Set<string>): unknown {
  if (!isObj(j)) return null;
  if (j.kind === 'animals' || j.kind === 'miller') {
    if (j.kind === 'animals' && !oneOf(j.species, KEEPER_SPECIES)) return null;
    const post = j.kind === 'animals' ? `animals:${j.species as string}` : 'miller';
    if (taken.has(post)) return null;
    taken.add(post);
    return j.kind === 'animals' ? { kind: 'animals', species: j.species } : { kind: 'miller' };
  }
  if (j.kind === 'farmer' && oneOf(j.crop, CROP_IDS) && Array.isArray(j.fieldIds)) {
    const fieldIds = (o.fields as { id: string }[]).map((f) => f.id);
    const kept = [...new Set(j.fieldIds.filter((f) => isStr(f) && fieldIds.includes(f)))].slice(0, WORKERS.farmerFields);
    return kept.length > 0 ? { kind: 'farmer', crop: j.crop, fieldIds: kept } : null;
  }
  return null;
}

/**
 * Workers never discard a farm: not an array -> []; an entry that is not an object with a string id (or whose id
 * is already taken) is dropped; every other field is repaired in place (spec 2-4).
 */
function repairWorkers(o: Record<string, unknown>, takenIds: Set<string>): void {
  if (!Array.isArray(o.workers)) { o.workers = []; return; }
  const barracks = (o.buildings as { kind: string; x: number; y: number }[]).find((b) => b.kind === 'barracks');
  const home = barracks ? homeSpotOf(barracks) : { x: 0, y: 0 };
  const kept: Record<string, unknown>[] = [];
  const posts = new Set<string>();
  for (const w of o.workers as unknown[]) {
    if (!isObj(w) || !isStr(w.id) || takenIds.has(w.id)) continue;
    takenIds.add(w.id);
    if (!isStr(w.name) || w.name.trim() === '') w.name = defaultWorkerName(w.id);
    else w.name = capName(w.name);
    if (!oneOf(w.look, WORKER_LOOKS)) w.look = 'hat';
    if (!isNum(w.contractUntilMs)) w.contractUntilMs = o.timeMs;
    if (!isNum(w.nextActMs)) w.nextActMs = o.timeMs;
    if (!(onMap(w.x) && onMap(w.y))) { w.x = home.x; w.y = home.y; }
    if (!(onMap(w.tx) && onMap(w.ty))) { w.tx = w.x; w.ty = w.y; }
    if (!oneOf(w.need, WORKER_NEEDS)) w.need = null;
    if (!isBool(w.working)) w.working = false;
    w.job = repairJob(w.job, o, posts);
    kept.push(w);
  }
  o.workers = kept;
}

export function deserialize(json: string): GameState | null {
  let parsed: unknown;
  try { parsed = JSON.parse(json); } catch { return null; }
  if (!isObj(parsed) || ![1, 2, 3, 4, SAVE_VERSION].includes(parsed.version as number)) return null;
  const o = migrate(parsed);
  if (!isNum(o.timeMs) || !isNum(o.coins) || o.coins < 0 || !isNum(o.xp) || !isNum(o.level)
    || !Number.isInteger(o.level) || o.level < 1 || o.level > MAX_LEVEL
    || !isNum(o.nextId) || !isNum(o.safetyNetAtMs)) return null;
  if (!numRecord(o.storage, ITEM_IDS) || !numRecord(o.freeSeeds, CROP_IDS)) return null;
  if (!Array.isArray(o.parcels) || o.parcels.length !== 16 || !o.parcels.every((p) => typeof p === 'boolean')) return null;
  if (!Array.isArray(o.fields) || !Array.isArray(o.buildings) || !Array.isArray(o.animals)) return null;
  if (!o.fields.every(validField) || !o.buildings.every(validBuilding)) return null;
  const buildingIds = new Set(o.buildings.map((b) => (b as { id: string }).id));
  const ids = [...o.fields, ...o.buildings, ...o.animals].map((v) => (v as { id: string }).id);
  if (new Set(ids).size !== ids.length) return null; // views and actions find objects by id
  for (const a of o.animals) if (isObj(a) && a.species === 'horse' && isStr(a.id)) repairHorse(a);
  if (!o.animals.every((a) => validAnimal(a, buildingIds))) return null;
  if (!isObj(o.weather) || !oneOf(o.weather.kind, WEATHER_KINDS) || !isNum(o.weather.untilMs)) return null;
  if (!isBool(o.hasTractor) || !Array.isArray(o.ownedBreeds) || !o.ownedBreeds.every((b) => oneOf(b, BREED_IDS))
    || !oneOf(o.lastSeason, SEASONS)) return null;
  if (!isBool(o.hasHarvester) || !isNum(o.ordersAtMs) || !Array.isArray(o.orders) || !o.orders.every(validOrder)) {
    return null;
  }
  if (!isObj(o.rosettes) || !ROSETTES.every((k) => nonNeg((o.rosettes as Record<string, unknown>)[k]))) return null;
  if (!Array.isArray(o.trophies) || !o.trophies.every(validTrophy)) return null;
  // cosmetic, repaired instead of rejected: trophy horse name -> '?' when not a string, capped like horse names
  for (const t of o.trophies as Record<string, unknown>[]) t.horseName = isStr(t.horseName) ? capName(t.horseName) : '?';
  // gear the game no longer knows is dropped; the rest is kept
  if (!Array.isArray(o.ownedGear)) return null;
  o.ownedGear = o.ownedGear.filter((g) => isStr(g) && hasGear(g));
  if (!validCompetition(o.competition)) return null;
  repairWorkers(o, new Set(ids));
  return o as unknown as GameState;
}

/**
 * Never throws. v1-v4 saves are migrated (raw text kept once under BACKUP_V1_KEY for v1, BACKUP_V2_KEY for
 * v1 and v2, BACKUP_V3_KEY for v1-v3, BACKUP_V4_KEY for v1-v4, each only if that key is empty); a save from a newer version is
 * left alone: read-only fresh farm and no write at all. A corrupt save goes to CORRUPT_KEY. Loading never changes
 * the level (normalizeProgress only raises xp to the level's threshold).
 */
export function loadGame(store: Store, seed: number): LoadResult {
  const fresh = (readOnly = false): LoadResult => ({ state: createInitialState(seed), readOnly });
  let raw: string | null;
  try { raw = store.getItem(SAVE_KEY); } catch { return fresh(); }
  if (raw === null) return fresh();
  const version = peekVersion(raw);
  if (version !== null && version > SAVE_VERSION) return fresh(true);
  const s = deserialize(raw);
  if (s) {
    normalizeProgress(s);
    const backup = (key: string) => {
      try { if (store.getItem(key) === null) store.setItem(key, raw); } catch { /* quota */ }
    };
    if (version === 1) backup(BACKUP_V1_KEY);
    if (version === 1 || version === 2) backup(BACKUP_V2_KEY);
    if (version !== null && version <= 3) backup(BACKUP_V3_KEY);
    if (version !== null && version <= 4) backup(BACKUP_V4_KEY);
    return { state: s, readOnly: false };
  }
  try { store.setItem(CORRUPT_KEY, raw); } catch { /* ignore quota errors */ }
  return fresh();
}

/**
 * Forward write guard: true when the stored save belongs to a newer game version (e.g. written by an updated
 * game in another tab), so this version must not overwrite it. Never throws; unreadable -> false.
 */
export function storedSaveIsNewer(store: Store): boolean {
  let raw: string | null;
  try { raw = store.getItem(SAVE_KEY); } catch { return false; }
  if (raw === null) return false;
  const version = peekVersion(raw);
  return version !== null && version > SAVE_VERSION;
}

/** Never throws; returns false when the store rejects the write (quota, private mode). */
export function saveGame(store: Store, s: GameState): boolean {
  try { store.setItem(SAVE_KEY, serialize(s)); return true; } catch { return false; }
}

/** Uses the UTC calendar date (deterministic across time zones). */
export function exportFileName(date: Date): string {
  return `farma-kopia-${date.toISOString().slice(0, 10)}.json`;
}
