import type Phaser from 'phaser';
import type { Season } from '../core/types';
import { drawSpriteToCanvas } from './pixelmap';
import type { PixelSprite } from './pixelmap';
import { PLACEHOLDERS } from './sprites/placeholders';
import { ROUND1 } from './sprites/round1';
import { ROUND2 } from './sprites/round2';
import { ROUND3 } from './sprites/round3';
import { ROUND4 } from './sprites/round4';
import { BUBBLES, ROUND5, WORKER_FRAMES, WORKER_LOOKS } from './sprites/round5';
import { ROUND6, ROUND6_BASE_KEYS } from './sprites/round6';

const CROPS = ['wheat', 'carrot', 'corn', 'pumpkin', 'potato', 'sunflower', 'strawberry'];
const BREEDS = ['pony', 'arabian', 'friesian', 'haflinger', 'appaloosa'];

/** v1-v2 keys: each has a placeholder (placeholders.ts) and real art from rounds 1-3. */
export const PLACEHOLDER_KEYS: readonly string[] = [
  'tile-grass', 'tile-locked', 'field-dry', 'field-wet',
  ...CROPS.flatMap((c) => [0, 1, 2, 3].map((n) => `crop-${c}-${n}`)),
  'bld-coop', 'bld-barn', 'bld-stable', 'bld-pen', 'bld-mill', 'bld-dairy', 'mill-sails',
  'trough-empty', 'trough-low', 'trough-full',
  'chicken', 'chicken-young', 'cow', 'cow-young', 'sheep', 'sheep-young',
  ...BREEDS.map((b) => `horse-${b}`),
  ...BREEDS.map((b) => `foal-${b}`),
  'tractor', 'harvester', 'tree',
  ...['water', 'sick', 'egg', 'milk', 'heart', 'hungry', 'lock'].map((i) => `icon-${i}`),
  ...['potato', 'sunflower', 'strawberry', 'wool', 'flour', 'cheese'].map((i) => `icon-${i}`),
  // UI icons (DOM overlay)
  ...['coin', 'star', 'sun', 'rain', 'heat', 'snow', 'hand', 'seed', 'sickle', 'shop', 'parcel', 'upgrade', 'orders', 'music-on', 'music-off']
    .map((i) => `icon-${i}`),
];

/**
 * v3a keys (round 4): drawn directly as real art, so they have no placeholder. Gear overlays and
 * the side-view (mini-game) sprites are not map objects and have no seasonal variants.
 */
export const ROUND4_KEYS: readonly string[] = [
  'bld-arena',
  ...['blanket', 'saddle', 'ribbon', 'halter'].flatMap((g) => [`gear-${g}`, `gear-side-${g}`]),
  ...BREEDS.flatMap((b) => ['run0', 'run1', 'run2', 'run3', 'jump'].map((f) => `jump-horse-${b}-${f}`)),
  'fence-rail', 'fence-rail-down', 'fence-oxer', 'fence-oxer-down',
  ...['spring', 'summer', 'autumn', 'winter'].map((s) => `jump-bg-${s}`),
  ...['brush', 'hoof', 'heart-half', 'heart-empty', 'star-skill', 'star-skill-empty', 'rosette-gold', 'rosette-silver',
    'rosette-bronze', 'trophy', 'market', 'gear', 'sad'].map((i) => `icon-${i}`),
];

/**
 * v3b keys (round 5): barracks, workers (look x frame, facing right), need bubbles, job icons and
 * the farmer's field marker. Real art directly, no placeholders; only the barracks has a winter look.
 */
export const ROUND5_KEYS: readonly string[] = [
  'bld-barracks',
  ...WORKER_LOOKS.flatMap((l) => WORKER_FRAMES.map((f) => `worker-${l}-${f}`)),
  ...BUBBLES.map((b) => `bubble-${b}`),
  ...['worker', 'job-animals', 'job-farmer', 'job-miller'].map((i) => `icon-${i}`),
  'mark-farmer',
];

/**
 * v3c keys (round 6): slalom flags, cross-country obstacles and backgrounds, treats game items, training icons and
 * pop-up effects. Real art directly; hill, ditch and logs have `@season` looks (see SIDE_VIEW.cross).
 */
export const ROUND6_KEYS: readonly string[] = ROUND6_BASE_KEYS;

/** Every texture key the game draws (seasonal `@` variants not listed). */
export const TEXTURE_KEYS: readonly string[] = [...PLACEHOLDER_KEYS, ...ROUND4_KEYS, ...ROUND5_KEYS, ...ROUND6_KEYS];

/** All pixel-map art: placeholders, overridden key by key by the real art rounds (registered later). */
export const SPRITES: Record<string, PixelSprite> = {
  ...PLACEHOLDERS,
  ...Object.fromEntries(ROUND1.map((sp) => [sp.key, sp])),
  ...Object.fromEntries(ROUND2.map((sp) => [sp.key, sp])),
  ...Object.fromEntries(ROUND3.map((sp) => [sp.key, sp])),
  ...Object.fromEntries(ROUND4.map((sp) => [sp.key, sp])),
  ...Object.fromEntries(ROUND5.map((sp) => [sp.key, sp])),
  ...Object.fromEntries(ROUND6.map((sp) => [sp.key, sp])),
};

/** Every key that has art: all sprites (incl. seasonal `key@season` variants) plus manifest PNGs. */
const known = new Set<string>(Object.keys(SPRITES));

export function textureFor(base: string, season: Season): string {
  const seasonal = `${base}@${season}`;
  return known.has(seasonal) ? seasonal : base;
}

const MANIFEST_KEY = 'art-manifest';

/**
 * Plan B hook: `public/art/manifest.json` lists keys that have a PNG in `public/art/<key>.png`.
 * Call from `preload()`. Listed PNGs are queued and later win over the pixel-map placeholders.
 * A missing or broken manifest/PNG is ignored silently.
 *
 * A PNG pack must also list the seasonal keys (`tree@winter`, `bld-barn@winter`, ...) for every
 * object it replaces: `textureFor` prefers `key@season` whenever any art for it exists, so a PNG
 * `tree` without a PNG `tree@winter` would show the pixel-map winter tree in winter.
 * See README, "Grafika (plan B)".
 */
export function preloadArt(scene: Phaser.Scene): void {
  scene.load.on('loaderror', () => { /* missing optional art: placeholders are used */ });
  scene.load.on(`filecomplete-json-${MANIFEST_KEY}`, (_key: string, _type: string, data: unknown) => {
    if (!Array.isArray(data)) return;
    for (const key of data) {
      if (typeof key !== 'string' || !/^[\w@-]+$/.test(key)) continue;
      known.add(key);
      scene.load.image(key, `art/${key}.png`);
    }
  });
  scene.load.json(MANIFEST_KEY, 'art/manifest.json');
}

/** Pixel-maps → canvas textures, except keys already loaded from PNG. Call from `create()`. */
export function registerAll(scene: Phaser.Scene): void {
  for (const sp of Object.values(SPRITES)) {
    if (scene.textures.exists(sp.key)) continue;
    const canvas = document.createElement('canvas');
    drawSpriteToCanvas(sp, canvas);
    scene.textures.addCanvas(sp.key, canvas);
  }
}
