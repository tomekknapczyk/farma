/**
 * Jump mini-game „Skoki” (spec 4.3–4.4): a full-screen side view launched over the farm.
 *
 * The farm scene sleeps and `controller.paused` is set while this scene is open, so farm time stands
 * still. Tap anywhere (or Space / ↑) = jump; „Wyjdź” = onCancel (nothing consumed); at the end a result
 * card „Czyste skoki: N/M” with „Dalej” = onFinish(clean) („Wyjdź” is hidden then, so the result is not lost). Physics lives in ./jump/physics (pure).
 *
 * Exit contract (./jump/session): close() only records the outcome and stops the scene; on SHUTDOWN the
 * farm is restored first and then exactly one callback runs (an external stop or an error = onCancel),
 * so a callback may launch the next run at once.
 *
 * Two cameras: the main camera is zoomed onto the 320×120 side-view world, the UI camera draws text
 * and buttons in CSS px (so buttons stay ≥ 48 px). Everything is created in create(); update() only
 * moves existing objects (no per-frame allocation).
 */
import Phaser from 'phaser';
import { SIDE_VIEW, type SideBreed, type SideFrame } from '../art/sideView';
import { starsOf } from '../core/arena';
import { COMPETITION, GEAR_SLOTS } from '../core/config';
import { getSeasonInfo } from '../core/seasons';
import type { Animal } from '../core/types';
import { T } from '../ui/copy';
import type { GameController } from './controller';
import { createRun, idealTakeoffX, JUMP, stepRun, type Run } from './jump/physics';
import { trainingParams } from './train/progress';
import { JumpSession, TapArm, type JumpOutcome } from './jump/session';
import { gearLayers } from './render/animalArt';

export type JumpMode = 'training' | 'competition';

export interface JumpData {
  horseId: string;
  mode: JumpMode;
  onFinish(clean: number): void;
  onCancel(): void;
  /** Fence layout seed (debug / tests); random when omitted. */
  seed?: number;
}

export const JUMP_SCENE = 'jump';
const FARM_SCENE = 'farm';

/** Opens the mini-game over the farm (call from the farm scene or any running scene). */
export function launchJump(from: Phaser.Scene, data: JumpData): void {
  if (from.scene.isActive(JUMP_SCENE)) return;
  from.scene.launch(JUMP_SCENE, data);
}

const BG = SIDE_VIEW.bg;
const HORSE = SIDE_VIEW.horse;
/** The horse container pivots at the body's middle (so a tilt rotates around the barrel). */
const PIVOT_DY = HORSE.h / 2;
/** Horse sits at this fraction of the visible width from the left: fences come from the right. */
const HORSE_SCREEN_X = 0.3;
/** Wanted visible world width (px): fences ~2 s ahead at training speed (iPad 1024×768: zoom 6, portrait 4). */
const VIEW_W = 170;
/** „Dalej” ignores taps this long after the result card appears (a spam-tapping child must see it). */
const RESULT_LOCK_MS = 700;
/** Take-off markers on the ground for horses with at most this many stars. */
const MARKER_MAX_STARS = 1;
/** Marker under the front hooves at the ideal take-off (front hoof centre relative to the horse centre). */
const FRONT_HOOF_DX = Math.round((HORSE.frontHoofX[0] + HORSE.frontHoofX[1]) / 2 - HORSE.w / 2);
const MAX_TILT_DEG = 12;
const MAX_FRAME_MS = 50;
const BTN_H = 56;
const FONT = "ui-rounded, 'SF Pro Rounded', 'Nunito', system-ui, -apple-system, sans-serif";
const COL = { night: '#222034', white: '#ffffff', yellow: '#fbf236', sand: 0xeec39a, brownD: 0x663931, green: 0x6abe30, greenD: 0x37946e, nightN: 0x222034 };

type Phase = 'ready' | 'run' | 'done';

export class JumpScene extends Phaser.Scene {
  private data_!: JumpData;
  private horse: Animal | undefined;
  /** Public for the debug autoplay (window.__farma) only. */
  run: Run | null = null;
  phase: Phase = 'ready';
  private session: JumpSession | null = null;
  private hiddenPause = false;
  private skipFrame = false;
  private pending = false;
  private exitArm = new TapArm();
  private nextArm = new TapArm();
  private nextLit = true;

