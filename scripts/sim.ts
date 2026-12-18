// Headless balance bot: plays the real core logic. Usage: npm run sim -- --hours 14 --seed 1 [--taps 40]
//
// Tap budget (--taps, default 40): max XP-generating actions per game minute (plant, water, harvest,
// collectProduct, giveTreat = 1 each; one useTractor call = 1). Models a child's tapping speed. Sell, fill
// trough, buy and vet are free. The tractor is preferred once owned.
//
// Bot heuristics. Crops: plant the plantable, affordable crop with the best price*yield/growMs; wheat (or carrot
// when horses exist) when feed stock < 10 and animals exist. Surplus sold above 10 of each crop (all if no animals).
// Purchase order (every 10 s, when coins >= 2x price): sell farm-born adult horses if stable full, one building per
// kind, animals (pony for stable), field (first free tile, at most 60% of unlocked tiles), parcel (index order,
// adjacent), tractor, building upgrades.
// v2 content: sheep go to the pen; wheat above the feed stock is loaded into the mill, all milk into the dairy
// (loading is free), finished processor output is collected (1 tap); the harvester (1 tap = every ready field in
// a 3x3 square, greedy best square) is bought at its unlock and the tractor then only waters; open orders are
// fulfilled as soon as storage covers them (free), stock they need is not sold, orders stuck > 20 min are discarded.
// v3a (Task 5): the arena is built like other buildings (lvl 5). Horses: brush / hooves when off cooldown and hearts < 3
// (1 tap each); each adult horse is trained every rest period (1 tap, 6/8 clean jumps, bot busy 30 s); one competition per
// season (1 tap, 10/12 clean, busy 30 s). When a trough is empty and storage has none of its feed, 10 units are bought on
// the market (free of taps) - the coins spent are reported. Tuned 2026-12-18 (see spec section 7).
// Note: seeds barely differ, only weather and sickness are random.
import { BUILDINGS, CROPS, KEEPER_SPECIES, WORKERS, FIELD_COST, HARVESTER, SKILL_STARS, TRAIN, MAP_SIZE, MAX_LEVEL, PARCEL_SIZE, PROCESSORS, SPECIES, TRACTOR, parcelCost } from '../src/core/config';
import { buildBuilding, buyAnimal, callVet, capacity, collectProduct, fillTrough, upgradeBuilding } from '../src/core/animals';
import { buildField, canPlantNow, harvest, isReady, plant, water } from '../src/core/crops';
import { isUnlocked, sell } from '../src/core/economy';
import { buyHarvester, useHarvester } from '../src/core/harvester';
import { buyHorse, sellHorse } from '../src/core/horses';
import { currentCompetition, canTrain, finishCompetition, finishTraining, hasArena, startCompetition } from '../src/core/arena';
import { brushHorse, cleanHooves } from '../src/core/horsecare';
import { assignJob, hireCandidates, hireWorker, jobBuildings, renewWorker, workerAt, workerSlots } from '../src/core/workers';
import { buyCrop, marketPrice } from '../src/core/market';
import { buyParcel, canPlace } from '../src/core/map';
import { fulfillOrder, discardOrder } from '../src/core/orders';
import { collectProcessor, loadProcessor } from '../src/core/processors';
import { createRng } from '../src/core/rng';
import { createInitialState } from '../src/core/state';
import { tick } from '../src/core/tick';
import { buyTractor, useTractor } from '../src/core/tractor';
import type { BuildingKind, CropId, Ctx, GameState, ItemId, ProcessorKind } from '../src/core/types';

function arg(name: string, def: number): number {
  const i = process.argv.indexOf(`--${name}`);
  const v = i >= 0 ? Number(process.argv[i + 1]) : def;
  return Number.isFinite(v) ? v : def;
}

