/**
 * Shared frame of every mini-game scene (jumps/competition, slalom, cross, treats; v3c spec 4.7): one place for
 * - the life cycle: the farm sleeps and its time stands still (JumpSession), exactly one callback after the farm is
 *   back, an error or an external stop = onCancel, a hidden tab pauses (no catch-up after it);
 * - two cameras: the main camera zoomed onto the 120-px-high side-view world, a UI camera in CSS px (buttons ≥ 48 px);
 * - the side-view background (tiles scrolled with the camera) and the soil below it on tall screens;
 * - the header (horse name, progress text, hint), „Wyjdź” (nothing consumed) and the result card with „Dalej”
 *   (locked for a moment so a spam tap cannot dismiss it unseen; „Wyjdź” is hidden then, the result cannot be lost);
 * - the horse sprite with its gear overlays (HorseRig).
 * A game only builds its world (buildGame), steps and draws its run and reacts to the pointer.
 * Everything is created in create()/buildGame(); update() only moves existing objects (no per-frame allocation).
 *
 * Phaser lives here, so this is not under train/ (that folder is pure logic).
 */
import Phaser from 'phaser';
import { SIDE_VIEW, type SideBreed, type SideFrame, type SideSeason } from '../art/sideView';
import { starsOf, trainingPoints } from '../core/arena';
import { GEAR_SLOTS, TRAINING } from '../core/config';
import { getSeasonInfo } from '../core/seasons';
import type { Animal } from '../core/types';
import { T } from '../ui/copy';
import type { GameController } from './controller';
import { JumpSession, TapArm, type JumpOutcome } from './jump/session';
import type { MiniGameData } from './launch';
import { gearLayers } from './render/animalArt';
import type { TrainingKind } from './train/progress';

export const BG = SIDE_VIEW.bg;
export const HORSE = SIDE_VIEW.horse;
/** The horse container pivots at the body's middle (so a tilt rotates around the barrel). */
export const PIVOT_DY = HORSE.h / 2;
/** Horse sits at this fraction of the visible width from the left in the running games: obstacles come from the right. */
export const HORSE_SCREEN_X = 0.3;
/** Wanted visible world width (px): obstacles ~2 s ahead at training speed (iPad 1024×768: zoom 6, portrait 4). */
export const VIEW_W = 170;
/** „Dalej” ignores taps this long after the result card appears (a spam-tapping child must see it). */
const RESULT_LOCK_MS = 700;
const MAX_FRAME_MS = 50;
export const BTN_H = 56;
export const FONT = "ui-rounded, 'SF Pro Rounded', 'Nunito', system-ui, -apple-system, sans-serif";
export const COL = {
  night: '#222034', white: '#ffffff', yellow: '#fbf236', red: '#ac3232', blue: '#5b6ee1',
  sand: 0xeec39a, brownD: 0x663931, green: 0x6abe30, greenD: 0x37946e, nightN: 0x222034,
};
const FARM_SCENE = 'farm';
const STAR_PX = 36;
const STARS = 5;

export type Phase = 'ready' | 'run' | 'done';

/** What the result card shows: a big title, an optional line under it and optionally the horse's stars. */
export interface ResultCard { title: string; sub?: string; stars?: number }

type GO = Phaser.GameObjects.GameObject;

/** The side-view horse with its gear overlays in one container (pivot at the body's middle). */
export class HorseRig {
  readonly box: Phaser.GameObjects.Container;
  private img: Phaser.GameObjects.Image;
  private frameKeys: string[];
  private jumpKey: string;

  constructor(scene: Phaser.Scene, horse: Animal) {
    const breed = (horse.breed ?? 'pony') as SideBreed;
    this.frameKeys = HORSE.runFrames.map((fr: SideFrame) => HORSE.key(breed, fr));
    this.jumpKey = HORSE.key(breed, 'jump');
    this.img = scene.add.image(0, PIVOT_DY, this.frameKeys[0]).setOrigin(0.5, 1);
    const layers = gearLayers(horse);
    const children: Phaser.GameObjects.Image[] = [this.img];
    GEAR_SLOTS.forEach((slot, i) => {
      const l = layers[i];
      if (!l) return;
      children.push(scene.add.image(0, PIVOT_DY, SIDE_VIEW.gear.key(slot)).setOrigin(0.5, 1).setTint(l.tint));
    });
    this.box = scene.add.container(0, 0, children).setDepth(3);
  }

