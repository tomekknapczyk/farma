import { CROPS, ORDERS, PRODUCTS } from './config';
import { canPlantNow } from './crops';
import { addXp } from './economy';
import { newId } from './state';
import type { ActionResult, CropId, Ctx, GameState, ItemId, Order, ProductId, Rng } from './types';

const unitPrice = (i: ItemId): number => (i in CROPS ? CROPS[i as CropId].price : PRODUCTS[i as ProductId].price);
const unitXp = (i: ItemId): number => (i in CROPS ? CROPS[i as CropId].xp : PRODUCTS[i as ProductId].xp);

/**
 * Crops that are unlocked and either plantable now (in season) or already in storage; products only when the player
 * can make them now (owned animal / built processor).
 */
function eligibleItems(s: GameState): ItemId[] {
  const items: ItemId[] = (Object.keys(CROPS) as CropId[])
    .filter((c) => CROPS[c].level <= s.level && (canPlantNow(s, c).ok || s.storage[c] >= 1));
  const hasAnimal = (sp: string) => s.animals.some((a) => a.species === sp);
  const hasBuilding = (k: string) => s.buildings.some((b) => b.kind === k);
  if (hasAnimal('chicken')) items.push('egg');
  if (hasAnimal('cow')) items.push('milk');
  if (hasAnimal('sheep')) items.push('wool');
  if (hasBuilding('mill')) items.push('flour');
  if (hasBuilding('dairy')) items.push('cheese');
  return items;
}

/**
 * 2-3 distinct eligible items (fewer if fewer exist, min 1), qty 5-20 each. Null when nothing is eligible (e.g.
 * winter with empty storage and no animals). Never throws.
 */
export function makeOrder(s: GameState, rng: Rng): Order | null {
  const pool = eligibleItems(s);
  if (pool.length === 0) return null;
  const count = Math.min(pool.length, 2 + Math.floor(rng.next() * 2));
  const items: Partial<Record<ItemId, number>> = {};
  let value = 0;
  let xp = 0;
  for (let k = 0; k < count; k++) {
    const item = pool.splice(Math.floor(rng.next() * pool.length), 1)[0];
    const qty = 5 + Math.floor(rng.next() * 16);
    items[item] = qty;
    value += qty * unitPrice(item);
    xp += qty * unitXp(item);
  }
  return {
    id: newId(s, 'o'), items,
    coins: Math.round(ORDERS.rewardFactor * value), xp: Math.max(ORDERS.minXp, xp),
  };
}

export function updateOrders(s: GameState, ctx: Ctx): void {
  if (s.level < ORDERS.level || s.orders.length >= ORDERS.slots || s.timeMs < s.ordersAtMs) return;
  const o = makeOrder(s, ctx.rng);
  if (o) s.orders.push(o); // nothing eligible: try again after the refill delay (no per-tick re-scan)
  s.ordersAtMs = s.timeMs + ORDERS.refillMs;
}

function openSlot(s: GameState): void {
  s.ordersAtMs = Math.max(s.ordersAtMs, s.timeMs + ORDERS.refillMs);
}

/**
 * Gain event position: the map centre of the start parcel (5, 5) -- orders have no tile; the orders
 * panel shows the reward itself.
 */
export function fulfillOrder(s: GameState, ctx: Ctx, orderId: string): ActionResult {
  const idx = s.orders.findIndex((o) => o.id === orderId);
  if (idx < 0) return { ok: false, reason: 'invalid' };
  const o = s.orders[idx];
  const entries = Object.entries(o.items) as [ItemId, number][];
  if (entries.some(([i, q]) => s.storage[i] < q)) return { ok: false, reason: 'no-item' };
  for (const [i, q] of entries) s.storage[i] -= q;
  s.coins += o.coins;
  s.orders.splice(idx, 1);
  openSlot(s);
  ctx.events.push({ type: 'gain', x: 5, y: 5, coins: o.coins, xp: o.xp });
  addXp(s, ctx, o.xp);
  return { ok: true };
}

export function discardOrder(s: GameState, ctx: Ctx, orderId: string): ActionResult {
  void ctx;
  const idx = s.orders.findIndex((o) => o.id === orderId);
  if (idx < 0) return { ok: false, reason: 'invalid' };
  s.orders.splice(idx, 1);
  openSlot(s);
  return { ok: true };
}