  private uiCam!: Phaser.Cameras.Scene2D.Camera;
  private world: Phaser.GameObjects.GameObject[] = [];
  private ui: Phaser.GameObjects.GameObject[] = [];
  private bgTiles: Phaser.GameObjects.Image[] = [];
  private bgKey = '';
  private horseBox!: Phaser.GameObjects.Container;
  private horseImg!: Phaser.GameObjects.Image;
  private gearImgs: Phaser.GameObjects.Image[] = [];
  private frameKeys: string[] = [];
  private jumpKey = '';
  private fenceImgs: Phaser.GameObjects.Image[] = [];
  private fenceDownKeys: string[] = [];
  private fenceShownDown: boolean[] = [];
  private shownNext = -1;
  private shownClean = -1;

  private nameText!: Phaser.GameObjects.Text;
  private progressText!: Phaser.GameObjects.Text;
  private hintText!: Phaser.GameObjects.Text;
  private exitBtn!: Phaser.GameObjects.Container;
  private result!: Phaser.GameObjects.Container;
  private nextBtn!: Phaser.GameObjects.Container;
  private resultText!: Phaser.GameObjects.Text;

  constructor(private controller: GameController) {
    super(JUMP_SCENE);
  }

  init(data: JumpData): void {
    this.data_ = data;
    this.phase = 'ready';
    this.run = null;
    this.session = null;
    this.hiddenPause = document.visibilityState === 'hidden';
    this.skipFrame = false;
    this.pending = false;
    this.exitArm = new TapArm();
    this.nextArm = new TapArm();
    this.nextLit = true;
    this.world = [];
    this.ui = [];
    this.bgTiles = [];
    this.gearImgs = [];
    this.fenceImgs = [];
    this.fenceShownDown = [];
    this.shownNext = -1;
    this.shownClean = -1;
    const a = this.controller.state.animals.find((v) => v.id === data.horseId);
    this.horse = a && a.species === 'horse' && a.youngMsLeft <= 0 ? a : undefined;
  }

