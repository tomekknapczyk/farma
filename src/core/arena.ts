import { COMPETITION, MAX_HEARTS, SEASON_MS, SKILL_STARS, TRAINING, TRANSITION_MS } from './config';
import { addXp } from './economy';
import { heartsOf } from './horsecare';
import { getSeasonInfo } from './seasons';
import { newId } from './state';
import type { ActionResult, Animal, Ctx, GameState, Season } from './types';

/** Filled by finishCompetition for the result screen: the player's score and the 4 rival scores it was ranked against. */
export interface CompetitionScores { score: number; rivals: number[] }

const YEAR_MS = 4 * (SEASON_MS + TRANSITION_MS);

export function hasArena(s: GameState): boolean {
  return s.buildings.some((b) => b.kind === 'arena');
}

/** 0..5 stars from training points (SKILL_STARS thresholds). */
export function starsOf(a: Animal): number {
  const skill = a.skill ?? 0;
  let stars = 0;
  for (let i = 1; i < SKILL_STARS.length; i++) if (skill >= SKILL_STARS[i]) stars = i;
  return stars;
}

/** Shared checks: arena built, adult, healthy horse. */
function ready(s: GameState, horseId: string): { ok: true; horse: Animal } | { ok: false; reason: 'invalid' | 'young' | 'sick' } {
  const a = s.animals.find((v) => v.id === horseId);
  if (!a || a.species !== 'horse' || !hasArena(s)) return { ok: false, reason: 'invalid' };
  if (a.youngMsLeft > 0) return { ok: false, reason: 'young' };
  if (a.sick) return { ok: false, reason: 'sick' };
  return { ok: true, horse: a };
}

export function canTrain(s: GameState, horseId: string): ActionResult {
  const r = ready(s, horseId);
  if (!r.ok) return r;
  if (s.timeMs < (r.horse.trainAtMs ?? 0)) return { ok: false, reason: 'not-ready' };
  return { ok: true };
}

/**
 * Call with the result of a finished training: `score` out of `max` (clean jumps, flags passed right, clean
 * obstacles, treats). It becomes points = round(TRAINING.points x score / max), score clamped to 0..max, max <= 0 → 0.
 * An abandoned run is simply never reported (nothing is consumed).
 */
export function finishTraining(s: GameState, ctx: Ctx, horseId: string, score: number, max: number): ActionResult {
  const r = canTrain(s, horseId);
  if (!r.ok) return r;
  const a = s.animals.find((v) => v.id === horseId) as Animal;
  const n = trainingPoints(score, max);
  a.skill = (a.skill ?? 0) + n;
  a.trainAtMs = s.timeMs + TRAINING.restMs;
  a.happiness = Math.max(0, (a.happiness ?? 0) - TRAINING.happinessCost);
  addXp(s, ctx, TRAINING.xpBase + n);
  return { ok: true };
}

/** 0..TRAINING.points for a training result (spec 4.1). */
export function trainingPoints(score: number, max: number): number {
  if (!(max > 0) || !Number.isFinite(max) || !Number.isFinite(score)) return 0;
  return Math.round((TRAINING.points * Math.max(0, Math.min(max, score))) / max);
}

function clampClean(clean: number, max: number): number {
  return Number.isFinite(clean) ? Math.max(0, Math.min(max, Math.floor(clean))) : 0;
}

export function currentCompetition(s: GameState): { year: number; season: Season; available: boolean } {
  const year = Math.floor(s.timeMs / YEAR_MS);
  const season = getSeasonInfo(s.timeMs).season;
  const c = s.competition;
  const taken = !!c && c.year === year && c.season === season;
  return { year, season, available: hasArena(s) && !taken };
}

/** The pair (year, season) is taken from the start; an unfinished run is not refunded. */
export function startCompetition(s: GameState, _ctx: Ctx, horseId: string): ActionResult {
  const r = ready(s, horseId);
  if (!r.ok) return r;
  const cur = currentCompetition(s);
  if (!cur.available) return { ok: false, reason: 'not-ready' };
  s.competition = { year: cur.year, season: cur.season, done: false };
  return { ok: true };
}

/**
 * Settles the competition opened by startCompetition (whatever the season is now; the trophy gets the start pair).
 * Returns `{ ok: true, n: place }`, place 1..(rivals+1) = 1 + rivals scoring above the player. Rival scores use
 * ctx.rng only (one draw each). `out` (optional) receives the player's score and the rival scores (result screen).
 */
export function finishCompetition(
  s: GameState, ctx: Ctx, horseId: string, clean: number, out?: CompetitionScores,
): ActionResult {
  const comp = s.competition;
  const a = s.animals.find((v) => v.id === horseId);
  if (!comp || comp.done || !a || a.species !== 'horse') return { ok: false, reason: 'invalid' };
  const held = s.trophies.length;
  const score = clampClean(clean, COMPETITION.fences) + COMPETITION.starBonus * starsOf(a)
    + (heartsOf(a) >= MAX_HEARTS ? COMPETITION.fullHeartsBonus : 0);
  const lo = Math.min(6 + held, 9), hi = Math.min(9 + held, 12);
  let place = 1;
  const rivals: number[] = [];
  for (let i = 0; i < COMPETITION.rivals; i++) {
    const r = lo + ctx.rng.next() * (hi - lo);
    rivals.push(r);
    if (r > score) place++;
  }
  if (out) { out.score = score; out.rivals = rivals; }
  const prize = COMPETITION.prizes[place - 1];
  const coins = prize ? prize.coins : COMPETITION.restCoins;
  const xp = prize ? prize.xp : COMPETITION.restXp;
  if (prize) s.rosettes[prize.rosette]++;
  s.coins += coins;
  addXp(s, ctx, xp);
  s.trophies.push({ id: newId(s, 't'), year: comp.year, season: comp.season, place, horseName: a.name ?? '' });
  comp.done = true;
  const b = s.buildings.find((v) => v.id === a.buildingId);
  ctx.events.push({ type: 'gain', x: b?.x ?? 0, y: b?.y ?? 0, coins, xp, animalId: a.id });
  return { ok: true, n: place };
}