  /** Run frame (0..3) for a distance travelled at a speed (px/s), ~10 fps at that speed. */
  static frameAt(dist: number, speed: number): number {
    return ((Math.floor(dist / (speed * HORSE.runFrameMs / 1000)) % 4) + 4) % 4;
  }

  /**
   * Places the horse: `bottom` = y of the hooves' ground line, `lift` px above it (a jump), run frame `frame`
   * (null = the jump frame), tilt in degrees, facing (1 right, -1 left).
   */
  place(x: number, bottom: number, lift: number, frame: number | null, angle = 0, facing: 1 | -1 = 1): void {
    const key = frame === null ? this.jumpKey : this.frameKeys[frame];
    const bob = frame === null ? 0 : HORSE.runBob[frame];
    if (this.img.texture.key !== key) this.img.setTexture(key);
    this.box.setPosition(Math.round(x), bottom - PIVOT_DY - Math.round(lift) + bob).setAngle(angle);
    if (this.box.scaleX !== facing) this.box.setScale(facing, 1);
  }
}

export abstract class MiniGameScene<D extends MiniGameData = MiniGameData> extends Phaser.Scene {
  protected data_!: D;
  protected horse: Animal | undefined;
  /** Public for the debug autoplay (window.__farma) only. */
  phase: Phase = 'ready';
  protected season: SideSeason = 'summer';
  private session: JumpSession | null = null;
  private hiddenPause = false;
  private skipFrame = false;
  private exitArm = new TapArm();
  private nextArm = new TapArm();
  private nextLit = true;
  private built = false;

  protected uiCam!: Phaser.Cameras.Scene2D.Camera;
  protected world: GO[] = [];
  protected ui: GO[] = [];
  protected zoom = 1;
  private bgTiles: Phaser.GameObjects.Image[] = [];
  private bgKey = '';

  protected nameText!: Phaser.GameObjects.Text;
  protected progressText!: Phaser.GameObjects.Text;
  protected hintText!: Phaser.GameObjects.Text;
  private exitBtn!: Phaser.GameObjects.Container;
  private result!: Phaser.GameObjects.Container;
  private panel!: Phaser.GameObjects.Rectangle;
  private nextBtn!: Phaser.GameObjects.Container;
  private resultText!: Phaser.GameObjects.Text;
  private resultSub!: Phaser.GameObjects.Text;
  private resultStars: Phaser.GameObjects.Image[] = [];

  constructor(key: string, protected controller: GameController) {
    super(key);
  }

  // --- what a game provides -------------------------------------------------------------------

  /** Background texture for the season. */
  protected abstract backgroundKey(season: SideSeason): string;
  /** Clear the game's own per-run fields (called from init; a scene object is reused across runs). */
  protected abstract resetGame(): void;
  /** Create the run and its world objects (push them to this.world); extra UI objects go to this.ui. */
  protected abstract buildGame(horse: Animal, stars: number, seed: number): void;
  /** Advance the run by dt ms (phase 'run' only). */
  protected abstract step(dtMs: number): void;
  /** Position everything for the current state (also on open and resize); call follow()/setView() for the camera. */
  protected abstract draw(): void;
  protected abstract isFinished(): boolean;
  /** The result: score out of max (what onFinish receives). */
  protected abstract outcome(): { score: number; max: number };
  protected abstract resultCard(): ResultCard;
  /** Text that replaces the start hint once the run starts. */
  protected abstract runHint(): string;
  /** A pointer went down on the field (not on a button). The first one in 'ready' starts the run first. */
  protected abstract onFieldDown(p: Phaser.Input.Pointer): void;
  /** Visible world width the zoom aims for. */
  protected viewWidth(): number { return VIEW_W; }
  protected startHint(): string { return T.jump.start; }
  protected onFieldMove(_p: Phaser.Input.Pointer): void {}
  /** Space / ↑ / ↓ (keyboard players). */
  protected onKey(_key: 'up' | 'down'): void {}
  /** The tab was hidden: drop pending input. */
  protected onHidden(): void {}
  /** Extra UI positions after a resize (w, h in CSS px). */
  protected layoutExtra(_w: number, _h: number): void {}

  // --- life cycle -----------------------------------------------------------------------------

  init(data: D): void {
    this.data_ = data;
    this.phase = 'ready';
    this.session = null;
    this.hiddenPause = document.visibilityState === 'hidden';
    this.skipFrame = false;
    this.exitArm = new TapArm();
    this.nextArm = new TapArm();
    this.nextLit = true;
    this.built = false;
    this.world = [];
    this.ui = [];
    this.bgTiles = [];
    this.resultStars = [];
    const a = this.controller.state.animals.find((v) => v.id === data.horseId);
    this.horse = a && a.species === 'horse' && a.youngMsLeft <= 0 ? a : undefined;
    this.resetGame();
  }