  create(): void {
    // the farm stands still underneath (spec 4.3): no update, no render, no input; farm time paused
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
    const mode = this.data_.mode;
    const stars = starsOf(horse);
    // training: more fences and a faster run with the stars (v3c spec 4.2); the competition is unchanged
    const tp = trainingParams('jumps', stars);
    const fences = mode === 'competition' ? COMPETITION.fences : tp.count;
    const speed = mode === 'competition' ? JUMP.speed.competition : JUMP.speed.training * tp.speedMul;
    const seed = this.data_.seed ?? (Math.random() * 2 ** 32) | 0;
    this.run = createRun({ fences, speed, stars, seed, oxerChance: JUMP.oxerChance[mode] });

    this.createWorld(horse, this.run);
    this.createUi(horse);
    this.uiCam = this.cameras.add(0, 0, this.scale.width, this.scale.height, false, 'jump-ui');
    this.cameras.main.ignore(this.ui);
    this.uiCam.ignore(this.world);
    this.layout();
    this.scale.on(Phaser.Scale.Events.RESIZE, this.layout, this);

    this.input.on(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
    this.input.keyboard?.on('keydown-SPACE', this.press, this);
    this.input.keyboard?.on('keydown-UP', this.press, this);
    this.drawRun();
  }

  // ---------------------------------------------------------------------------------------------

  private createWorld(horse: Animal, run: Run): void {
    const season = getSeasonInfo(this.controller.state.timeMs).season;
    this.bgKey = BG.key(season);
    const sky = this.textures.getPixel(0, 0, this.bgKey);
    const soil = this.textures.getPixel(0, BG.h - 1, this.bgKey);
    if (sky) this.cameras.main.setBackgroundColor(sky.color);
    // soil below the 120 px band, for tall (portrait) screens
    const fill = this.add.rectangle(-2000, BG.h, run.endX + 6000, 4000, soil ? soil.color : 0x8f563b).setOrigin(0, 0);
    this.world.push(fill);

    // faint take-off marks for beginners (0–1 stars): where the front hooves are at the ideal moment
    if (run.stars <= MARKER_MAX_STARS) {
      run.fences.forEach((_f, i) => {
        const m = this.add.rectangle(Math.round(idealTakeoffX(run, i)) + FRONT_HOOF_DX, BG.groundY + 1, 6, 2, 0xffffff, 0.45)
          .setOrigin(0.5, 0).setDepth(1);
        this.world.push(m);
      });
    }

    run.fences.forEach((f, i) => {
      const img = this.add.image(f.x, BG.groundY, SIDE_VIEW.fence.key(f.kind)).setOrigin(0.5, 1).setDepth(2);
      this.fenceImgs[i] = img;
      this.fenceDownKeys[i] = SIDE_VIEW.fence.key(f.kind, true);
      this.fenceShownDown[i] = false;
      this.world.push(img);
    });

    const breed = (horse.breed ?? 'pony') as SideBreed;
    this.frameKeys = HORSE.runFrames.map((fr: SideFrame) => HORSE.key(breed, fr));
    this.jumpKey = HORSE.key(breed, 'jump');
    this.horseImg = this.add.image(0, PIVOT_DY, this.frameKeys[0]).setOrigin(0.5, 1);
    const layers = gearLayers(horse);
    const children: Phaser.GameObjects.Image[] = [this.horseImg];
    GEAR_SLOTS.forEach((slot, i) => {
      const l = layers[i];
      if (!l) return;
      const g = this.add.image(0, PIVOT_DY, SIDE_VIEW.gear.key(slot)).setOrigin(0.5, 1).setTint(l.tint);
      this.gearImgs.push(g);
      children.push(g);
    });
    this.horseBox = this.add.container(0, 0, children).setDepth(3);
    this.world.push(this.horseBox);
  }

  private createUi(horse: Animal): void {
    const text = (size: number, color = COL.white) => this.add.text(0, 0, '', {
      fontFamily: FONT, fontStyle: 'bold', fontSize: `${size}px`, color, stroke: COL.night, strokeThickness: Math.round(size / 5),
    });
    this.nameText = text(28).setOrigin(0.5, 0).setText(horse.name ?? T.breed[horse.breed ?? 'pony']);
    this.progressText = text(24).setOrigin(0, 0);
    this.hintText = text(30, COL.yellow).setOrigin(0.5, 0.5).setText(T.jump.start);
    this.exitBtn = this.button(T.jump.exit, 140, COL.brownD, this.exitArm, () => this.close('cancel'));
    const panelW = 360;
    const panelH = 200;
    const panel = this.add.rectangle(0, 0, panelW, panelH, COL.sand).setStrokeStyle(4, COL.nightN);
    this.resultText = this.add.text(0, -40, '', {
      fontFamily: FONT, fontStyle: 'bold', fontSize: '32px', color: COL.night,
    }).setOrigin(0.5, 0.5);
    this.nextBtn = this.button(T.jump.next, 180, COL.green, this.nextArm, () => this.close('finish'));
    this.nextBtn.setPosition(0, 45);
    this.result = this.add.container(0, 0, [panel, this.resultText, this.nextBtn]).setVisible(false).setDepth(10);
    this.ui.push(this.nameText, this.progressText, this.hintText, this.exitBtn, this.result);
  }

  /**
   * A pill button in UI-camera (CSS) px, ≥ 48 px tall. Taps on it never count as a jump. It fires on
   * pointer-up only if the pointer also went down on it (TapArm), so a jump tap never triggers it.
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
    const w = this.scale.width;
    const h = this.scale.height;
    const raw = Math.min(h / BG.h, w / VIEW_W);
    // whole-pixel zoom when large enough (crisper pixel art), at least 1
    const zoom = raw >= 3 ? Math.floor(raw) : Math.max(1, raw);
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
    this.drawRun();
  }

  // ---------------------------------------------------------------------------------------------

  update(_time: number, delta: number): void {
    if (this.closing || !this.run || this.hiddenPause) return;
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
    const run = this.run;
    if (this.phase !== 'run' || !run) return;
    stepRun(run, Math.min(delta, MAX_FRAME_MS), this.pending);
    this.pending = false;
    if (run.finished) this.showResult(run);
    this.drawRun();
  }

  private get closing(): boolean {
    return !this.session || this.session.closing;
  }

  /** A tap or key: start the run, or jump (applied on the next update). */
  press(): void {
    if (this.closing || this.hiddenPause || !this.run) return;
    if (this.phase === 'ready') {
      this.phase = 'run';
      this.hintText.setText(T.jump.hint);
      return;
    }
    if (this.phase === 'run') this.pending = true;
  }

  private onPointerDown(_p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]): void {
    if (over.length > 0) return; // a button
    this.press();
  }

