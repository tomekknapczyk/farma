import { HORSE_NAMES, WORKER_NAMES, PARCEL_SIZE, MAP_SIZE, START_COINS, START_FIELDS, START_PARCEL } from './config';
import type { Animal, GameState, Outfit } from './types';

export function createInitialState(_seed: number): GameState {
  const parcels = new Array<boolean>((MAP_SIZE / PARCEL_SIZE) ** 2).fill(false);
  parcels[START_PARCEL] = true;
  const s: GameState = {
    version: 4,
    timeMs: 0,
    coins: START_COINS,
    xp: 0,
    level: 1,
    storage: {
      wheat: 0, carrot: 0, corn: 0, pumpkin: 0, potato: 0, sunflower: 0, strawberry: 0,
      egg: 0, milk: 0, wool: 0, flour: 0, cheese: 0,
    },
    freeSeeds: { wheat: 0, carrot: 0, corn: 0, pumpkin: 0, potato: 0, sunflower: 0, strawberry: 0 },
    parcels,
    fields: [],
    buildings: [],
    animals: [],
    weather: { kind: 'sun', untilMs: 180000 },
    hasTractor: false,
    ownedBreeds: [],
    nextId: 1,
    safetyNetAtMs: 60000,
    lastSeason: 'spring',
    hasHarvester: false,
    orders: [],
    ordersAtMs: 0,
    rosettes: { gold: 0, silver: 0, bronze: 0 },
    trophies: [],
    ownedGear: [],
    competition: null,
    workers: [],
  };
  for (const [x, y] of START_FIELDS) {
    s.fields.push({ id: newId(s, 'f'), x, y, crop: null, growthMs: 0, watered: false });
  }
  return s;
}

export function newId(s: GameState, prefix: string): string {
  return prefix + s.nextId++;
}

export function emptyOutfit(): Outfit {
  return { blanket: null, saddle: null, ribbon: null, halter: null };
}

/** Stable name pick for a horse id (used for horses migrated from v1/v2 saves): HORSE_NAMES[hash(id) % n]. */
export function defaultHorseName(id: string): string {
  return HORSE_NAMES[hashId(id) % HORSE_NAMES.length];
}

/** Stable name pick for a worker id (repairs a bad worker name in a save). */
export function defaultWorkerName(id: string): string {
  return WORKER_NAMES[hashId(id) % WORKER_NAMES.length];
}

function hashId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}

/** The v3 horse fields (spec 2.1) with fresh values; name defaults to defaultHorseName(id). */
export function newHorseFields(id: string, happiness: number, name = defaultHorseName(id)): Required<Pick<Animal,
  'name' | 'happiness' | 'skill' | 'careAtMs' | 'trainAtMs' | 'outfit'>> {
  return { name, happiness, skill: 0, careAtMs: { brush: 0, hooves: 0 }, trainAtMs: 0, outfit: emptyOutfit() };
}

/**
 * User-visible characters of a name (grapheme clusters, so an emoji counts as 1), for the HORSE_NAME_MAX limit.
 * Falls back to code points where Intl.Segmenter is missing.
 */
export function nameChars(name: string): string[] {
  if (typeof Intl.Segmenter === 'function') {
    return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(name)].map((x) => x.segment);
  }
  return [...name];
}
