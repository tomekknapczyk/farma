import { CROPS, MARKET } from './config';
import { isUnlocked, spend } from './economy';
import { getSeasonInfo } from './seasons';
import type { ActionResult, CropId, Ctx, GameState } from './types';

/**
 * Buy price of one crop now (spec 3): ceil(sale price x multiplier). In season (the crop can be planted in the
 * current season, as canPlantNow) x inSeason; otherwise x winter in winter, x offSeason in the rest of the year.
 * Always above the sale price and the order reward (1.5 x price), so buying never pays.
 */
export function marketPrice(s: GameState, crop: CropId): number {
  const def = CROPS[crop];
  const { season } = getSeasonInfo(s.timeMs);
  const mult = def.seasons.includes(season) ? MARKET.inSeason : season === 'winter' ? MARKET.winter : MARKET.offSeason;
  return Math.ceil(def.price * mult);
}

/** Buys qty of an unlocked crop into storage; no xp. n = coins paid. Atomic: on failure nothing changes. */
export function buyCrop(s: GameState, ctx: Ctx, crop: CropId, qty: number): ActionResult {
  void ctx;
  if (!Object.prototype.hasOwnProperty.call(CROPS, crop)) return { ok: false, reason: 'invalid' };
  if (s.level < MARKET.level || !isUnlocked(s, { crop })) return { ok: false, reason: 'locked' };
  if (!Number.isInteger(qty) || qty <= 0) return { ok: false, reason: 'invalid' };
  const cost = marketPrice(s, crop) * qty;
  if (!spend(s, cost)) return { ok: false, reason: 'no-money' };
  s.storage[crop] += qty;
  return { ok: true, n: cost };
}
