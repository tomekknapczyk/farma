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
import { slalomLaneAt, slalomSplitY } from './train/view';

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
  /** Wobble frame shown per flag (change-guarded: no texture swap unless the frame changes). */
  private wobbleShown: boolean[] = [];
  private horseDepth = -1;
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
    this.wobbleShown = [];
    this.horseDepth = -1;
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
      this.wobbleShown[i] = false;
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
    // the tap split lies midway between the lanes: ▲ well above it (in the sky), ▼ below the near lane
    const split = slalomSplitY(h, this.zoom);
    this.farHint.setPosition(w * 0.72, h / 2 - BG.h * this.zoom * 0.12);
    this.nearHint.setPosition(w * 0.72, Math.min(h - 32, split + 12 * this.zoom + 24));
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
    this.steer(slalomLaneAt(p.y, this.scale.height, this.zoom));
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
    // (change-guarded: Phaser re-sorts the display list on every setDepth)
    const depth = run.lane >= 0.5 ? 1 : 3;
    if (depth !== this.horseDepth) { this.horseDepth = depth; this.rig.box.setDepth(depth); }

    for (let i = 0; i < this.wobbleAt.length; i++) {
      const t0 = this.wobbleAt[i];
      if (t0 < 0) continue;
      const age = run.timeMs - t0;
      if (age >= WOBBLE_MS) this.wobbleAt[i] = -1;
      const lean = age < WOBBLE_MS && Math.floor(age / WOBBLE_STEP_MS) % 2 === 0;
      if (lean !== this.wobbleShown[i]) {
        this.wobbleShown[i] = lean;
        this.flagImgs[i].setTexture(lean ? this.flagWobbleKeys[i] : this.flagKeys[i]);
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