const FEED_STOCK = 10;
// buyfeed 1 = only when the crop cannot be planted now (the winter emergency), 2 = whenever a trough is empty (ablation)
const BUY_FEED = arg('buyfeed', 1), BUY_FEED_ON = BUY_FEED >= 1, HORSES = arg('horses', 1) === 1; // ablation switches
const COMPETE_CLEAN = 10, RUN_MS = 30000; // v3c: a training picks a random kind, score ~75% of its max
let feedSpent = 0, feedBought = 0, trainings = 0, competitions = 0;
let busy: { until: number; kind: 'train' | 'compete'; horseId: string; clean: number; max?: number } | null = null;
const kindRng = createRng(7); // separate stream: the choice of kind does not disturb weather/sickness
const TRAIN_KINDS = Object.keys(TRAIN.base) as (keyof typeof TRAIN.base)[];

function horseStep(s: GameState, ctx: Ctx, bud: { taps: number }): void {
  if (busy) {
    if (s.timeMs < busy.until) return;
    if (busy.kind === 'train') { if (finishTraining(s, ctx, busy.horseId, busy.clean, busy.max ?? 8).ok) trainings++; }
    else if (finishCompetition(s, ctx, busy.horseId, busy.clean).ok) competitions++;
    busy = null;
  }
  const tap = (): boolean => { if (bud.taps < 1) return false; bud.taps -= 1; return true; };
  const horses = s.animals.filter((a) => a.species === 'horse' && a.careAtMs && !a.sick);
  for (const h of horses) {
    if ((h.happiness ?? 0) >= 3) continue;
    if (s.timeMs >= h.careAtMs!.brush && tap()) brushHorse(s, ctx, h.id);
    if ((h.happiness ?? 0) < 3 && s.timeMs >= h.careAtMs!.hooves && tap()) cleanHooves(s, ctx, h.id);
  }
  if (!hasArena(s)) return;
  const adults = horses.filter((h) => h.youngMsLeft <= 0);
  if (currentCompetition(s).available && adults.length > 0 && bud.taps >= 1) {
    const best = adults.slice().sort((a, b) => (b.skill ?? 0) - (a.skill ?? 0))[0];
    if (startCompetition(s, ctx, best.id).ok) { tap(); busy = { until: s.timeMs + RUN_MS, kind: 'compete', horseId: best.id, clean: COMPETE_CLEAN }; return; }
  }
  for (const h of adults) {
    const kind = TRAIN_KINDS[Math.floor(kindRng.next() * TRAIN_KINDS.length)];
    const stars = SKILL_STARS.filter((v) => (h.skill ?? 0) >= v).length - 1;
    const max = TRAIN.base[kind] + stars;
    if (canTrain(s, h.id).ok && tap()) { busy = { until: s.timeMs + RUN_MS, kind: 'train', horseId: h.id, clean: Math.round(0.75 * max), max }; return; }
  }
}
const CROP_IDS = Object.keys(CROPS) as CropId[];

function findSpot(s: GameState, w: number, h: number, fromEnd: boolean): [number, number] | null {
  const range = [...Array(MAP_SIZE).keys()];
  // fromEnd: scan anchors from the bottom-right so buildings stay away from the field area (top-left first)
  const ys = fromEnd ? range.slice().reverse() : range;
  const xs = fromEnd ? range.slice().reverse() : range;
  for (const y of ys) for (const x of xs) {
    if (canPlace(s, x, y, w, h)) return [x, y];
  }
  return null;
}

const WORKERS_ON = arg('workers', 1) === 1;
let hired = 0, renewed = 0;

/** v3b: hire into free slots, renew expired contracts, assign keeper (barn, else coop) / wheat farmer / miller (mill). Keeps 1 wage spare. */
function workerStep(s: GameState, ctx: Ctx): void {
  if (!WORKERS_ON) return;
  for (const w of s.workers) {
    if (s.timeMs >= w.contractUntilMs && s.coins >= 2 * WORKERS.wage && renewWorker(s, ctx, w.id).ok) renewed++;
  }
  while (s.workers.length < workerSlots(s) && s.coins >= 2 * WORKERS.wage) {
    if (!hireWorker(s, ctx, hireCandidates(s, ctx.rng)[0]).ok) break;
    hired++;
  }
  for (const w of s.workers) {
    if (w.job || s.timeMs >= w.contractUntilMs) continue;
    // a keeper for the first species that has animals and no keeper yet
    const sp = KEEPER_SPECIES.find((k) => s.animals.some((a) => a.species === k) && assignJob(s, ctx, w.id, { kind: 'animals', species: k }).ok);
    if (sp) continue;
    if (!s.workers.some((o) => o.job?.kind === 'farmer') && s.fields.length >= WORKERS.farmerFields) {
      const ids = s.fields.slice(0, WORKERS.farmerFields).map((f) => f.id);
      if (assignJob(s, ctx, w.id, { kind: 'farmer', crop: 'wheat', fieldIds: ids }).ok) continue;
    }
    if (s.buildings.some((b) => b.kind === 'mill' || b.kind === 'dairy')) assignJob(s, ctx, w.id, { kind: 'miller' });
  }
}

