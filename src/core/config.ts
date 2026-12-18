import type {
  BreedId, BuildingKind, CropId, GearSlot, ItemId, KeeperSpecies, ProcessorKind, ProductId, RosetteColor, Season, SpeciesId, WeatherKind, WorkerLook,
} from './types';

export const MAP_SIZE = 16;
export const PARCEL_SIZE = 4;
export const START_PARCEL = 5; // px=1, py=1
export const START_COINS = 50;
export const START_FIELDS: ReadonlyArray<readonly [number, number]> = [[5, 5], [6, 5], [5, 6], [6, 6]];

export interface CropDef {
  level: number; seasons: Season[]; growMs: number; seed: number; yield: number; price: number; feed: number;
  /** XP per harvest (scales with value; replaced the flat XP.harvest after the 2026-11-15 playtest) */
  xp: number;
}
export const CROPS: Record<CropId, CropDef> = {
  wheat: { level: 1, seasons: ['spring', 'summer', 'autumn'], growMs: 60000, seed: 5, yield: 6, price: 4, feed: 1, xp: 2 },
  carrot: { level: 3, seasons: ['spring', 'summer', 'autumn'], growMs: 90000, seed: 8, yield: 6, price: 6, feed: 1, xp: 3 },
  corn: { level: 4, seasons: ['summer'], growMs: 150000, seed: 15, yield: 8, price: 9, feed: 2, xp: 4 },
  pumpkin: { level: 6, seasons: ['summer', 'autumn'], growMs: 240000, seed: 25, yield: 2, price: 60, feed: 0, xp: 6 },
  // v2 (spec 4.1)
  potato: { level: 11, seasons: ['spring', 'summer', 'autumn'], growMs: 120000, seed: 12, yield: 6, price: 10, feed: 1, xp: 4 },
  sunflower: { level: 13, seasons: ['summer'], growMs: 180000, seed: 20, yield: 4, price: 25, feed: 0, xp: 5 },
  strawberry: { level: 15, seasons: ['spring', 'summer'], growMs: 150000, seed: 30, yield: 5, price: 30, feed: 0, xp: 6 },
};
export const LOW_YIELD_FACTOR = 0.4; // yield = max(1, round(yield * 0.4))

/** xp: per collected product (replaced the flat XP.collect) */
export interface ProductDef { price: number; xp: number; }
export const PRODUCTS: Record<ProductId, ProductDef> = {
  egg: { price: 8, xp: 2 },
  milk: { price: 25, xp: 4 },
  // v2 (spec 4.2, 4.3)
  wool: { price: 40, xp: 4 },
  flour: { price: 20, xp: 3 },
  cheese: { price: 70, xp: 5 },
};

export interface SpeciesDef {
  level: number; cost: number | null; building: BuildingKind; needFeed: number; cycleMs: number;
  product: ProductId | null; youngMs: number; vet: number;
}
export const SPECIES: Record<SpeciesId, SpeciesDef> = {
  chicken: { level: 2, cost: 40, building: 'coop', needFeed: 1, cycleMs: 90000, product: 'egg', youngMs: 120000, vet: 15 },
  cow: { level: 3, cost: 150, building: 'barn', needFeed: 2, cycleMs: 150000, product: 'milk', youngMs: 180000, vet: 40 },
  horse: { level: 5, cost: null, building: 'stable', needFeed: 2, cycleMs: 120000, product: null, youngMs: 300000, vet: 60 },
  sheep: { level: 11, cost: 120, building: 'pen', needFeed: 2, cycleMs: 180000, product: 'wool', youngMs: 180000, vet: 30 },
};

export interface BreedDef { level: number; cost: number; sale: number; }
export const BREEDS: Record<BreedId, BreedDef> = {
  pony: { level: 5, cost: 300, sale: 250 },
  arabian: { level: 8, cost: 600, sale: 500 },
  friesian: { level: 10, cost: 1000, sale: 800 },
  haflinger: { level: 14, cost: 1500, sale: 1200 },
  appaloosa: { level: 14, cost: 2000, sale: 1600 },
};