  private drawRun(): void {
    const run = this.run;
    if (!run || !this.horseBox) return;
    const cam = this.cameras.main;
    const visW = cam.width / cam.zoom;
    const cx = run.x + visW * (0.5 - HORSE_SCREEN_X);
    cam.centerOn(cx, BG.h / 2);
    const left = cx - visW / 2;
    const first = Math.floor(left / BG.w);
    for (let i = 0; i < this.bgTiles.length; i++) this.bgTiles[i].setPosition((first + i) * BG.w, 0);

    const x = Math.round(run.x);
    let key: string;
    let bob = 0;
    let angle = 0;
    if (run.onGround) {
      const f = this.phase === 'run' ? Math.floor(run.x / (run.speed * HORSE.runFrameMs / 1000)) % 4 : 0;
      key = this.frameKeys[f];
      bob = HORSE.runBob[f];
    } else {
      key = this.jumpKey;
      // nose up while rising, down while falling (overlays are children: they tilt identically)
      angle = -Math.max(-MAX_TILT_DEG, Math.min(MAX_TILT_DEG, (run.vy / run.v0) * MAX_TILT_DEG));
    }
    if (this.horseImg.texture.key !== key) this.horseImg.setTexture(key);
    this.horseBox.setPosition(x, BG.groundY - PIVOT_DY - Math.round(run.horseY) + bob).setAngle(angle);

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

  private showResult(run: Run): void {
    this.phase = 'done';
    this.resultText.setText(T.jump.result(run.clean, run.fences.length));
    this.result.setVisible(true);
    this.hintText.setVisible(false);
    // the run is over: only „Dalej” leaves now, so the result (and its reward) cannot be thrown away by „Wyjdź”
    this.exitBtn.setVisible(false).disableInteractive();
    this.exitArm.disarm();
    // dimmed and deaf for a moment, so a tap meant as a jump cannot dismiss the card unseen
    this.nextArm.lockFor(this.time.now, RESULT_LOCK_MS);
    this.nextLit = false;
    this.nextBtn.setAlpha(0.5);
  }

  // ---------------------------------------------------------------------------------------------

  private onVisibility = (): void => {
    if (document.visibilityState === 'hidden') {
      this.hiddenPause = true;
      this.pending = false;
    } else if (this.hiddenPause) {
      this.hiddenPause = false;
      this.skipFrame = true; // no catch-up: the first delta after coming back is dropped
    }
  };

  /** Records the outcome and stops the scene; the callback runs from onShutdown (see JumpSession). */
  private close(how: JumpOutcome): void {
    if (!this.session || !this.session.end(how, this.run?.clean ?? 0)) return;
    this.scene.stop();
  }

  private onShutdown(): void {
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.scale.off(Phaser.Scale.Events.RESIZE, this.layout, this);
    this.input.off(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
    this.input.keyboard?.off('keydown-SPACE', this.press, this);
    this.input.keyboard?.off('keydown-UP', this.press, this);
    // farm back (unpaused, awake, #ui shown), then exactly one callback
    this.session?.shutdown();
  }
}

function setFarmUiHidden(hidden: boolean): void {
  const ui = document.getElementById('ui');
  if (ui) ui.style.visibility = hidden ? 'hidden' : '';
}
