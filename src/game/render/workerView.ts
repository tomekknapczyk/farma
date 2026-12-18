/**
 * Pure helpers for drawing workers (no Phaser): where the feet are, which frame, which way they face,
 * and the field-pick toggle. Everything used per frame returns numbers or strings from fixed tables,
 * so the render loop allocates nothing.
 */
import type { WorkerFrame } from '../../art/sprites/round5';
import { WORKER_LOOKS } from '../../core/config';
import type { Worker, WorkerLook, WorkerNeed } from '../../core/types';
import { TILE_H, TILE_W } from '../iso';

/** One walk frame lasts this long (walk0, walk1, walk0, ...). */
export const WALK_FRAME_MS = 200;
/** Bubble bottom (origin 0.5, 1) this far above the feet: just over the head (sprites are 20 px tall). */
export const BUBBLE_DY = 20;

type Pose = Pick<Worker, 'x' | 'y' | 'tx' | 'ty' | 'working'>;

/** World x of the feet: the centre of tile (x, y), fractional tiles in between (same as isoToScreen(x + 0.5, y + 0.5)). */
export function workerScreenX(x: number, y: number): number {
  return (x - y) * (TILE_W / 2);
}

/** World y of the feet (see workerScreenX). */
export function workerScreenY(x: number, y: number): number {
  return (x + y + 1) * (TILE_H / 2);
}

const walking = (w: Pose): boolean => w.x !== w.tx || w.y !== w.ty;

/** `clockMs` = any running clock (the view's own), only its phase matters. */
export function workerFrame(w: Pose, clockMs: number): WorkerFrame {
  if (walking(w)) return Math.floor(clockMs / WALK_FRAME_MS) % 2 === 0 ? 'walk0' : 'walk1';
  return w.working ? 'work' : 'idle';
}

/** flipX (sprites face right): facing left while walking left on screen; otherwise keeps `prev`. */
export function workerFlip(w: Pose, prev: boolean): boolean {
  if (!walking(w)) return prev;
  const screenDx = (w.tx - w.x) - (w.ty - w.y);
  if (Math.abs(screenDx) < 1e-6) return prev;
  return screenDx < 0;
}

const FRAMES: readonly WorkerFrame[] = ['idle', 'walk0', 'walk1', 'work'];
const TEXTURES = Object.fromEntries(
  WORKER_LOOKS.map((look) => [look, Object.fromEntries(FRAMES.map((f) => [f, `worker-${look}-${f}`]))]),
) as Record<WorkerLook, Record<WorkerFrame, string>>;

export function workerTexture(look: WorkerLook, frame: WorkerFrame): string {
  return (TEXTURES[look] ?? TEXTURES[WORKER_LOOKS[0]])[frame];
}

const BUBBLE_KEYS: Record<WorkerNeed, string> = {
  feed: 'bubble-feed', input: 'bubble-input', coins: 'bubble-coins', sick: 'bubble-sick', sleep: 'bubble-sleep',
  contract: 'bubble-contract',
};

export function bubbleKey(need: WorkerNeed | null): string | null {
  return need === null ? null : BUBBLE_KEYS[need] ?? null;
}

/** Field-pick tap on field `id`: unselects it, or selects it while fewer than `max` are selected (else null = ignored). */
export function toggleFieldPick(selected: readonly string[], id: string, max: number): string[] | null {
  if (selected.includes(id)) return selected.filter((v) => v !== id);
  if (selected.length >= max) return null;
  return [...selected, id];
}
