import { BREEDS, HORSE_CARE, HORSE_NAMES, HORSE_NAME_MAX, MAX_HEARTS, XP } from './config';
import { addXp } from './economy';
import { nameChars } from './state';
import type { ActionResult, Animal, Ctx, GameState, Rng } from './types';

/** Control, zero-width (except ZWJ) and bidi control characters: never part of a name. */
// eslint-disable-next-line no-control-regex
const NAME_STRIP = /[\u0000-\u001f\u007f-\u009f\u200b\u200c\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
/** ZWJ (U+200D) joins emoji (👨‍👩‍👧) so it stays inside a name, but not at its ends. */
const EDGE_ZWJ = /^[\s\u200d]+|[\s\u200d]+$/g;
/** Nothing visible left: only spaces, ZWJ and variation selectors. */
const INVISIBLE_ONLY = /^[\s\u200d\ufe0e\ufe0f]*$/;

/**
 * Trims, strips control, zero-width and bidi control characters, cuts at HORSE_NAME_MAX grapheme clusters;
 * empty (or nothing visible) -> fallback.
 */
export function cleanName(raw: string, fallback: string): string {
  const t = raw.replace(NAME_STRIP, '').replace(EDGE_ZWJ, '');
  const chars = nameChars(t);
  const cut = (chars.length > HORSE_NAME_MAX ? chars.slice(0, HORSE_NAME_MAX).join('') : t).replace(EDGE_ZWJ, '');
  return INVISIBLE_ONLY.test(cut) ? fallback : cut;
}

/** A listed name no horse uses (uniformly via one rng draw); any listed name if all are taken. */
export function suggestName(s: GameState, rng: Rng): string {
  const used = new Set(s.animals.filter((a) => a.species === 'horse').map((a) => a.name));
  const free = HORSE_NAMES.filter((n) => !used.has(n));
  const pool = free.length > 0 ? free : HORSE_NAMES;
  return pool[Math.min(Math.floor(rng.next() * pool.length), pool.length - 1)];
}

/** Float noise below this never shows an extra half heart (e.g. 2 + 1e-12 shows 2). */
const HEART_EPS = 1e-9;

/**
 * Hearts shown to the player, 0..MAX_HEARTS in halves: happiness rounded UP to halves, so a heart stays on
 * screen until it has fully worn off (brushed to 3 -> 3 hearts for the next 10 game minutes) and 0 means
 * truly 0. The single source of hearts for every rule: display, sad icon, birth boost, sale price,
 * competition bonus and care XP.
 */
export function heartsOf(a: Animal): number {
  const h = Math.ceil((a.happiness ?? 0) * 2 - HEART_EPS) / 2;
  return Math.min(MAX_HEARTS, Math.max(0, h));
}

/** Full hearts shown (0..3): what the sale price and the competition bonus count. */
export function fullHeartsOf(a: Animal): number {
  return Math.floor(heartsOf(a));
}

/** Born on farm: base * (1 + salePerHeart * full hearts shown); bought: base price (no buy-brush-sell loop). */
export function horseSalePrice(a: Animal): number {
  const base = BREEDS[a.breed as keyof typeof BREEDS].sale;
  if (!a.bornOnFarm) return base;
  return Math.round(base * (1 + HORSE_CARE.salePerHeart * fullHeartsOf(a)));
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
  const shownBefore = heartsOf(a);
  a.happiness = Math.min(MAX_HEARTS, (a.happiness ?? 0) + hearts);
  a.careAtMs[kind] = s.timeMs + cooldown;
  if (heartsOf(a) > shownBefore) addXp(s, ctx, XP[kind]); // XP when the shown hearts go up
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
