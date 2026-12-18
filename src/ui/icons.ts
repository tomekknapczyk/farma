/** Pixel sprites as DOM images (scaled with nearest-neighbour, cached per key+scale). */
import { drawSpriteToCanvas } from '../art/pixelmap';
import { SPRITES } from '../art/registry';
import { BUILDINGS, CROPS, PROCESSORS, PRODUCTS, SPECIES } from '../core/config';
import { animalTexture, gearLayers } from '../game/render/animalArt';
import type { Animal, CropId, ItemId, ProcessorKind, ProductId, SpeciesId } from '../core/types';

const cache = new Map<string, string>();

export function iconUrl(key: string, scale = 3): string {
  const id = `${key}@${scale}`;
  const hit = cache.get(id);
  if (hit !== undefined) return hit;
  const sp = SPRITES[key] ?? SPRITES['icon-lock'];
  const src = document.createElement('canvas');
  drawSpriteToCanvas(sp, src);
  const out = document.createElement('canvas');
  out.width = src.width * scale;
  out.height = src.height * scale;
  const g = out.getContext('2d');
  let url = '';
  if (g) {
    g.imageSmoothingEnabled = false;
    g.drawImage(src, 0, 0, out.width, out.height);
    url = out.toDataURL();
  }
  cache.set(id, url);
  return url;
}

/** <img> of a sprite; `cls` adds CSS classes (size is set by CSS, pixelated). */
export function icon(key: string, cls = '', scale = 3): HTMLImageElement {
  const img = document.createElement('img');
  img.src = iconUrl(key, scale);
  img.alt = '';
  img.draggable = false;
  img.className = `px ${cls}`.trim();
  return img;
}

/** Products and the v2 crops have their own icon; the v1 crops show their ripe plant. */
export function itemIcon(item: ItemId): string {
  return SPRITES[`icon-${item}`] ? `icon-${item}` : `crop-${item}-3`;
}

/** v1 always showed its 6 goods from level 1 on; v2 goods join the bar when they unlock (levels 11-15). */
const ALWAYS_SHOWN_TO = 10;

/**
 * Storage goods shown at `level` (HUD bar, sell list): crops by their level, then products by the level of
 * what makes them (the animal species or the processor), both in config order. Levels 1-10: the 6 v1 items.
 */
export function visibleItems(level: number): ItemId[] {
  const upTo = Math.max(level, ALWAYS_SHOWN_TO);
  const crops = (Object.keys(CROPS) as CropId[]).filter((c) => CROPS[c].level <= upTo);
  const products = (Object.keys(PRODUCTS) as ProductId[]).filter((p) => productLevel(p) <= upTo);
  return [...crops, ...products];
}

function productLevel(p: ProductId): number {
  const sp = (Object.keys(SPECIES) as SpeciesId[]).find((k) => SPECIES[k].product === p);
  if (sp) return SPECIES[sp].level;
  const proc = (Object.keys(PROCESSORS) as ProcessorKind[]).find((k) => PROCESSORS[k].output === p);
  return proc ? BUILDINGS[proc].level : Infinity;
}

export { animalTexture as animalIcon };

/** Icon for an unlocksAt() key such as 'crop:carrot', 'building:coop', 'parcels'. */
export function unlockIcon(key: string): string {
  const [kind, id] = key.split(':');
  switch (kind) {
    case 'crop': return `crop-${id}-3`;
    case 'building': return id === 'barracks' ? 'bld-arena' : `bld-${id}`; // v3b: Task 4/5/6 (own barracks sprite)
    case 'species': return id;
    case 'breed': return `horse-${id}`;
    case 'parcels': return 'icon-parcel';
    case 'tractor': return 'tractor';
    case 'upgrade': return 'icon-upgrade';
    case 'harvester': return 'harvester';
    case 'orders': return 'icon-orders';
    default: return 'icon-star';
  }
}

/**
 * A horse with its worn gear (the map overlays, tinted like Phaser's multiply tint, bottom-centre aligned),
 * as a data URL scaled by `scale`; cached per look. Foals and untinted horses are just their sprite.
 */
export function horsePortraitUrl(a: Animal, scale = 6): string {
  const base = animalTexture(a);
  const layers = gearLayers(a).filter((l) => l !== null);
  if (layers.length === 0) return iconUrl(base, scale);
  const id = `portrait:${base}:${layers.map((l) => `${l.key}#${l.tint}`).join(',')}@${scale}`;
  const hit = cache.get(id);
  if (hit !== undefined) return hit;
  const sprites = [{ sp: SPRITES[base], tint: 0xffffff }, ...layers.map((l) => ({ sp: SPRITES[l.key], tint: l.tint }))]
    .filter((x) => x.sp);
  const w = Math.max(...sprites.map((x) => x.sp.rows[0]?.length ?? 0));
  const h = Math.max(...sprites.map((x) => x.sp.rows.length));
  const out = document.createElement('canvas');
  out.width = w * scale;
  out.height = h * scale;
  const g = out.getContext('2d');
  let url = '';
  if (g) {
    for (const { sp, tint } of sprites) {
      const ox = Math.floor((w - (sp.rows[0]?.length ?? 0)) / 2);
      const oy = h - sp.rows.length;
      sp.rows.forEach((row, y) => {
        for (let x = 0; x < row.length; x++) {
          const ch = row[x];
          if (ch === '.') continue;
          g.fillStyle = multiply(sp.palette[ch], tint);
          g.fillRect((ox + x) * scale, (oy + y) * scale, scale, scale);
        }
      });
    }
    url = out.toDataURL();
  }
  cache.set(id, url);
  return url;
}

function multiply(hex: string, tint: number): string {
  if (tint === 0xffffff || !/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const c = parseInt(hex.slice(1), 16);
  const ch = (shift: number) => Math.round((((c >> shift) & 255) * ((tint >> shift) & 255)) / 255);
  return `rgb(${ch(16)}, ${ch(8)}, ${ch(0)})`;
}
