/**
 * Mini-game launchers (v3c spec 4.1, 4.7) and scene keys, kept free of the scene classes so the UI (and its
 * tests) can launch a run without pulling in Phaser scenes.
 */
import type Phaser from 'phaser';
import type { TrainingKind } from './train/progress';

export type JumpMode = 'training' | 'competition';

/** What every mini-game reports: exactly one of these runs, after the farm is back (see jump/session.ts). */
export interface MiniGameCallbacks {
  /** score out of max (clean jumps, flags passed right, clean obstacles, treats counter / treats in the round). */
  onFinish(score: number, max: number): void;
  onCancel(): void;
}

export interface MiniGameData extends MiniGameCallbacks {
  horseId: string;
  /** Layout seed (debug / tests); random when omitted. */
  seed?: number;
}

export interface JumpData extends MiniGameData {
  mode: JumpMode;
}

export interface TrainingData extends MiniGameData {
  kind: TrainingKind;
}

export const JUMP_SCENE = 'jump';
export const SLALOM_SCENE = 'slalom';
export const CROSS_SCENE = 'cross';
export const TREATS_SCENE = 'treats';
export const MINI_SCENES = [JUMP_SCENE, SLALOM_SCENE, CROSS_SCENE, TREATS_SCENE] as const;

const SCENE_OF: Record<TrainingKind, string> = { jumps: JUMP_SCENE, slalom: SLALOM_SCENE, cross: CROSS_SCENE, treats: TREATS_SCENE };

function busy(from: Phaser.Scene): boolean {
  return MINI_SCENES.some((k) => from.scene.isActive(k));
}

/** Opens the jump mini-game (training or competition) over the farm. */
export function launchJump(from: Phaser.Scene, data: JumpData): void {
  if (busy(from)) return;
  from.scene.launch(JUMP_SCENE, data);
}

/** Opens one of the four trainings over the farm (jumps = the jump scene in training mode). */
export function launchTraining(from: Phaser.Scene, data: TrainingData): void {
  if (data.kind === 'jumps') {
    const { kind: _k, ...rest } = data;
    launchJump(from, { ...rest, mode: 'training' });
    return;
  }
  if (busy(from)) return;
  from.scene.launch(SCENE_OF[data.kind], data);
}