export interface BuildingDef { level: number; cost: number; cap: number; capUp: number; feeds: CropId[]; }
export const BUILDINGS: Record<BuildingKind, BuildingDef> = {
  coop: { level: 2, cost: 60, cap: 4, capUp: 8, feeds: ['wheat'] },
  barn: { level: 3, cost: 200, cap: 3, capUp: 6, feeds: ['wheat', 'corn'] },
  stable: { level: 5, cost: 400, cap: 3, capUp: 6, feeds: ['carrot', 'corn'] },
  pen: { level: 11, cost: 250, cap: 4, capUp: 8, feeds: ['wheat', 'potato'] },
  // processors: no animals, no trough (spec 4.3)
  mill: { level: 12, cost: 800, cap: 0, capUp: 0, feeds: [] },
  dairy: { level: 13, cost: 1200, cap: 0, capUp: 0, feeds: [] },
  // v3 (spec 4.3): riding arena, one per farm, no animals, no trough (spec 4.3)
  arena: { level: 5, cost: 600, cap: 0, capUp: 0, feeds: [] },
  // v3b: barracks for hired workers, one per farm, no animals, no trough
  barracks: { level: 8, cost: 1000, cap: 0, capUp: 0, feeds: [] },
};
/** Processors (mill, dairy) cannot be upgraded, so they have no cost entry. */
export const UPGRADE: { level: number; cost: Partial<Record<BuildingKind, number>> } = {
  level: 9,
  cost: { coop: 150, barn: 300, stable: 500, pen: 350 },
};

export interface ProcessorDef { input: ItemId; inputQty: number; output: ProductId; ms: number; queueCap: 5; readyCap: 10 }
/** One portion = inputQty of input -> 1 output after ms. Queue holds queueCap portions; finished wait up to readyCap. */
export const PROCESSORS: Record<ProcessorKind, ProcessorDef> = {
  mill: { input: 'wheat', inputQty: 3, output: 'flour', ms: 60000, queueCap: 5, readyCap: 10 },
  dairy: { input: 'milk', inputQty: 2, output: 'cheese', ms: 90000, queueCap: 5, readyCap: 10 },
};
export const TROUGH_CAP = 10;
export const TROUGH_CAP_UP = 20;

export const SICK_CHANCE = 0.03;
export const BIRTH_CHANCE = 0.10;
export const BIRTH_CHANCE_TREAT = 0.20;
export const TREAT_SPEED = 2;

export const FIELD_COST = 15;
export const PARCEL_LEVEL = 2;
/** bought = number of purchased parcels so far */
export function parcelCost(bought: number): number {
  return Math.round(100 * Math.pow(2, bought));
}

export const TRACTOR = { level: 7, cost: 500, rowLength: 4 };
/** Harvests every ready field in a size x size square around the tapped tile (spec 4.5). */
export const HARVESTER = { level: 14, cost: 2500, size: 3 };
/** Order board (spec 4.6): reward = rewardFactor x sale value in coins, xp = sum of item xp (at least minXp). */
export const ORDERS = { level: 15, slots: 3, refillMs: 120000, rewardFactor: 1.5, minXp: 10 };

