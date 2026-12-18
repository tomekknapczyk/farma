/**
 * Training kinds and their progression with the horse's stars (v3c spec 4.2). Pure, Phaser-free.
 */
import { TRAIN } from '../../core/config';

export type TrainingKind = keyof typeof TRAIN.base;

/** Panel order (spec 4.1). */
export const TRAINING_KINDS: readonly TrainingKind[] = ['jumps', 'slalom', 'cross', 'treats'];

/**
 * speedMul multiplies the kind's base speed (jumps/cross/slalom: JUMP.speed.training; treats: fall and walk speed);
 * count = fences (jumps), flags (slalom), jumpable obstacles (cross, hills extra) or good items (treats).
 */
export function trainingParams(kind: TrainingKind, stars: number): { speedMul: number; count: number } {
  const s = clampStars(stars);
  return { speedMul: 1 + TRAIN.speedPerStar * s, count: TRAIN.base[kind] + s };
}

/** Stars as a whole number 0..5. */
export function clampStars(stars: number): number {
  return Math.max(0, Math.min(5, Math.floor(Number.isFinite(stars) ? stars : 0)));
}
