/**
 * Slalom training (v3c spec 4.4): side view like the jumps, two lanes. A tap in the top half of the screen
 * (or ↑) sends the horse to the far lane („górą”, the red flags), in the bottom half (or ↓) to the near lane
 * („dołem”, the blue flags); the change is smooth (SLALOM.laneMs). A flag passed on the wrong side wobbles and the
 * run goes on. Arrow hints at the start. Logic: ./train/slalom (pure). onFinish(flags ok, flags).
 */
import type Phaser from 'phaser';
import { SIDE_VIEW, type SideSeason } from '../art/sideView';
import type { Animal } from '../core/types';
import { T } from '../ui/copy';
import type { GameController } from './controller';
import { JUMP } from './jump/physics';
import { SLALOM_SCENE, type TrainingData } from './launch';
import { BG, COL, HORSE_SCREEN_X, HorseRig, MiniGameScene, type ResultCard } from './sceneKit';
import { trainingParams } from './train/progress';
import { createSlalom, stepSlalom, type Lane, type Slalom } from './train/slalom';

const LAY = SIDE_VIEW.slalom;
/** A wrong-side flag sways this long, swapping frames every WOBBLE_STEP_MS. */
const WOBBLE_MS = 900;
const WOBBLE_STEP_MS = 150;

export class SlalomScene extends MiniGameScene<TrainingData> {
  /** Public for the debug autoplay (window.__farma) only. */
  run: Slalom | null = null;
  private pendingLane: Lane | null = null;
  private rig!: HorseRig;
  private flagImgs: Phaser.GameObjects.Image[] = [];
  private flagKeys: string[] = [];
  private flagWobbleKeys: string[] = [];
  /** run.timeMs when a flag was passed on the wrong side (-1 = not, or done swaying). */
  private wobbleAt: number[] = [];
  private shownNext = -1;
  private shownOk = -1;
  private farHint!: Phaser.GameObjects.Text;
  private nearHint!: Phaser.GameObjects.Text;

  constructor(controller: GameController) {
    super(SLALOM_SCENE, controller);
  }

  protected backgroundKey(season: SideSeason): string {
    return BG.key(season);
  }

  protected resetGame(): void {
    this.run = null;
    this.pendingLane = null;
    this.flagImgs = [];
    this.flagKeys = [];
    this.flagWobbleKeys = [];
    this.wobbleAt = [];
    this.shownNext = -1;
    this.shownOk = -1;
  }

  protected buildGame(horse: Animal, stars: number, seed: number): void {
    const tp = trainingParams('slalom', stars);
    const run = createSlalom({ count: tp.count, speed: JUMP.speed.training * tp.speedMul, stars, seed });
    this.run = run;
    run.flags.forEach((f, i) => {
      this.flagKeys[i] = SIDE_VIEW.flag.key(f.side);
      this.flagWobbleKeys[i] = SIDE_VIEW.flag.key(f.side, true);
      this.wobbleAt[i] = -1;
      const img = this.add.image(f.x, LAY.flagGroundY, this.flagKeys[i]).setOrigin(0.5, 1).setDepth(2);
      this.flagImgs[i] = img;
      this.world.push(img);
    });
    this.rig = new HorseRig(this, horse);
    this.world.push(this.rig.box);
    // arrow hints: top half = far lane (red flags), bottom half = near lane (blue flags)
    this.farHint = this.text(30, COL.white).setOrigin(0.5, 0.5).setText(T.train.far).setBackgroundColor(COL.red).setPadding(14, 6, 14, 6);
    this.nearHint = this.text(30, COL.white).setOrigin(0.5, 0.5).setText(T.train.near).setBackgroundColor(COL.blue).setPadding(14, 6, 14, 6);
    this.ui.push(this.farHint, this.nearHint);
  }

  protected layoutExtra(w: number, h: number): void {
    const z = this.zoom;
    // above the band's sky and below the horse's near lane, in screen px around the world band's centre
    const mid = h / 2;
    this.farHint.setPosition(w * 0.72, mid - BG.h * z * 0.12);
    this.nearHint.setPosition(w * 0.72, Math.min(h - 40, mid + BG.h * z * 0.42));
  }

  protected runHint(): string { return T.train.slalomHint; }

  protected step(dtMs: number): void {
    const run = this.run;
    if (!run) return;
    const before = run.next;
    stepSlalom(run, dtMs, this.pendingLane);
    this.pendingLane = null;
    for (let i = before; i < run.next; i++) if (!run.flags[i].ok) this.wobbleAt[i] = run.timeMs;
  }

  protected isFinished(): boolean { return !!this.run?.finished; }

  protected outcome(): { score: number; max: number } {
    return { score: this.run?.ok ?? 0, max: this.run?.flags.length ?? 0 };
  }

  protected resultCard(): ResultCard { return this.trainingCard('slalom'); }

  /** Ask for a lane (starts the run first if needed). Public for the debug autoplay. */
  steer(lane: Lane): void {
    if (!this.accepting || !this.run || this.phase === 'done') return;
    this.start();
    this.pendingLane = lane;
  }

  protected onFieldDown(p: Phaser.Input.Pointer): void {
    this.steer(p.y < this.scale.height / 2 ? 'far' : 'near');
  }

  protected onKey(key: 'up' | 'down'): void { this.steer(key === 'up' ? 'far' : 'near'); }
  protected onHidden(): void { this.pendingLane = null; }

  protected draw(): void {
    const run = this.run;
    if (!run || !this.rig) return;
    this.follow(run.x + this.visibleWidth() * (0.5 - HORSE_SCREEN_X));
    const bottom = LAY.nearGroundY + run.lane * (LAY.farGroundY - LAY.nearGroundY);
    const frame = this.phase === 'run' ? HorseRig.frameAt(run.x, run.speed) : 0;
    this.rig.place(run.x, Math.round(bottom), 0, frame);
    // far lane behind the flags, near lane in front
    this.rig.box.setDepth(run.lane >= 0.5 ? 1 : 3);

    for (let i = 0; i < this.wobbleAt.length; i++) {
      const t0 = this.wobbleAt[i];
      if (t0 < 0) continue;
      const age = run.timeMs - t0;
      if (age >= WOBBLE_MS) {
        this.wobbleAt[i] = -1;
        this.flagImgs[i].setTexture(this.flagKeys[i]);
      } else {
        this.flagImgs[i].setTexture(Math.floor(age / WOBBLE_STEP_MS) % 2 === 0 ? this.flagWobbleKeys[i] : this.flagKeys[i]);
      }
    }
    if (run.ok !== this.shownOk) {
      this.shownOk = run.ok;
      this.progressText.setText(T.jump.clean(run.ok));
    }
    if (run.next !== this.shownNext) {
      this.shownNext = run.next;
      if (run.next > 0) {
        this.hintText.setVisible(false);
        this.farHint.setVisible(false);
        this.nearHint.setVisible(false);
      }
    }
  }
}
