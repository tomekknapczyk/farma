/**
 * Jump mini-game „Skoki” (spec 4.3–4.4; v3c 4.2–4.3): a full-screen side view launched over the farm, as the
 * jumps training or the competition.
 *
 * The frame (farm paused, „Wyjdź”, result card, hidden-tab pause, the exit contract, cameras) is the shared
 * MiniGameScene (./sceneKit). Tap anywhere (or Space / ↑) = jump. Training: fences and speed grow with the
 * horse's stars, the card shows points („Punkty: 6/8”) and stars; competition: unchanged („Czyste skoki: N/M”).
 * onFinish(clean, fences). Physics lives in ./jump/physics (pure).
 */
import type Phaser from 'phaser';
import { SIDE_VIEW, type SideSeason } from '../art/sideView';
import { COMPETITION } from '../core/config';
import type { Animal } from '../core/types';
import { T } from '../ui/copy';
import type { GameController } from './controller';
import { createRun, idealTakeoffX, JUMP, stepRun, type Run } from './jump/physics';
import { JUMP_SCENE, type JumpData } from './launch';
import { BG, HORSE, HORSE_SCREEN_X, HorseRig, MiniGameScene, type ResultCard } from './sceneKit';
import { trainingParams } from './train/progress';

export { JUMP_SCENE, launchJump, type JumpData, type JumpMode } from './launch';

/** Take-off markers on the ground for horses with at most this many stars. */
export const MARKER_MAX_STARS = 1;
/** Marker under the front hooves at the ideal take-off (front hoof centre relative to the horse centre). */
export const FRONT_HOOF_DX = Math.round((HORSE.frontHoofX[0] + HORSE.frontHoofX[1]) / 2 - HORSE.w / 2);
export const MAX_TILT_DEG = 12;

export class JumpScene extends MiniGameScene<JumpData> {
  /** Public for the debug autoplay (window.__farma) only. */
  run: Run | null = null;
  private pending = false;
  private rig!: HorseRig;
  private fenceImgs: Phaser.GameObjects.Image[] = [];
  private fenceDownKeys: string[] = [];
  private fenceShownDown: boolean[] = [];
  private shownNext = -1;
  private shownClean = -1;

  constructor(controller: GameController) {
    super(JUMP_SCENE, controller);
  }

  protected backgroundKey(season: SideSeason): string {
    return BG.key(season);
  }

  protected resetGame(): void {
    this.run = null;
    this.pending = false;
    this.fenceImgs = [];
    this.fenceDownKeys = [];
    this.fenceShownDown = [];
    this.shownNext = -1;
    this.shownClean = -1;
  }

  protected buildGame(horse: Animal, stars: number, seed: number): void {
    const mode = this.data_.mode;
    // training: more fences and a faster run with the stars (v3c spec 4.2); the competition is unchanged
    const tp = trainingParams('jumps', stars);
    const fences = mode === 'competition' ? COMPETITION.fences : tp.count;
    const speed = mode === 'competition' ? JUMP.speed.competition : JUMP.speed.training * tp.speedMul;
    const run = createRun({ fences, speed, stars, seed, oxerChance: JUMP.oxerChance[mode] });
    this.run = run;

    // faint take-off marks for beginners (0–1 stars): where the front hooves are at the ideal moment
    if (run.stars <= MARKER_MAX_STARS) {
      run.fences.forEach((_f, i) => this.world.push(takeoffMark(this, idealTakeoffX(run, i))));
    }
    run.fences.forEach((f, i) => {
      const img = this.add.image(f.x, BG.groundY, SIDE_VIEW.fence.key(f.kind)).setOrigin(0.5, 1).setDepth(2);
      this.fenceImgs[i] = img;
      this.fenceDownKeys[i] = SIDE_VIEW.fence.key(f.kind, true);
      this.fenceShownDown[i] = false;
      this.world.push(img);
    });
    this.rig = new HorseRig(this, horse);
    this.world.push(this.rig.box);
  }

  protected runHint(): string { return T.jump.hint; }

  protected step(dtMs: number): void {
    if (!this.run) return;
    stepRun(this.run, dtMs, this.pending);
    this.pending = false;
  }

  protected isFinished(): boolean { return !!this.run?.finished; }

  protected outcome(): { score: number; max: number } {
    return { score: this.run?.clean ?? 0, max: this.run?.fences.length ?? 0 };
  }

  protected resultCard(): ResultCard {
    if (this.data_.mode === 'competition') {
      const { score, max } = this.outcome();
      return { title: T.jump.result(score, max) };
    }
    return this.trainingCard('jumps');
  }

  /** A tap or key: start the run, or jump (applied on the next update). Public for the debug autoplay. */
  press(): void {
    if (!this.accepting || !this.run) return;
    if (this.start()) return;
    if (this.phase === 'run') this.pending = true;
  }

  protected onFieldDown(): void { this.press(); }
  protected onKey(key: 'up' | 'down'): void { if (key === 'up') this.press(); }
  protected onHidden(): void { this.pending = false; }

  protected draw(): void {
    const run = this.run;
    if (!run || !this.rig) return;
    this.follow(run.x + this.visibleWidth() * (0.5 - HORSE_SCREEN_X));
    drawJumper(this.rig, run, run.x, BG.groundY, run.speed, this.phase === 'run', 0);

    for (let i = 0; i < run.fences.length; i++) {
      if (run.fences[i].hit && !this.fenceShownDown[i]) {
        this.fenceShownDown[i] = true;
        this.fenceImgs[i].setTexture(this.fenceDownKeys[i]);
      }
    }
    if (run.clean !== this.shownClean) {
      this.shownClean = run.clean;
      this.progressText.setText(T.jump.clean(run.clean));
    }
    if (run.next !== this.shownNext) {
      this.shownNext = run.next;
      if (run.next > 0) this.hintText.setVisible(false);
    }
  }
}

/** Faint take-off mark on the ground: where the front hooves are at the ideal moment. */
export function takeoffMark(scene: Phaser.Scene, idealX: number, groundY: number = BG.groundY): Phaser.GameObjects.Rectangle {
  return scene.add.rectangle(Math.round(idealX) + FRONT_HOOF_DX, groundY + 1, 6, 2, 0xffffff, 0.45).setOrigin(0.5, 0).setDepth(1);
}

/**
 * Draws a jumping horse (jumps and cross): run frames on the ground (from the distance, ~10 fps at the speed), the
 * jump frame in the air with the nose up while rising and down while falling; `slopeDeg` tilts it on the ground.
 */
export function drawJumper(
  rig: HorseRig, j: { onGround: boolean; horseY: number; vy: number; v0: number },
  x: number, bottom: number, speed: number, running: boolean, slopeDeg: number,
): void {
  if (j.onGround) {
    rig.place(x, bottom, j.horseY, running ? HorseRig.frameAt(x, speed) : 0, slopeDeg);
  } else {
    const angle = -Math.max(-MAX_TILT_DEG, Math.min(MAX_TILT_DEG, (j.vy / j.v0) * MAX_TILT_DEG));
    rig.place(x, bottom, j.horseY, null, angle);
  }
}