function cheapScan(s: GameState, ctx: Ctx, bud: { taps: number; seen: Map<string, number> }): void {
  const animalsExist = s.animals.length > 0;
  const tap = (): boolean => { if (bud.taps < 1) return false; bud.taps -= 1; return true; };
  const hasField = (x: number, y: number) => s.fields.some((f) => f.x === x && f.y === y);
  // what active workers do is not done by hand
  const active = s.workers.filter((w) => w.job && s.timeMs < w.contractUntilMs);
  const farmed = new Set<string>(), tended = new Set<string>();
  for (const w of active) {
    if (w.job!.kind === 'farmer') (w.job as { fieldIds: string[] }).fieldIds.forEach((id) => farmed.add(id));
    else for (const b of jobBuildings(s, w.job!)) tended.add(b.id);
  }
  const mine = s.fields.filter((f) => !farmed.has(f.id));
  if (s.hasHarvester) {
    for (;;) {
      const ready = mine.filter(isReady);
      if (ready.length === 0) break;
      let best = ready[0], bestN = 0;
      for (const c of ready) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const cx = c.x + dx, cy = c.y + dy;
        const n = ready.filter((f) => Math.abs(f.x - cx) <= 1 && Math.abs(f.y - cy) <= 1).length;
        if (n > bestN) { bestN = n; best = { ...c, x: cx, y: cy }; }
      }
      if (!tap()) break;
      if (!useHarvester(s, ctx, best.x, best.y).ok) { bud.taps += 1; break; }
    }
  }
  if (s.hasTractor) {
    const covered = new Set<string>();
    for (const f of mine.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
      if (covered.has(`${f.x},${f.y}`)) continue;
      const seg: typeof s.fields = [];
      // a farmer's field inside the row is left alone (hasField still sees it, so segments are cut there)
      for (let i = 0; i < TRACTOR.rowLength && hasField(f.x + i, f.y) && !farmed.has(s.fields.find((g) => g.x === f.x + i && g.y === f.y)!.id); i++) {
        covered.add(`${f.x + i},${f.y}`);
        seg.push(s.fields.find((g) => g.x === f.x + i && g.y === f.y)!);
      }
      if (seg.some((g) => isReady(g) || (g.crop !== null && !g.watered)) && tap()) useTractor(s, ctx, f.x, f.y);
    }
  } else {
    for (const f of mine) if (isReady(f) && tap()) harvest(s, ctx, f.id);
  }
  for (const a of s.animals) {
    if (a.productReady && !tended.has(a.buildingId ?? '') && tap()) collectProduct(s, ctx, a.id);
    if (a.sick) callVet(s, ctx, a.id);
  }
  // processors: load, collect
  for (const b of s.buildings) {
    if (!(b.kind in PROCESSORS) || !b.proc) continue;
    if (tended.has(b.id)) continue;
    const def = PROCESSORS[b.kind as ProcessorKind];
    const spare = def.input === 'wheat' ? s.storage.wheat - FEED_STOCK : s.storage[def.input];
    const k = Math.floor(spare / def.inputQty);
    if (k > 0) loadProcessor(s, ctx, b.id, k);
    if (b.proc.ready > 0 && tap()) collectProcessor(s, ctx, b.id);
  }
  // orders: fulfil, discard stale ones
  const need: Partial<Record<ItemId, number>> = {};
  for (const o of [...s.orders]) {
    const seen = bud.seen.get(o.id) ?? s.timeMs;
    bud.seen.set(o.id, seen);
    if (fulfillOrder(s, ctx, o.id).ok) continue;
    if (s.timeMs - seen > 20 * 60000) { discardOrder(s, ctx, o.id); continue; }
    for (const [i, q] of Object.entries(o.items) as [ItemId, number][]) need[i] = Math.max(need[i] ?? 0, q);
  }
  // plant: most expensive plantable crop; wheat first if feed stock is low
  const empty = mine.filter((f) => f.crop === null);
  if (empty.length > 0) {
    const options = CROP_IDS.filter((c) => canPlantNow(s, c).ok && (s.freeSeeds[c] > 0 || s.coins >= CROPS[c].seed));
    const byPrice = options.slice().sort((a, b) => CROPS[b].price * CROPS[b].yield / CROPS[b].growMs - CROPS[a].price * CROPS[a].yield / CROPS[a].growMs);
    for (const f of empty) {
      let pick = byPrice[0];
      if (animalsExist && s.storage.wheat < FEED_STOCK && options.includes('wheat')) pick = 'wheat';
      else if (animalsExist && s.animals.some((a) => a.species === 'horse') && s.storage.carrot < FEED_STOCK && options.includes('carrot')) pick = 'carrot';
      if (!pick || !tap()) break;
      if (!plant(s, ctx, f.id, pick).ok) { bud.taps += 1; break; }
    }
  }
  if (!s.hasTractor) for (const f of mine) if (f.crop !== null && !f.watered && tap()) water(s, ctx, f.id);
  // troughs
  for (const b of s.buildings) {
    if (!s.animals.some((a) => a.buildingId === b.id)) continue;
    const feeds = BUILDINGS[b.kind].feeds;
    // market: only when the building has none of its feeds in storage; the cheapest feed that is out of season / unplantable
    if (BUY_FEED_ON && b.trough < 5 && s.level >= 2 && feeds.every((i) => s.storage[i] === 0)) {
      const cands = feeds.filter((i) => isUnlocked(s, { crop: i }) && (BUY_FEED === 2 || !canPlantNow(s, i).ok))
        .sort((x, y) => marketPrice(s, x) - marketPrice(s, y));
      const item = cands[0];
      if (item && s.coins >= 10 * marketPrice(s, item)) {
        const r = buyCrop(s, ctx, item, 10);
        if (r.ok) { feedSpent += r.n ?? 0; feedBought += 10; }
      }
    }
    for (const item of feeds) {
      if (!tended.has(b.id) && b.trough < 5 && s.storage[item] > 0) fillTrough(s, ctx, b.id, item, 10);
    }
  }
  // sell surplus
  const keep = animalsExist ? FEED_STOCK : 0;
  for (const c of CROP_IDS) {
    const extra = (c === 'pumpkin' ? s.storage[c] : s.storage[c] - keep) - (need[c] ?? 0);
    if (extra > 0 && !(c === 'wheat' && s.buildings.some((b) => b.kind === 'mill') && s.level >= 12)) sell(s, ctx, c, extra);
  }
  for (const p of ['egg', 'milk', 'wool', 'flour', 'cheese'] as const) {
    const extra = s.storage[p] - (need[p] ?? 0);
    if (extra > 0) sell(s, ctx, p, extra);
  }
}