  create(): void {
    // the farm stands still underneath (spec 4.3, 4.7): no update, no render, no input; farm time paused
    this.scene.bringToTop();
    this.session = new JumpSession({
      pauseFarm: (paused) => {
        this.controller.paused = paused;
        if (paused && this.scene.isActive(FARM_SCENE)) this.scene.sleep(FARM_SCENE);
        if (!paused && this.scene.isSleeping(FARM_SCENE)) this.scene.wake(FARM_SCENE);
      },
      setFarmUiHidden,
    }, this.data_);
    this.session.open();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.onShutdown, this);
    try {
      this.build();
    } catch (e) {
      console.error(e); // never leave the farm frozen
      this.close('cancel');
    }
  }

  private build(): void {
    document.addEventListener('visibilitychange', this.onVisibility);
    const horse = this.horse;
    if (!horse) { this.close('cancel'); return; }
    this.season = getSeasonInfo(this.controller.state.timeMs).season;
    this.bgKey = this.backgroundKey(this.season);
    const sky = this.textures.getPixel(0, 0, this.bgKey);
    const soil = this.textures.getPixel(0, BG.h - 1, this.bgKey);
    if (sky) this.cameras.main.setBackgroundColor(sky.color);
    // soil below the 120 px band, for tall (portrait) screens
    this.world.push(this.add.rectangle(-4000, BG.h, 200_000, 4000, soil ? soil.color : 0x8f563b).setOrigin(0, 0));

    const seed = this.data_.seed ?? (Math.random() * 2 ** 32) | 0;
    this.createUi(horse);
    this.buildGame(horse, starsOf(horse), seed);
    this.uiCam = this.cameras.add(0, 0, this.scale.width, this.scale.height, false, 'mini-ui');
    this.cameras.main.ignore(this.ui);
    this.uiCam.ignore(this.world);
    this.built = true;
    this.layout();
    this.scale.on(Phaser.Scale.Events.RESIZE, this.layout, this);

    this.input.on(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
    this.input.on(Phaser.Input.Events.POINTER_MOVE, this.onPointerMove, this);
    this.input.keyboard?.on('keydown-SPACE', this.keyUp, this);
    this.input.keyboard?.on('keydown-UP', this.keyUp, this);
    this.input.keyboard?.on('keydown-DOWN', this.keyDown, this);
    this.draw();
  }

  private createUi(horse: Animal): void {
    this.nameText = this.text(28).setOrigin(0.5, 0).setText(horse.name ?? T.breed[horse.breed ?? 'pony']);
    this.progressText = this.text(24).setOrigin(0, 0);
    this.hintText = this.text(30, COL.yellow).setOrigin(0.5, 0.5).setText(this.startHint());
    this.exitBtn = this.button(T.jump.exit, 140, COL.brownD, this.exitArm, () => this.close('cancel'));
    this.panel = this.add.rectangle(0, 0, 360, 200, COL.sand).setStrokeStyle(4, COL.nightN);
    this.resultText = this.add.text(0, -40, '', {
      fontFamily: FONT, fontStyle: 'bold', fontSize: '32px', color: COL.night,
    }).setOrigin(0.5, 0.5);
    this.resultSub = this.add.text(0, 0, '', {
      fontFamily: FONT, fontStyle: 'bold', fontSize: '22px', color: COL.night,
    }).setOrigin(0.5, 0.5).setVisible(false);
    const parts: GO[] = [this.panel, this.resultText, this.resultSub];
    for (let i = 0; i < STARS; i++) {
      const s = this.add.image(0, 0, 'icon-star-skill-empty').setDisplaySize(STAR_PX, STAR_PX).setVisible(false);
      this.resultStars.push(s);
      parts.push(s);
    }
    this.nextBtn = this.button(T.jump.next, 180, COL.green, this.nextArm, () => this.close('finish'));
    this.nextBtn.setPosition(0, 45);
    parts.push(this.nextBtn);
    this.result = this.add.container(0, 0, parts).setVisible(false).setDepth(10);
    this.ui.push(this.nameText, this.progressText, this.hintText, this.exitBtn, this.result);
  }

  /** Bold outlined UI text (UI camera, CSS px). Add it to this.ui. */
  protected text(size: number, color = COL.white): Phaser.GameObjects.Text {
    return this.add.text(0, 0, '', {
      fontFamily: FONT, fontStyle: 'bold', fontSize: `${size}px`, color, stroke: COL.night, strokeThickness: Math.round(size / 5),
    });
  }

  /**
   * A pill button in UI-camera (CSS) px, ≥ 48 px tall. Taps on it never reach the game. It fires on
   * pointer-up only if the pointer also went down on it (TapArm), so a game tap never triggers it.
   */
  private button(label: string, w: number, fill: number, arm: TapArm, onTap: () => void): Phaser.GameObjects.Container {
    const bg = this.add.rectangle(0, 0, w, BTN_H, fill).setStrokeStyle(4, COL.nightN);
    const t = this.add.text(0, 0, label, {
      fontFamily: FONT, fontStyle: 'bold', fontSize: '26px', color: COL.white, stroke: COL.night, strokeThickness: 4,
    }).setOrigin(0.5, 0.5);
    const c = this.add.container(0, 0, [bg, t]).setSize(w, BTN_H).setDepth(11);
    c.setInteractive({ useHandCursor: true });
    c.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, () => arm.down(this.time.now));
    c.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OUT, () => arm.disarm());
    c.on(Phaser.Input.Events.GAMEOBJECT_POINTER_UP, () => { if (arm.up(this.time.now)) onTap(); });
    return c;
  }

  private layout(): void {
    if (!this.built) return;
    const w = this.scale.width;
    const h = this.scale.height;
    const raw = Math.min(h / BG.h, w / this.viewWidth());
    // whole-pixel zoom when large enough (crisper pixel art), at least 1
    const zoom = raw >= 3 ? Math.floor(raw) : Math.max(1, raw);
    this.zoom = zoom;
    this.cameras.main.setSize(w, h).setZoom(zoom);
    this.uiCam.setSize(w, h);
    // enough background tiles to cover the view (created only here: on open and on resize)
    const need = Math.ceil(w / zoom / BG.w) + 2;
    while (this.bgTiles.length < need) {
      const tile = this.add.image(0, 0, this.bgKey).setOrigin(0, 0).setDepth(0);
      this.bgTiles.push(tile);
      this.world.push(tile);
      this.uiCam.ignore(tile);
    }
    const top = Math.max(12, Math.round(h * 0.03));
    this.nameText.setPosition(w / 2, top);
    this.progressText.setPosition(16, top + 4);
    this.exitBtn.setPosition(w - 16 - 70, top + BTN_H / 2);
    this.hintText.setPosition(w / 2, h / 2 - BG.h * zoom * 0.22); // in the sky, above the horse
    this.result.setPosition(w / 2, h / 2);
    this.layoutExtra(w, h);
    this.draw();
  }

  /** Camera on world x `cx` (vertically on the 120 px band) with the background tiles under it. */
  protected follow(cx: number): void {
    const cam = this.cameras.main;
    const visW = cam.width / cam.zoom;
    cam.centerOn(cx, BG.h / 2);
    const first = Math.floor((cx - visW / 2) / BG.w);
    for (let i = 0; i < this.bgTiles.length; i++) this.bgTiles[i].setPosition((first + i) * BG.w, 0);
  }

  /** Visible world width (px) at the current zoom. */
  protected visibleWidth(): number {
    const cam = this.cameras.main;
    return cam.width / cam.zoom;
  }

  // --- frame loop -----------------------------------------------------------------------------

  update(_time: number, delta: number): void {
    if (this.closing || !this.built || this.hiddenPause) return;
    try {
      this.frame(delta);
    } catch (e) {
      console.error(e); // never leave the farm paused and hidden behind a broken run
      try { this.close('cancel'); } catch { this.session?.shutdown(); }
    }
  }

  private frame(delta: number): void {
    if (this.skipFrame) { this.skipFrame = false; return; }
    if (this.phase === 'done' && !this.nextLit && this.nextArm.enabled(this.time.now)) {
      this.nextLit = true;
      this.nextBtn.setAlpha(1);
    }
    if (this.phase !== 'run') return;
    this.step(Math.min(delta, MAX_FRAME_MS));
    if (this.isFinished()) this.showResult();
    this.draw();
  }

  protected get closing(): boolean {
    return !this.session || this.session.closing;
  }

  /** Input is live (built, not closing, tab visible). */
  protected get accepting(): boolean {
    return this.built && !this.closing && !this.hiddenPause;
  }

  /** 'ready' → 'run' (the start hint becomes the game hint). True if it started now. */
  protected start(): boolean {
    if (this.phase !== 'ready' || !this.accepting) return false;
    this.phase = 'run';
    this.hintText.setText(this.runHint());
    return true;
  }

  private onPointerDown(p: Phaser.Input.Pointer, over: GO[]): void {
    if (over.length > 0 || !this.accepting || this.phase === 'done') return; // a button
    this.onFieldDown(p);
  }

  private onPointerMove(p: Phaser.Input.Pointer): void {
    if (!this.accepting || this.phase !== 'run') return;
    this.onFieldMove(p);
  }

  private keyUp(): void { if (this.accepting && this.phase !== 'done') this.onKey('up'); }
  private keyDown(): void { if (this.accepting && this.phase !== 'done') this.onKey('down'); }

  private showResult(): void {
    this.phase = 'done';
    const card = this.resultCard();
    this.resultText.setText(card.title);
    const hasSub = card.sub !== undefined;
    const hasStars = card.stars !== undefined;
    // compact card for a title only (the competition); taller with the raw result and the stars
    const panelH = 200 + (hasSub ? 40 : 0) + (hasStars ? STAR_PX + 16 : 0);
    this.panel.setSize(360, panelH);
    this.panel.setPosition(0, 0);
    let y = -panelH / 2 + 50;
    this.resultText.setPosition(0, y);
    y += 30;
    if (hasSub) {
      this.resultSub.setText(card.sub as string).setVisible(true).setPosition(0, y + 8);
      y += 40;
    }
    if (hasStars) {
      const n = card.stars as number;
      for (let i = 0; i < STARS; i++) {
        this.resultStars[i].setTexture(i < n ? 'icon-star-skill' : 'icon-star-skill-empty')
          .setDisplaySize(STAR_PX, STAR_PX).setPosition((i - (STARS - 1) / 2) * (STAR_PX + 8), y + STAR_PX / 2 + 4).setVisible(true);
      }
    }
    this.nextBtn.setPosition(0, panelH / 2 - 16 - BTN_H / 2);
    this.result.setVisible(true);
    this.hintText.setVisible(false);
    // the run is over: only „Dalej” leaves now, so the result (and its reward) cannot be thrown away by „Wyjdź”
    this.exitBtn.setVisible(false).disableInteractive();
    this.exitArm.disarm();
    // dimmed and deaf for a moment, so a tap meant for the game cannot dismiss the card unseen
    this.nextArm.lockFor(this.time.now, RESULT_LOCK_MS);
    this.nextLit = false;
    this.nextBtn.setAlpha(0.5);
  }

  /** Result card of a training: points 0..8, the raw result and the horse's stars after these points. */
  protected trainingCard(kind: TrainingKind): ResultCard {
    const { score, max } = this.outcome();
    const points = trainingPoints(score, max);
    const horse = this.horse;
    const stars = horse ? starsOf({ ...horse, skill: (horse.skill ?? 0) + points }) : 0;
    return { title: T.train.points(points, TRAINING.points), sub: T.train.result[kind](score, max), stars };
  }

  private onVisibility = (): void => {
    if (document.visibilityState === 'hidden') {
      this.hiddenPause = true;
      this.onHidden();
    } else if (this.hiddenPause) {
      this.hiddenPause = false;
      this.skipFrame = true; // no catch-up: the first delta after coming back is dropped
    }
  };

  /** Records the outcome and stops the scene; the callback runs from onShutdown (see JumpSession). */
  protected close(how: JumpOutcome): void {
    const r = how === 'finish' ? this.outcome() : { score: 0, max: 0 };
    if (!this.session || !this.session.end(how, r.score, r.max)) return;
    this.scene.stop();
  }

  private onShutdown(): void {
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.scale.off(Phaser.Scale.Events.RESIZE, this.layout, this);
    this.input.off(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
    this.input.off(Phaser.Input.Events.POINTER_MOVE, this.onPointerMove, this);
    this.input.keyboard?.off('keydown-SPACE', this.keyUp, this);
    this.input.keyboard?.off('keydown-UP', this.keyUp, this);
    this.input.keyboard?.off('keydown-DOWN', this.keyDown, this);
    this.built = false;
    // farm back (unpaused, awake, #ui shown), then exactly one callback
    this.session?.shutdown();
  }
}

function setFarmUiHidden(hidden: boolean): void {
  const ui = document.getElementById('ui');
  if (ui) ui.style.visibility = hidden ? 'hidden' : '';
}
