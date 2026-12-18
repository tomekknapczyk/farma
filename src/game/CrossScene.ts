/**
 * Cross-country training „Cross” (v3c spec 4.5): like the jumps, over terrain obstacles on the meadow-with-forest
 * background of the season. Tap (Space / ↑) = jump; on a double a quick tap-tap clears both logs. Hills need no
 * jump: the horse runs over them (slower up, faster down) and tilts with the slope. Logic: ./train/cross (pure).
 * onFinish(clean, max); the card shows points and stars (./sceneKit).
 */
import type Phaser from 'phaser';
import { textureFor } from '../art/registry';
import { SIDE_VIEW, type SideSeason } from '../art/sideView';
import type { Animal } from '../core/types';
import { T } from '../ui/copy';
import type { GameController } from './controller';
import { JUMP } from './jump/physics';
import { drawJumper, MARKER_MAX_STARS, takeoffMark } from './JumpScene';
import { CROSS_SCENE, type TrainingData } from './launch';
import { BG, HORSE_SCREEN_X, HorseRig, MiniGameScene, type ResultCard } from './sceneKit';
import { createCross, idealCrossTakeoffX, stepCross, terrainAt, type Cross } from './train/cross';
import { trainingParams } from './train/progress';

const ART = SIDE_VIEW.cross;
const RAD_TO_DEG = 180 / Math.PI;

export class CrossScene extends MiniGameScene<TrainingData> {
  /** Public for the debug autoplay (window.__farma) only. */
  run: Cross | null = null;
  private pending = false;
  private rig!: HorseRig;
  private barImgs: Phaser.GameObjects.Image[] = [];
  private barDownKeys: (string | null)[] = [];
  private barShownDown: boolean[] = [];
  private shownNext = -1;
  private shownClean = -1;

  constructor(controller: GameController) {
    super(CROSS_SCENE, controller);
  }

  protected backgroundKey(season: SideSeason): string {
    return SIDE_VIEW.crossBg.key(season);
  }

  protected resetGame(): void {
    this.run = null;
    this.pending = false;
    this.barImgs = [];
    this.barDownKeys = [];
    this.barShownDown = [];
    this.shownNext = -1;
    this.shownClean = -1;
  }

  protected buildGame(horse: Animal, stars: number, seed: number): void {
    const tp = trainingParams('cross', stars);
    const run = createCross({ count: tp.count, speed: JUMP.speed.training * tp.speedMul, stars, seed });
    this.run = run;
    const season = this.season;
    for (const o of run.obstacles) {
      if (o.kind !== 'hill') continue;
      this.world.push(this.add.image((o.x + o.x2) / 2, BG.groundY, textureFor(ART.key('hill'), season)).setOrigin(0.5, 1).setDepth(1));
    }
    if (run.stars <= MARKER_MAX_STARS) {
      run.bars.forEach((_b, i) => this.world.push(takeoffMark(this, idealCrossTakeoffX(run, i))));
    }
    run.bars.forEach((b, i) => {
      const img = this.add.image(b.x, BG.groundY, textureFor(ART.key(b.kind), season)).setDepth(2);
      if (b.kind === 'ditch') img.setOrigin(0.5, ART.ditch.originY);
      else img.setOrigin(0.5, 1);
      this.barImgs[i] = img;
      this.barDownKeys[i] = b.kind === 'ditch' ? null : textureFor(ART.key(b.kind, true), season);
      this.barShownDown[i] = false;
      this.world.push(img);
    });
    this.rig = new HorseRig(this, horse);
    this.world.push(this.rig.box);
  }

  protected runHint(): string { return T.train.crossHint; }

  protected step(dtMs: number): void {
    if (!this.run) return;
    stepCross(this.run, dtMs, this.pending);
    this.pending = false;
  }

  protected isFinished(): boolean { return !!this.run?.finished; }

  protected outcome(): { score: number; max: number } {
    return { score: this.run?.clean ?? 0, max: this.run?.max ?? 0 };
  }

  protected resultCard(): ResultCard { return this.trainingCard('cross'); }

  /** A tap or key: start, or jump (applied on the next update). Public for the debug autoplay. */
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
    const ground = terrainAt(run, run.x);
    // nose up uphill, down downhill (only on the ground; in the air the jump tilt wins)
    const slope = run.onGround ? -Math.atan((terrainAt(run, run.x + 2) - terrainAt(run, run.x - 2)) / 4) * RAD_TO_DEG : 0;
    drawJumper(this.rig, run, run.x, BG.groundY - Math.round(ground), run.speed, this.phase === 'run', slope);

    for (let i = 0; i < run.bars.length; i++) {
      const down = this.barDownKeys[i];
      if (run.bars[i].hit && !this.barShownDown[i]) {
        this.barShownDown[i] = true;
        if (down) this.barImgs[i].setTexture(down);
        else this.barImgs[i].setTint(0x8fb8ff); // a splash: the ditch has no knocked variant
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
