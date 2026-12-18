/**
 * Treat-catching training „Przysmaki” (v3c spec 4.6): the horse stands on the ground of a still side view and
 * walks after the finger (pointer down and move; the mouse works the same), turning to face its way. Treats and
 * junk fall from the sky; a treat gives a heart pop, junk a „−1” pop and a head shake. A counter at the top and a
 * time bar. Falling items carry a light halo so the dark ones (boot, thistle) read on the background (ruling 5).
 * Logic: ./train/treats (pure, field px). onFinish(counter, treats in the round).
 */
import Phaser from 'phaser';
import { SIDE_VIEW, type SideSeason } from '../art/sideView';
import type { Animal } from '../core/types';
import { T } from '../ui/copy';
import type { GameController } from './controller';
import { TREATS_SCENE, type TrainingData } from './launch';
import { BG, COL, HorseRig, MiniGameScene, VIEW_W, type ResultCard } from './sceneKit';
import { createTreats, stepTreats, TREATS, type Treats } from './train/treats';

/** Field width bounds (world px); the field is as wide as the screen shows at the usual zoom. */
const FIELD_MIN = 160;
const FIELD_MAX = 320;
const FX_POOL = 4;
const FX_MS = 700;
const FX_RISE = 14;
const SHAKE_MS = 400;
const HALO_R = 8;
const BAR_W = 240;
const BAR_H = 14;

interface Fx { img: Phaser.GameObjects.Image; at: number; x: number; y: number }

export class TreatsScene extends MiniGameScene<TrainingData> {
  /** Public for the debug autoplay (window.__farma) only. */
  round: Treats | null = null;
  private target: number | null = null;
  private fieldW = VIEW_W;
  private rig!: HorseRig;
  private itemImgs: Phaser.GameObjects.Image[] = [];
  private halos: Phaser.GameObjects.Arc[] = [];
  private fx: Fx[] = [];
  private fxNext = 0;
  private walked = 0;
  private lastX = 0;
  private shownGood = 0;
  private shownBad = 0;
  private shownScore = -1;
  private shakeAt = -1;
  private barBg!: Phaser.GameObjects.Rectangle;
  private barFill!: Phaser.GameObjects.Rectangle;
  private readonly pt = new Phaser.Math.Vector2();

  constructor(controller: GameController) {
    super(TREATS_SCENE, controller);
  }

  protected backgroundKey(season: SideSeason): string {
    return SIDE_VIEW.crossBg.key(season);
  }

  protected viewWidth(): number { return this.fieldW; }
  protected startHint(): string { return T.train.treatsStart; }
  protected runHint(): string { return T.train.treatsHint; }

  protected resetGame(): void {
    this.round = null;
    this.target = null;
    this.itemImgs = [];
    this.halos = [];
    this.fx = [];
    this.fxNext = 0;
    this.walked = 0;
    this.shownGood = 0;
    this.shownBad = 0;
    this.shownScore = -1;
    this.shakeAt = -1;
  }

  protected buildGame(horse: Animal, stars: number, seed: number): void {
    // the field: what the screen shows at the usual zoom (so the whole field is always in view)
    const w = this.scale.width;
    const raw = Math.min(this.scale.height / BG.h, w / VIEW_W);
    const zoom = raw >= 3 ? Math.floor(raw) : Math.max(1, raw);
    this.fieldW = Math.max(FIELD_MIN, Math.min(FIELD_MAX, Math.floor(w / zoom) - 4));
    const game = createTreats({ stars, seed, width: this.fieldW });
    this.round = game;
    this.lastX = game.horseX;

    for (const it of game.items) {
      const halo = this.add.circle(it.x, it.y, HALO_R, 0xffffff, 0.45).setDepth(4).setVisible(false);
      const img = this.add.image(it.x, it.y, SIDE_VIEW.item.key(it.kind)).setOrigin(0.5, 0.5).setDepth(5).setVisible(false);
      this.halos.push(halo);
      this.itemImgs.push(img);
      this.world.push(halo, img);
    }
    this.rig = new HorseRig(this, horse);
    this.world.push(this.rig.box);
    for (let i = 0; i < FX_POOL; i++) {
      const img = this.add.image(0, 0, SIDE_VIEW.fx.heart).setOrigin(0.5, 1).setDepth(6).setVisible(false);
      this.fx.push({ img, at: -1, x: 0, y: 0 });
      this.world.push(img);
    }
    this.barBg = this.add.rectangle(0, 0, BAR_W, BAR_H, COL.nightN).setOrigin(0, 0.5).setStrokeStyle(3, COL.nightN);
    this.barFill = this.add.rectangle(0, 0, BAR_W, BAR_H, COL.green).setOrigin(0, 0.5);
    this.ui.push(this.barBg, this.barFill);
  }