// harvest/collect XP live in CROPS[crop].xp / PRODUCTS[product].xp
export const XP = { feed: 1, plant: 1, treat: 1, sellHorse: 10, buy: 5, brush: 1, hooves: 1 };
export const MAX_LEVEL = 15;
/** Scales the steps from level 10 up (spec 4.7); levels 1-9 never change. Tuned by scripts/sim.ts 2026-12-04: bot lvl 15 at ~1080-1100 min (seeds 1-3); scale 1 gave ~1610. */
export const XP_SCALE_ABOVE_10 = 0.5;
// retuned by scripts/sim.ts after the playtest (2026-11-15; tap-limited bot, 40 taps/min). Shape changed from
// 500 * 1.45^(l-1) to 150 * l^1.8: small first step (level 2 in ~5 min), flatter later steps because the XP rate is
// tap-capped (~60 xp/min). Tune 3 (2026-11-15): harvest/collect XP now scales with value (CROPS/PRODUCTS .xp), so
// the same curve is ~13% faster at the top: bot lvl2 ~6 min, lvl3 ~15, lvl6 ~98, lvl10 ~556. A gentler exponent
// (1.75 / 1.7) would drop lvl6 below 95 and lvl10 below 480, so the curve is unchanged.
export function xpToNext(level: number): number {
  if (level <= 9) return Math.round(150 * Math.pow(level, 1.8)); // v1 curve: thresholds 1-10 must stay identical
  return Math.round(150 * Math.pow(level, 1.8) * XP_SCALE_ABOVE_10);
}

export const SEASON_MS = 3600000;
export const TRANSITION_MS = 300000;

export const WEATHER_TABLE: Record<Season, Partial<Record<WeatherKind, number>>> = {
  spring: { sun: 0.55, rain: 0.45 },
  summer: { sun: 0.6, rain: 0.15, heat: 0.25 },
  autumn: { sun: 0.5, rain: 0.5 },
  winter: { sun: 0.5, snow: 0.5 },
};
export const WEATHER_MIN_MS = 180000;
export const WEATHER_MAX_MS = 300000;
export const HEAT_GROWTH = 1.2;

export const SAFETY_NET = { checkMs: 60000, seeds: 4, winterWheat: 5, winterCoins: 20 };
export const MAX_DT_MS = 1000;

// ---- v3a (spec 2026-12-18) ----

/** Crop market (spec 3): buy price = ceil(CROPS.price x multiplier). In season = the crop can be planted now. */
export const MARKET = { level: 2, inSeason: 2, offSeason: 2.5, winter: 3 };

/** Horse care (spec 4.2). Hearts 0-3 in halves; decay 1 heart per 20 min of game time. */
export const HORSE_CARE = {
  decayPerMs: 1 / 1_200_000, brushCooldownMs: 600_000, hoovesCooldownMs: 900_000,
  brushHearts: 1, hoovesHearts: 0.5, treatHearts: 0.5, startBought: 1, startFoal: 2,
  birthBoostAt: 2, birthBoost: 1.5, salePerHeart: 0.1,
};
export const MAX_HEARTS = 3;
export const HORSE_NAME_MAX = 12;

/**
 * Training at the arena (v3c spec 4.1): any training's result becomes `points` 0..8 = round(8 x score / max);
 * skill += points, xp = xpBase + points. One rest (15 min) and one heart cost for every kind.
 */
export const TRAINING = { points: 8, restMs: 900_000, happinessCost: 0.5, xpBase: 0 };
/**
 * Training progression with the horse's stars (v3c spec 4.2): speed x (1 + speedPerStar x stars),
 * obstacles/flags/treats = base[kind] + stars. Treats: a round lasts treatsMs; its count = good items.
 */
export const TRAIN = {
  speedPerStar: 0.08,
  base: { jumps: 8, slalom: 10, cross: 8, treats: 12 },
  treatsMs: 30_000,
} as const;
/** Skill points needed for 0..5 stars. */
export const SKILL_STARS = [0, 10, 25, 45, 70, 100];

/** Once-per-season competition (spec 4.4). */
export const COMPETITION: {
  fences: number; starBonus: number; fullHeartsBonus: number; rivals: number;
  prizes: { rosette: RosetteColor; coins: number; xp: number }[]; restCoins: number; restXp: number;
} = {
  fences: 12, starBonus: 0.5, fullHeartsBonus: 0.5, rivals: 4,
  prizes: [
    { rosette: 'gold', coins: 300, xp: 10 },
    { rosette: 'silver', coins: 150, xp: 6 },
    { rosette: 'bronze', coins: 75, xp: 3 },
  ],
  restCoins: 25, restXp: 2,
};

