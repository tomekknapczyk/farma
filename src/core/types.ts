export type CropId = 'wheat' | 'carrot' | 'corn' | 'pumpkin' | 'potato' | 'sunflower' | 'strawberry';
export type ProductId = 'egg' | 'milk' | 'wool' | 'flour' | 'cheese';
export type ItemId = CropId | ProductId;
export type SpeciesId = 'chicken' | 'cow' | 'horse' | 'sheep';
export type BreedId = 'pony' | 'arabian' | 'friesian' | 'haflinger' | 'appaloosa';
export type BuildingKind = 'coop' | 'barn' | 'stable' | 'pen' | 'mill' | 'dairy' | 'arena' | 'barracks';
export type ProcessorKind = 'mill' | 'dairy';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type WeatherKind = 'sun' | 'rain' | 'heat' | 'snow';
export type GearSlot = 'blanket' | 'saddle' | 'ribbon' | 'halter';
export type RosetteColor = 'gold' | 'silver' | 'bronze';
/** Gear item id (a key of GEAR) worn in each slot, or null. */
export interface Outfit { blanket: string | null; saddle: string | null; ribbon: string | null; halter: string | null }
export interface Trophy { id: string; year: number; season: Season; place: number; horseName: string }

export interface Field { id: string; x: number; y: number; crop: CropId | null; growthMs: number; watered: boolean; }
/** Processor (mill/dairy) state: input portions waiting, progress of the current portion, finished products held. */
export interface ProcState { queued: number; progressMs: number; ready: number }
export interface Building {
  id: string; kind: BuildingKind; x: number; y: number; upgraded: boolean; trough: number; // trough = feed points; occupies 2x2 from (x,y)
  proc?: ProcState;         // mill/dairy only (required there)
}
export interface Order { id: string; items: Partial<Record<ItemId, number>>; coins: number; xp: number }
export interface Animal {
  id: string; species: SpeciesId; breed: BreedId | null; buildingId: string;
  youngMsLeft: number;      // >0 = young, does not produce
  sick: boolean;
  cycleMs: number;          // progress of current cycle; -1 = cycle not started (waiting for feed)
  productReady: boolean;    // chicken/cow only
  treat: boolean;           // treat active until end of cycle
  bornOnFarm: boolean;
  // v3: horses only (required on every horse in a v3 save; other species never have them)
  name?: string;
  happiness?: number;       // 0-3 hearts, in halves
  skill?: number;           // training points
  careAtMs?: { brush: number; hooves: number }; // game time when brushing / hooves are possible again
  trainAtMs?: number;       // game time when training is possible again
  outfit?: Outfit;
}
export type WorkerLook = 'hat' | 'scarf' | 'cap' | 'beret';
export type WorkerNeed = 'feed' | 'input' | 'coins' | 'sick' | 'sleep' | 'contract';
/** Species a keeper can look after (horses stay with the player). */
export type KeeperSpecies = 'chicken' | 'cow' | 'sheep';
export type WorkerJob =
  | { kind: 'animals'; species: KeeperSpecies }                 // every building of SPECIES[species].building
  | { kind: 'farmer'; crop: CropId; fieldIds: string[] }        // 1..WORKERS.farmerFields
  | { kind: 'miller' };                                         // every mill and dairy
export interface Worker {
  id: string; name: string; look: WorkerLook;
  contractUntilMs: number;   // game time; timeMs >= this = contract over
  job: WorkerJob | null;
  x: number; y: number;      // position in tiles (fractional)
  tx: number; ty: number;    // walk target (== x,y when standing)
  nextActMs: number;         // game time of the next round/step
  need: WorkerNeed | null;   // speech bubble
  working: boolean;          // true for a short moment after finishing work (animation)
}
export interface WorkerCandidate { name: string; look: WorkerLook }
export interface GameState {
  version: 5; timeMs: number; coins: number; xp: number; level: number;
  storage: Record<ItemId, number>;
  freeSeeds: Record<CropId, number>;
  parcels: boolean[];                 // 16 parcels 4x4, index = py*4+px
  fields: Field[]; buildings: Building[]; animals: Animal[];
  weather: { kind: WeatherKind; untilMs: number };
  hasTractor: boolean;
  ownedBreeds: BreedId[];             // collection
  nextId: number;
  safetyNetAtMs: number;              // next check
  lastSeason: Season;                 // for seasonChanged event
  hasHarvester: boolean;
  orders: Order[];
  ordersAtMs: number;                 // next refill of the order board
  // v3
  rosettes: Record<RosetteColor, number>;
  trophies: Trophy[];
  ownedGear: string[];                // GEAR keys
  competition: { year: number; season: Season; done: boolean } | null; // this season's competition, once started
  // v4
  workers: Worker[];
}
export type Reason = 'no-money' | 'locked' | 'out-of-season' | 'occupied' | 'not-ready' | 'full'
  | 'invalid' | 'sick' | 'young' | 'no-item';
export type ActionResult = { ok: true; n?: number } | { ok: false; reason: Reason };
export type GameEvent =
  | { type: 'levelUp'; level: number }
  | { type: 'born'; animalId: string }
  | { type: 'sick'; animalId: string }
  | { type: 'seasonChanged'; season: Season }
  | { type: 'weatherChanged'; kind: WeatherKind }
  | { type: 'safetyNet' }
  /** x, y = tile the gain floats from; `animalId` = the animal it came from (the float starts at its sprite). */
  | { type: 'gain'; x: number; y: number; coins?: number; xp?: number; item?: ItemId; qty?: number; animalId?: string };
export interface Rng { next(): number } // [0,1)
export interface Ctx { rng: Rng; events: GameEvent[] }
