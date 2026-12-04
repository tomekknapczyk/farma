import { HARVESTER, MAP_SIZE, XP } from './config';
import { addXp, isUnlocked, spend } from './economy';
import { harvest, isReady } from './crops';
import type { ActionResult, Ctx, GameState } from './types';

export function buyHarvester(s: GameState, ctx: Ctx): ActionResult {
  if (s.hasHarvester) return { ok: false, reason: 'invalid' };
  if (!isUnlocked(s, 'harvester')) return { ok: false, reason: 'locked' };
  if (!spend(s, HARVESTER.cost)) return { ok: false, reason: 'no-money' };
  s.hasHarvester = true;
  addXp(s, ctx, XP.buy);
  return { ok: true };
}

/**
 * Harvests every ready field in the HARVESTER.size square centred on (x, y), clipped to the map.
 * n = fields harvested (harvest() grants the per-crop XP); 0 -> 'invalid'.
 */
export function useHarvester(s: GameState, ctx: Ctx, x: number, y: number): ActionResult {
  if (!s.hasHarvester) return { ok: false, reason: 'locked' };
  const r = Math.floor(HARVESTER.size / 2);
  const targets = s.fields.filter(
    (f) => f.x >= x - r && f.x <= x + r && f.y >= y - r && f.y <= y + r
      && f.x >= 0 && f.y >= 0 && f.x < MAP_SIZE && f.y < MAP_SIZE && isReady(f),
  );
  let n = 0;
  for (const f of targets) if (harvest(s, ctx, f.id).ok) n++;
  return n === 0 ? { ok: false, reason: 'invalid' } : { ok: true, n };
}