/** Horse gear (spec 4.5). Id = `${slot}-${colour}`. Plain colours cost coins, gold ones cost rosettes. */
export interface GearDef { slot: GearSlot; color: string; coins?: number; rosettes?: Partial<Record<RosetteColor, number>> }
const GEAR_SLOT_COINS: Record<GearSlot, number> = { ribbon: 80, halter: 100, blanket: 150, saddle: 250 };
const GEAR_COLORS: Record<string, string> = {
  red: '#d83a3a', blue: '#3a6fd8', pink: '#f28cc0', purple: '#8e4fc9', green: '#3fa34d',
};
const GEAR_GOLD = '#e8b830';
const GEAR_GOLD_ROSETTES: Record<GearSlot, Partial<Record<RosetteColor, number>>> = {
  ribbon: { bronze: 2 }, halter: { silver: 2 }, blanket: { gold: 1 }, saddle: { gold: 2 },
};
export const GEAR_SLOTS: GearSlot[] = ['blanket', 'saddle', 'ribbon', 'halter'];
export const GEAR: Record<string, GearDef> = Object.fromEntries(GEAR_SLOTS.flatMap((slot) => [
  ...Object.entries(GEAR_COLORS).map(([c, color]) => [`${slot}-${c}`, { slot, color, coins: GEAR_SLOT_COINS[slot] }]),
  [`${slot}-gold`, { slot, color: GEAR_GOLD, rosettes: GEAR_GOLD_ROSETTES[slot] }],
]));

/** Name suggestions for horses (spec 4.1); each fits HORSE_NAME_MAX. */
export const HORSE_NAMES: string[] = [
  'Iskra', 'Burza', 'Kasztanka', 'Wicher', 'Gwiazdka', 'Bursztyn', 'Płomyk', 'Siwka', 'Mgiełka', 'Kometa',
  'Złotko', 'Grom', 'Perełka', 'Śnieżka', 'Cynamon', 'Wiatr', 'Malinka', 'Tęcza', 'Huragan', 'Fiołek',
  'Karmel', 'Zefir', 'Biszkopt', 'Dama', 'Hetman', 'Jagoda', 'Promyk', 'Sasanka', 'Orlik', 'Bajka',
  'Rumianek', 'Kropka', 'Czekolada', 'Diament', 'Wierzba', 'Księżniczka', 'Lotos', 'Śliwka', 'Grafit', 'Iskierka',
];

// ---- v3b (spec 2026-12-18) ----

/** One game year = 4 seasons with their transitions; a worker's contract lasts a year. */
export const YEAR_MS = 4 * (SEASON_MS + TRANSITION_MS);

/** Workers (spec 2-4): wage per hire/renewal; slots by level; rounds and walking speed in game time. */
/** Species a keeper can look after, one keeper each (v3c). */
export const KEEPER_SPECIES: KeeperSpecies[] = ['chicken', 'cow', 'sheep'];

export const WORKERS = {
  wage: 1000,
  slots: [{ level: 8, n: 1 }, { level: 11, n: 2 }, { level: 14, n: 3 }],
  farmerFields: 6, animalsRoundMs: 45_000, millerRoundMs: 30_000, farmerStepMs: 8_000,
  speedTilesPerMs: 0.0015, workMs: 1_500, candidates: 3,
};

/** Name suggestions for workers; each fits HORSE_NAME_MAX. */
export const WORKER_NAMES: string[] = [
  'Stasia', 'Bolek', 'Zosia', 'Franek', 'Hela', 'Józek', 'Marta', 'Tadek', 'Basia', 'Antek',
  'Krysia', 'Wojtek', 'Irena', 'Staszek', 'Ela', 'Leszek', 'Gienek', 'Wanda', 'Rysiek', 'Genia',
];
export const WORKER_LOOKS: WorkerLook[] = ['hat', 'scarf', 'cap', 'beret'];