  protected layoutExtra(w: number, h: number): void {
    const top = Math.max(12, Math.round(h * 0.03));
    const y = top + 56 + 22;
    this.barBg.setPosition(w / 2 - BAR_W / 2, y);
    this.barFill.setPosition(w / 2 - BAR_W / 2, y);
  }

  protected step(dtMs: number): void {
    if (this.round) stepTreats(this.round, dtMs, this.target);
  }

  protected isFinished(): boolean { return !!this.round?.finished; }

  protected outcome(): { score: number; max: number } {
    return { score: this.round?.score ?? 0, max: this.round?.max ?? 0 };
  }

  protected resultCard(): ResultCard { return this.trainingCard('treats'); }

  /** Lead the horse to field x (starts the round first if needed). Public for the debug autoplay. */
  aim(x: number): void {
    if (!this.accepting || !this.round || this.phase === 'done') return;
    this.start();
    this.target = x;
  }

  private fieldX(p: Phaser.Input.Pointer): number {
    return this.cameras.main.getWorldPoint(p.x, p.y, this.pt).x;
  }

  protected onFieldDown(p: Phaser.Input.Pointer): void { this.aim(this.fieldX(p)); }

  protected onFieldMove(p: Phaser.Input.Pointer): void {
    if (p.isDown) this.aim(this.fieldX(p));
  }

  protected draw(): void {
    const game = this.round;
    if (!game || !this.rig) return;
    this.follow(game.width / 2);
    const t = game.timeMs;

    // horse: walk frames from the distance walked, a head shake after junk
    this.walked += Math.abs(game.horseX - this.lastX);
    const moving = game.horseX !== this.lastX;
    this.lastX = game.horseX;
    const shake = this.shakeAt >= 0 && t - this.shakeAt < SHAKE_MS ? Math.sin((t - this.shakeAt) / 30) * 8 : 0;
    this.rig.place(game.horseX, BG.groundY, 0, moving ? HorseRig.frameAt(this.walked, game.horseSpeed) : 0, shake, game.facing);

    for (let i = 0; i < game.items.length; i++) {
      const it = game.items[i];
      const show = t >= it.spawnMs && !it.caught && !it.missed;
      const img = this.itemImgs[i];
      if (img.visible !== show) { img.setVisible(show); this.halos[i].setVisible(show); }
      if (show) {
        img.setPosition(Math.round(it.x), Math.round(it.y));
        this.halos[i].setPosition(Math.round(it.x), Math.round(it.y));
      }
    }

    // pops: a heart for a treat, „−1” for junk, above the horse's head
    if (game.good > this.shownGood) { this.shownGood = game.good; this.pop(SIDE_VIEW.fx.heart, game, t); }
    if (game.bad > this.shownBad) { this.shownBad = game.bad; this.pop(SIDE_VIEW.fx.minusOne, game, t); this.shakeAt = t; }
    for (const f of this.fx) {
      if (f.at < 0) continue;
      const k = (t - f.at) / FX_MS;
      if (k >= 1) { f.at = -1; f.img.setVisible(false); continue; }
      f.img.setPosition(f.x, Math.round(f.y - FX_RISE * k)).setAlpha(1 - k * k);
    }

    if (game.score !== this.shownScore) {
      this.shownScore = game.score;
      this.progressText.setText(T.train.treatsScore(game.score));
    }
    this.barFill.setScale(Math.max(0, 1 - t / game.durationMs), 1);
    if (t > 2500 && this.hintText.visible) this.hintText.setVisible(false);
  }

  private pop(key: string, game: Treats, t: number): void {
    const f = this.fx[this.fxNext];
    this.fxNext = (this.fxNext + 1) % this.fx.length;
    f.at = t;
    f.x = Math.round(game.horseX + game.facing * 10);
    f.y = BG.groundY - TREATS.horseTop - 4;
    f.img.setTexture(key).setVisible(true).setAlpha(1).setPosition(f.x, f.y);
  }
}
