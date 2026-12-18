import Phaser from 'phaser';
import { createMusic, loadMusicPref } from './audio/music';
import { getSeasonInfo } from './core/seasons';
import type { GameEvent } from './core/types';
import { GameController } from './game/controller';
import { EV_GAME_EVENT, FarmScene } from './game/FarmScene';
import { CrossScene } from './game/CrossScene';
import { idealTakeoffX } from './game/jump/physics';
import { JumpScene } from './game/JumpScene';
import { CROSS_SCENE, JUMP_SCENE, launchJump, launchTraining, MINI_SCENES, SLALOM_SCENE, TREATS_SCENE, type JumpMode } from './game/launch';
import { SlalomScene } from './game/SlalomScene';
import { idealCrossTakeoffX } from './game/train/cross';
import type { TrainingKind } from './game/train/progress';
import { TreatsScene } from './game/TreatsScene';
import { openStore } from './game/storage';
import { T } from './ui/copy';
import { setUiRoot } from './ui/dom';
import { mountHud } from './ui/hud';
import { mountLevelUp } from './ui/levelup';
import { onBornEvent } from './ui/namePrompt';
import { mountParentMenu } from './ui/parentMenu';
import { openShop } from './ui/shop';
import { mountNotifications, showToast } from './ui/toast';
import { mountToolbar } from './ui/toolbar';
import './ui/ui.css';

function parseParams(search: string): { speed: number; seed: number; debug: boolean } {
  const q = new URLSearchParams(search);
  const rawSpeed = Number(q.get('speed'));
  const speed = Number.isFinite(rawSpeed) && q.has('speed') ? Math.min(100, Math.max(1, rawSpeed)) : 1;
  const rawSeed = Number(q.get('seed'));
  // the controller rng is deterministic per seed, so pick a random one unless given
  const seed = q.has('seed') && Number.isInteger(rawSeed) ? rawSeed | 0 : (Math.random() * 2 ** 32) | 0;
  return { speed, seed, debug: q.get('debug') === '1' };
}

const params = parseParams(window.location.search);
const { store, persistent } = openStore(() => window.localStorage);
const controller = new GameController(store, params);

// background music: its own preference key, never part of the save
const music = createMusic();
music.setEnabled(loadMusicPref(store));
const syncSeason = () => music.setSeason(getSeasonInfo(controller.state.timeMs).season);
syncSeason();
controller.subscribe(syncSeason);
// Safari only starts audio inside a gesture; unlock() is idempotent and also revives an interrupted context
for (const ev of ['pointerdown', 'touchend', 'keydown'] as const) window.addEventListener(ev, () => music.unlock(), true);
document.addEventListener('visibilitychange', () => (document.hidden ? music.pause() : music.resume()));

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  pixelArt: true,
  backgroundColor: '#cbdbfc',
  scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
  input: { mouse: { preventDefaultWheel: true } },
  audio: { noAudio: true }, // music has its own AudioContext (src/audio/music.ts); Phaser's would sit unused
});
function mountUi(scene: FarmScene): void {
  const ui = document.getElementById('ui') as HTMLElement;
  setUiRoot(ui);
  const coinPill = mountHud(ui, controller, () => openShop(controller, scene, 'sell'), { music, store });
  mountParentMenu(controller, coinPill, params.debug);
  mountToolbar(ui, controller, scene);
  mountNotifications(scene, controller);
  mountLevelUp(scene);
  scene.events.on(EV_GAME_EVENT, (e: GameEvent) => onBornEvent(controller, e)); // foals get a name prompt
  if (!persistent) showToast(T.noSave, 'error'); // progress lives only until the page closes
  if (controller.readOnly) showToast(T.updateGame, 'error'); // save is from a newer version: nothing is written
  controller.onReadOnly = () => showToast(T.updateGame, 'error'); // a newer version saved meanwhile (another tab)
  if (params.debug) {
    // debug only: open the jump mini-game for a horse (first adult horse by default); results land in lastJump
    const dbg: Record<string, unknown> = { controller, scene, game, music, idealTakeoffX, idealCrossTakeoffX };
    // `retries` > 0 relaunches straight from onFinish (checks the exit contract: farm restored first)
    dbg.jumpLaunches = 0;
    const jump = (horseId?: string, mode: JumpMode = 'training', seed?: number, retries = 0): void => {
      const id = horseId ?? controller.state.animals.find((a) => a.species === 'horse' && a.youngMsLeft <= 0)?.id ?? '';
      dbg.lastJump = null;
      dbg.jumpLaunches = (dbg.jumpLaunches as number) + 1;
      launchJump(scene, {
        horseId: id, mode, seed,
        onFinish: (clean, max) => {
          dbg.lastJump = { finished: true, clean, max, paused: controller.paused, ui: document.getElementById('ui')?.style.visibility };
          dbg.jumpLog = [...((dbg.jumpLog as unknown[]) ?? []), dbg.lastJump];
          if (retries > 0) jump(id, mode, seed, retries - 1);
        },
        onCancel: () => { dbg.lastJump = { finished: false, paused: controller.paused }; },
      });
    };
    dbg.jump = jump;
    dbg.jumpScene = () => game.scene.getScene(JUMP_SCENE);
    // v3c trainings: train('slalom' | 'cross' | 'treats' | 'jumps', horseId?, seed?); the result lands in lastTrain.
    // miniScene() = the running mini-game (its run / round, press() / steer(lane) / aim(x)) for a bot.
    const train = (kind: TrainingKind, horseId?: string, seed?: number): void => {
      const id = horseId ?? controller.state.animals.find((a) => a.species === 'horse' && a.youngMsLeft <= 0)?.id ?? '';
      dbg.lastTrain = null;
      launchTraining(scene, {
        horseId: id, kind, seed,
        onFinish: (score, max) => {
          dbg.lastTrain = { kind, finished: true, score, max, paused: controller.paused, ui: document.getElementById('ui')?.style.visibility };
        },
        onCancel: () => { dbg.lastTrain = { kind, finished: false, paused: controller.paused, ui: document.getElementById('ui')?.style.visibility }; },
      });
    };
    dbg.train = train;
    dbg.miniScene = () => MINI_SCENES.map((k) => game.scene.getScene(k)).find((sc) => sc.scene.isActive()) ?? null;
    (window as unknown as { __farma: unknown }).__farma = dbg;
  }
}
game.scene.add('farm', FarmScene, true, { controller, onReady: mountUi });
game.scene.add(JUMP_SCENE, new JumpScene(controller), false);
game.scene.add(SLALOM_SCENE, new SlalomScene(controller), false);
game.scene.add(CROSS_SCENE, new CrossScene(controller), false);
game.scene.add(TREATS_SCENE, new TreatsScene(controller), false);
