import { BREEDS, HORSE_CARE, HORSE_NAMES, HORSE_NAME_MAX, MAX_HEARTS, XP } from './config';
import { addXp } from './economy';
import { nameChars } from './state';
import type { ActionResult, Animal, Ctx, GameState, Rng } from './types';

/** Trims, strips control characters, cuts at HORSE_NAME_MAX grapheme clusters; empty -> fallback. */
export function cleanName(raw: string, fallback: string): string {
  // eslint-disable-next-line no-control-regex
  const t = raw.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim();
  const chars = nameChars(t);
  const cut = (chars.length > HORSE_NAME_MAX ? chars.slice(0, HORSE_NAME_MAX).join('') : t).trim();
  return cut === '' ? fallback : cut;
}

/** A listed name no horse uses (uniformly via one rng draw); any listed name if all are taken. */
export function suggestName(s: GameState, rng: Rng): string {
  const used = new Set(s.animals.filter((a) => a.species === 'horse').map((a) => a.name));
  const free = HORSE_NAMES.filter((n) => !used.has(n));
  const pool = free.length > 0 ? free : HORSE_NAMES;
  return pool[Math.min(Math.floor(rng.next() * pool.length), pool.length - 1)];
}

/** Hearts shown to the player: happiness rounded down to halves. */
export function heartsOf(a: Animal): number {
  return Math.floor((a.happiness ?? 0) * 2) / 2;
}

/** Born on farm: base * (1 + salePerHeart * full hearts); bought: base price (no buy-brush-sell loop). */
export function horseSalePrice(a: Animal): number {
  const base = BREEDS[a.breed as keyof typeof BREEDS].sale;
  if (!a.bornOnFarm) return base;
  return Math.round(base * (1 + HORSE_CARE.salePerHeart * Math.floor(a.happiness ?? 0)));
}

function findHorse(s: GameState, id: string): Animal | undefined {
  const a = s.animals.find((v) => v.id === id);
  return a && a.species === 'horse' && a.careAtMs ? a : undefined;
}

export function renameHorse(s: GameState, ctx: Ctx, horseId: string, raw: string): ActionResult {
  const a = findHorse(s, horseId);
  if (!a) return { ok: false, reason: 'invalid' };
  // the suggestion (one rng draw) only when the cleaned name is empty: a valid rename never touches the rng
  const name = cleanName(raw, '');
  a.name = name !== '' ? name : suggestName(s, ctx.rng);
  return { ok: true };
}

function care(s: GameState, ctx: Ctx, horseId: string, kind: 'brush' | 'hooves'): ActionResult {
  const a = findHorse(s, horseId);
  if (!a || !a.careAtMs) return { ok: false, reason: 'invalid' };
  if (a.sick) return { ok: false, reason: 'sick' };
  if (s.timeMs < a.careAtMs[kind]) return { ok: false, reason: 'not-ready' };
  const hearts = kind === 'brush' ? HORSE_CARE.brushHearts : HORSE_CARE.hoovesHearts;
  const cooldown = kind === 'brush' ? HORSE_CARE.brushCooldownMs : HORSE_CARE.hoovesCooldownMs;
  const before = a.happiness ?? 0;
  a.happiness = Math.min(MAX_HEARTS, before + hearts);
  a.careAtMs[kind] = s.timeMs + cooldown;
  if (a.happiness > before) addXp(s, ctx, XP[kind]);
  return { ok: true };
}

export function brushHorse(s: GameState, ctx: Ctx, horseId: string): ActionResult {
  return care(s, ctx, horseId, 'brush');
}

export function cleanHooves(s: GameState, ctx: Ctx, horseId: string): ActionResult {
  return care(s, ctx, horseId, 'hooves');
}

/** Happiness falls 1 heart per 20 game minutes, floor 0 (nothing else happens at 0). */
export function updateHorseCare(s: GameState, dt: number): void {
  for (const a of s.animals) {
    if (a.species === 'horse' && a.happiness !== undefined) {
      a.happiness = Math.max(0, a.happiness - dt * HORSE_CARE.decayPerMs);
    }
  }
}