function buyStep(s: GameState, ctx: Ctx): void {
  // sell adult farm-born horses when stable full
  for (const b of s.buildings.filter((v) => v.kind === 'stable')) {
    const inside = s.animals.filter((a) => a.buildingId === b.id);
    if (inside.length >= capacity(b)) {
      const h = inside.find((a) => a.species === 'horse' && a.bornOnFarm && a.youngMsLeft <= 0 && !a.sick);
      if (h) sellHorse(s, ctx, h.id);
    }
  }
  // buildings (one per kind first)
  for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
    const d = BUILDINGS[kind];
    if (!isUnlocked(s, { building: kind }) || s.buildings.some((b) => b.kind === kind)) continue;
    if (s.coins >= 2 * d.cost) {
      const spot = findSpot(s, 2, 2, true);
      if (spot) { buildBuilding(s, ctx, kind, spot[0], spot[1]); return; }
    }
    // saving for a building: do not spend elsewhere on low-priority stuff
  }
  // animals
  for (const b of s.buildings) {
    const inside = s.animals.filter((a) => a.buildingId === b.id).length;
    if (inside >= capacity(b)) continue;
    if (b.kind === 'stable') {
      const pony = s.coins >= 2 * 300;
      if (pony && buyHorse(s, ctx, 'pony', b.id).ok) return;
      continue;
    }
    const sp = b.kind === 'coop' ? 'chicken' : b.kind === 'pen' ? 'sheep' : 'cow';
    if (s.coins >= 2 * (SPECIES[sp].cost ?? 0) && buyAnimal(s, ctx, sp, b.id).ok) return;
  }
  // fields (keep a free 2x2 reserve implicitly by capping fields to 60% of unlocked tiles)
  const unlockedTiles = s.parcels.filter(Boolean).length * PARCEL_SIZE * PARCEL_SIZE;
  if (s.coins >= 2 * FIELD_COST && s.fields.length < Math.floor(unlockedTiles * 0.6)) {
    const spot = findSpot(s, 1, 1, false);
    if (spot && buildField(s, ctx, spot[0], spot[1]).ok) return;
  }
  // parcels
  if (isUnlocked(s, 'parcels')) {
    const bought = s.parcels.filter(Boolean).length - 1;
    if (s.coins >= 2 * parcelCost(bought)) {
      for (let i = 0; i < s.parcels.length; i++) if (!s.parcels[i] && buyParcel(s, ctx, i).ok) return;
    }
  }
  if (!s.hasTractor && isUnlocked(s, 'tractor') && s.coins >= 2 * TRACTOR.cost) { buyTractor(s, ctx); return; }
  if (!s.hasHarvester && isUnlocked(s, 'harvester') && s.coins >= 2 * HARVESTER.cost) { buyHarvester(s, ctx); return; }
  if (isUnlocked(s, 'upgrade')) {
    for (const b of s.buildings) {
      if (!b.upgraded && s.coins >= 2 * 500 && upgradeBuilding(s, ctx, b.id).ok) return;
    }
  }
}

