import { GEAR, XP } from './config';
import { addXp, spend } from './economy';
import type { ActionResult, Animal, Ctx, GameState, GearSlot, RosetteColor } from './types';

export const GEAR_LEVEL = 5; // same as the stable

/** Gear ids that fit `slot`, in catalog order. */
export function gearForSlot(slot: GearSlot): string[] {
  return Object.keys(GEAR).filter((id) => GEAR[id].slot === slot);
}

/** Atomic: coins and every rosette colour are checked before anything is deducted. */
export function buyGear(s: GameState, ctx: Ctx, gearId: string): ActionResult {
  if (!Object.prototype.hasOwnProperty.call(GEAR, gearId)) return { ok: false, reason: 'invalid' };
  if (s.level < GEAR_LEVEL) return { ok: false, reason: 'locked' };
  if (s.ownedGear.includes(gearId)) return { ok: false, reason: 'invalid' };
  const def = GEAR[gearId];
  const coins = def.coins ?? 0;
  const rosettes = Object.entries(def.rosettes ?? {}) as [RosetteColor, number][];
  if (s.coins < coins) return { ok: false, reason: 'no-money' };
  if (rosettes.some(([c, n]) => s.rosettes[c] < n)) return { ok: false, reason: 'no-item' };
  spend(s, coins);
  for (const [c, n] of rosettes) s.rosettes[c] -= n;
  s.ownedGear.push(gearId);
  addXp(s, ctx, XP.buy);
  return { ok: true };
}

/** gearId null clears the slot. The same item may be worn by several horses. No XP. */
export function equipGear(s: GameState, ctx: Ctx, horseId: string, gearId: string | null, slot: GearSlot): ActionResult {
  void ctx;
  const horse: Animal | undefined = s.animals.find((a) => a.id === horseId && a.species === 'horse');
  if (!horse) return { ok: false, reason: 'invalid' };
  if (gearId !== null) {
    if (!s.ownedGear.includes(gearId) || !Object.prototype.hasOwnProperty.call(GEAR, gearId) || GEAR[gearId].slot !== slot) {
      return { ok: false, reason: 'invalid' };
    }
  }
  const outfit = horse.outfit ?? { blanket: null, saddle: null, ribbon: null, halter: null };
  outfit[slot] = gearId;
  horse.outfit = outfit;
  return { ok: true };
}
