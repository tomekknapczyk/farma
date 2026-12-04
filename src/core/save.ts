import { BREEDS, BUILDINGS, CROPS, MAX_LEVEL, PROCESSORS, PRODUCTS, SPECIES, WEATHER_TABLE } from './config';
import { normalizeProgress } from './economy';
import { createInitialState } from './state';
import type { GameState } from './types';

export const SAVE_KEY = 'farma.save.v1';
export const CORRUPT_KEY = 'farma.save.corrupt';
/** Raw v1 save text, written once at the first v1 -> v2 migration and never overwritten. */
export const BACKUP_V1_KEY = 'farma.save.backup-v1';
export const SAVE_VERSION = 2;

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
 * Brings an older save object up to the current version, in place, and returns it. v1 -> v2: adds the keys v1 never
 * had (new items and free seeds = 0, hasHarvester, orders, ordersAtMs, proc on mill/dairy); nothing present changes.
 * Anything not version 1 is returned untouched.
 */
export function migrate(o: Record<string, unknown>): Record<string, unknown> {
  if (o.version !== 1) return o;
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
  return o;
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
  return isStr(a.buildingId) && buildingIds.has(a.buildingId) && isNum(a.youngMsLeft) && isNum(a.cycleMs)
    && isBool(a.sick) && isBool(a.productReady) && isBool(a.treat) && isBool(a.bornOnFarm);
}

export function deserialize(json: string): GameState | null {
  let parsed: unknown;
  try { parsed = JSON.parse(json); } catch { return null; }
  if (!isObj(parsed) || (parsed.version !== 1 && parsed.version !== SAVE_VERSION)) return null;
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
  if (!o.animals.every((a) => validAnimal(a, buildingIds))) return null;
  if (!isObj(o.weather) || !oneOf(o.weather.kind, WEATHER_KINDS) || !isNum(o.weather.untilMs)) return null;
  if (!isBool(o.hasTractor) || !Array.isArray(o.ownedBreeds) || !o.ownedBreeds.every((b) => oneOf(b, BREED_IDS))
    || !oneOf(o.lastSeason, SEASONS)) return null;
  if (!isBool(o.hasHarvester) || !isNum(o.ordersAtMs) || !Array.isArray(o.orders) || !o.orders.every(validOrder)) {
    return null;
  }
  return o as unknown as GameState;
}

/**
 * Never throws. v1 saves are migrated (raw v1 text kept once under BACKUP_V1_KEY); a save from a newer version is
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
    if (version === 1) {
      try { if (store.getItem(BACKUP_V1_KEY) === null) store.setItem(BACKUP_V1_KEY, raw); } catch { /* quota */ }
    }
    return { state: s, readOnly: false };
  }
  try { store.setItem(CORRUPT_KEY, raw); } catch { /* ignore quota errors */ }
  return fresh();
}

/** Never throws; returns false when the store rejects the write (quota, private mode). */
export function saveGame(store: Store, s: GameState): boolean {
  try { store.setItem(SAVE_KEY, serialize(s)); return true; } catch { return false; }
}

/** Uses the UTC calendar date (deterministic across time zones). */
export function exportFileName(date: Date): string {
  return `farma-kopia-${date.toISOString().slice(0, 10)}.json`;
}