function main(): void {
  const hours = arg('hours', 14);
  const seed = arg('seed', 1);
  const s = createInitialState(seed);
  const ctx: Ctx = { rng: createRng(seed), events: [] };
  const taps = arg('taps', 40);
  const bud = { taps, seen: new Map<string, number>() };
  let fifthField = -1, firstCoop = -1;
  const reached: number[] = [0];
  const steps = Math.round(hours * 3600);
  for (let i = 0; i < steps; i++) {
    if (!busy) bud.taps = Math.min(taps, bud.taps + taps / 60); // no tap accrual during a mini-game run
    if (HORSES) horseStep(s, ctx, bud);
    if (!busy) cheapScan(s, ctx, bud);
    if (i % 10 === 0) { buyStep(s, ctx); workerStep(s, ctx); }
    tick(s, ctx, 1000);
    ctx.events.length = 0;
    const min = Math.round((s.timeMs / 60000) * 10) / 10;
    if (fifthField < 0 && s.fields.length >= 5) fifthField = min;
    if (firstCoop < 0 && s.buildings.some((b) => b.kind === 'coop')) firstCoop = min;
    while (reached.length < s.level) reached.push(Math.round((s.timeMs / 60000) * 10) / 10);
  }
  console.log(`seed ${seed}, ${hours} h`);
  console.log('level | game minute');
  for (let l = 2; l <= MAX_LEVEL; l++) console.log(`${String(l).padStart(5)} | ${reached[l - 1] ?? 'not reached'}`);
  console.log(`5th field at min ${fifthField}, first coop at min ${firstCoop}`);
  console.log(`horse: trainings ${trainings}, competitions ${competitions}, trophies ${s.trophies.length}, feed bought ${feedBought} for ${feedSpent} coins`);
  console.log(`workers: hired ${hired}, renewed ${renewed}, now ${s.workers.length}, barracks ${s.buildings.some((b) => b.kind === 'barracks')}`);
  console.log(`coins ${s.coins}, level ${s.level}, fields ${s.fields.length}, animals ${s.animals.length}, parcels ${s.parcels.filter(Boolean).length}, tractor ${s.hasTractor}`);
}
main();
