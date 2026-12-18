import Phaser from 'phaser';
import { textureFor } from '../../art/registry';
import { troughCap } from '../../core/animals';
import { MILL_HUB } from '../../art/sprites/round3';
import { BUILDINGS, MAP_SIZE, PARCEL_LEVEL, PARCEL_SIZE, PROCESSORS } from '../../core/config';
import { cropStage, isReady } from '../../core/crops';
import { isTileUnlocked, nextParcelCost, parcelAdjacent, parcelOf } from '../../core/map';
import { processorStatus } from '../../core/processors';
import { getSeasonInfo } from '../../core/seasons';
import type { Building, GameState, ProcessorKind, Season } from '../../core/types';
import { isoToScreen } from '../iso';
import { blendTint, currentTint, mulTint, snowAmount } from '../seasonFx';
import { animalAnchors, type Anchor } from './animalAnchors';
import { animalBodyTexture, gearLayers, statusIcon } from './animalArt';
import { ViewCache } from './viewCache';
import { BUBBLE_DY, bubbleKey, workerFlip, workerFrame, workerScreenX, workerScreenY, workerTexture } from './workerView';

/** Ground is flat (depth 0); objects sort by (x + y); highlight and icons float above. */
export const DEPTH = { ground: 0, object: 10, highlight: 800, icon: 1000 };
export const objectDepth = (x: number, y: number): number => DEPTH.object + (x + y) * 4;

/** A tap on a building (sprite incl. roof, or footprint), directly on an animal or worker sprite, or on a parcel lock. */
export type ObjectTap =
  | { kind: 'building'; id: string } | { kind: 'animal'; id: string } | { kind: 'worker'; id: string }
  | { kind: 'lock'; parcel: number };

const PARCELS = MAP_SIZE / PARCEL_SIZE;
const ANIMAL_PICK_SLOP = 3; // world px around an animal sprite that still counts as a hit
const ANIMAL_SPEED = 10; // world px per second
const WANDER_X = 3; // world px an animal strays from its anchor (each side)
const WANDER_Y = 1.5;
const TROUGH_FOOT_DY = 23; // trough bottom below the building's top corner
/** Lock hit box around the lock centre (world px): 28x34 = 56x68 screen px at zoom 2, incl. the price. */
const LOCK_HIT = { halfW: 14, top: 12, bottom: 22 };
/** Worker hit box around the feet (world px): 26x27 = 52x54 screen px at zoom 2 (touch targets >= 48 px), over the 12x20 body. */
const WORKER_HIT = { halfW: 13, top: 24, bottom: 3 };
/** World px around the worker sprite that still count where the tap also hits a building pixel. */
const WORKER_SPRITE_SLOP = 2;
const LOCK_PRICE_DY = 13; // price line below the lock centre
/**
 * Trees stand only on locked land and are dimmed a little so the owned land stays the focus.
 * The dimming fades out with the snow, so winter trees read as snowy white, not grey; locked
 * land itself stays distinct through its own darker tile (`tile-locked`, `@winter`).
 */
const TREE_TINT = 0xb0b0b0;
const SNOW_TILE = 'tile-grass@winter'; // white diamond reused as the snow/frost overlay
const SNOW_ON_GROUND = 0.8;
const SNOW_ON_LOCKED = 0.45; // lighter, so locked land stays darker than owned land in winter
const FROST_ON_FIELD = 0.4;
const DEPTH_SNOW = 1;
const BUILDING_ICON_DY = 14; // processor product icon: bottom this far above the footprint's top corner
const SAILS_TURN_MS = 2500; // one quarter turn of the mill sails (4-fold symmetric, so it loops seamlessly)
const GEAR_DEPTH = 0.0001; // gear overlays sort just above their horse, in slot order
const WORKER_DEPTH_UP = 2; // a worker sorts above the crop / tree of the tile it stands on (next tile: +4)
/** Farmer field mark (12x12 stake with a pennant): the stake foot (3.5, 10.5) stands on the tile's right half. */
const MARK_ORIGIN = { x: 3.5 / 12, y: 11 / 12 };
const MARK_DX = 5; // stake foot from the tile's top corner (world px)
const MARK_DY = 9;

interface BuildingView {
  bld: Phaser.GameObjects.Image;
  roof: Phaser.GameObjects.Image; // winter overlay (fades with the snow)
  trough: Phaser.GameObjects.Image | null; // buildings with animals only
  icon: Phaser.GameObjects.Image | null; // processors: product ready to collect
  sails: Phaser.GameObjects.Image | null; // mill only; turns while the mill works
  spin: Phaser.Tweens.Tween | null;
}
interface LockView { img: Phaser.GameObjects.Image; price: Phaser.GameObjects.Text; coin: Phaser.GameObjects.Image; shown: number }

interface WorkerView {
  sprite: Phaser.GameObjects.Image;
  bubble: Phaser.GameObjects.Image;
}

interface AnimalView {
  sprite: Phaser.GameObjects.Image;
  icon: Phaser.GameObjects.Image;
  /** Gear overlays (adult horses), one per GEAR_SLOTS slot, created on first use; follow the sprite. */
  gear: Phaser.GameObjects.Image[];
  gearTint: number[]; // GEAR colour per slot (multiplied with the season tint)
  buildingId: string;
  ax: number; ay: number; // own spot in front of the building (world px), see animalAnchors
  tx: number; ty: number; // wander target (world px)
  wait: number; // ms left standing still
}

function tileHash(x: number, y: number): number {
  return ((x * 73856093) ^ (y * 19349663)) >>> 0;
}

export class FarmView {
  private tiles: Phaser.GameObjects.Image[] = [];
  private snowTiles: Phaser.GameObjects.Image[] = [];
  private tint = 0xffffff;
  private snow = 0;
  private locks: LockView[] = [];
  private trees: { img: Phaser.GameObjects.Image; x: number; y: number }[] = [];
  // views keyed by state ids; rebuilt from scratch when the controller swaps the state (see ViewCache)
  private crops = new ViewCache<Phaser.GameObjects.Image>((img) => img.destroy());
  private waterIcons = new ViewCache<Phaser.GameObjects.Image>((img) => img.destroy());
  private buildings = new ViewCache<BuildingView>((v) => {
    v.spin?.remove();
    for (const img of [v.bld, v.roof, v.trough, v.icon, v.sails]) img?.destroy();
  });
  private animals = new ViewCache<AnimalView>((v) => {
    v.sprite.destroy();
    v.icon.destroy();
    for (const img of v.gear) img.destroy();
  });
  private workers = new ViewCache<WorkerView>((v) => { v.sprite.destroy(); v.bubble.destroy(); });
  private marks = new ViewCache<Phaser.GameObjects.Image>((img) => img.destroy()); // keyed by field id
  /** Field-pick mode: these fields carry the mark (instead of the farmers' fields); null = normal mode. */
  private picked: ReadonlySet<string> | null = null;
  /** The state of the last refresh: the controller mutates it in place, so update() reads worker positions from it. */
  private state: GameState | null = null;
  private clock = 0; // ms, drives the walk frames
  private buildingById = new Map<string, Building>();
  /** Head positions of animals removed in the last refresh (a sold horse's gain float starts there). */
  private goneAnimals = new Map<string, { x: number; y: number }>();

  constructor(private scene: Phaser.Scene) {
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const { sx, sy } = isoToScreen(x, y);
        this.tiles.push(scene.add.image(sx, sy, 'tile-grass').setOrigin(0.5, 0).setDepth(DEPTH.ground));
        this.snowTiles.push(scene.add.image(sx, sy, SNOW_TILE).setOrigin(0.5, 0).setDepth(DEPTH_SNOW).setAlpha(0).setVisible(false));
        // scenery: a few trees on tiles that start locked, away from the parcel centre lock icon
        const lx = x % PARCEL_SIZE;
        const ly = y % PARCEL_SIZE;
        const nearCentre = (lx === 1 || lx === 2) && (ly === 1 || ly === 2);
        if (!nearCentre && tileHash(x, y) % 7 === 0) {
          const img = scene.add.image(sx, sy + 12, 'tree').setOrigin(0.5, 1).setDepth(objectDepth(x, y));
          this.trees.push({ img, x, y });
        }
      }
    }
    for (let p = 0; p < PARCELS * PARCELS; p++) {
      const cx = (p % PARCELS) * PARCEL_SIZE + PARCEL_SIZE / 2;
      const cy = Math.floor(p / PARCELS) * PARCEL_SIZE + PARCEL_SIZE / 2;
      const { sx, sy } = isoToScreen(cx, cy);
      this.locks.push({
        img: scene.add.image(sx, sy, 'icon-lock').setDepth(DEPTH.icon),
        price: scene.add.text(sx, sy + LOCK_PRICE_DY, '', {
          fontFamily: 'system-ui, sans-serif', fontStyle: 'bold', fontSize: '9px', color: '#fbf236',
          stroke: '#222034', strokeThickness: 2,
        }).setOrigin(0, 0.5).setResolution(4).setDepth(DEPTH.icon).setVisible(false),
        coin: scene.add.image(sx, sy + LOCK_PRICE_DY, 'icon-coin').setOrigin(0, 0.5).setDepth(DEPTH.icon).setVisible(false),
        shown: -1,
      });
    }
  }

  /**
   * `generation` = the controller's state generation: when it changes (backup import, new game) all
   * object views are destroyed and rebuilt, because object ids are reused across states.
   */
  refresh(s: GameState, generation = 0): void {
    for (const c of [this.crops, this.waterIcons, this.buildings, this.animals, this.workers, this.marks]) c.sync(generation);
    this.state = s;
    const season = getSeasonInfo(s.timeMs).season;
    const tint = currentTint(s.timeMs);
    const snow = snowAmount(s.timeMs);
    const tintChanged = tint !== this.tint;
    const snowChanged = Math.abs(snow - this.snow) > 0.002;
    this.tint = tint;
    this.snow = snow;
    this.refreshGround(s, season);
    this.refreshFields(s, season);
    this.refreshBuildings(s, season);
    this.refreshAnimals(s, season);
    this.refreshWorkers(s);
    this.refreshMarks(s);
    if (tintChanged) this.applyTintToAll();
    if (snowChanged || this.snow > 0) this.applySnow(s);
  }

  /** Season tint on world objects (tiles, trees, crops, buildings, animals); not on UI icons or overlays. */
  private applyTintToAll(): void {
    for (const img of this.tiles) img.setTint(this.tint);
    for (const t of this.trees) t.img.setTint(this.treeTint());
    for (const img of this.crops.values()) img.setTint(this.tint);
    for (const v of this.buildings.values()) for (const img of [v.bld, v.trough, v.roof, v.sails]) img?.setTint(this.tint);
    for (const v of this.animals.values()) {
      v.sprite.setTint(this.tint);
      v.gear.forEach((img, i) => img.setTint(mulTint(v.gearTint[i], this.tint)));
    }
    for (const v of this.workers.values()) v.sprite.setTint(this.tint);
    for (const img of this.marks.values()) img.setTint(this.tint);
  }

  /** Snow on the ground (frost on fields) and snow caps on roofs, alpha = current snow amount. */
  private applySnow(s: GameState): void {
    const fieldAt = new Set(s.fields.map((f) => f.y * MAP_SIZE + f.x));
    this.snowTiles.forEach((img, i) => {
      const unlocked = isTileUnlocked(s, i % MAP_SIZE, Math.floor(i / MAP_SIZE));
      const a = this.snow * (fieldAt.has(i) ? FROST_ON_FIELD : unlocked ? SNOW_ON_GROUND : SNOW_ON_LOCKED);
      img.setAlpha(a).setVisible(a > 0);
    });
    for (const v of this.buildings.values()) v.roof.setAlpha(this.snow).setVisible(this.snow > 0);
    for (const t of this.trees) t.img.setTint(this.treeTint());
  }

  private treeTint(): number {
    return mulTint(blendTint(TREE_TINT, 0xffffff, this.snow), this.tint);
  }

  /** Field-pick mode (FarmScene.setFieldPick): marks go on `ids` instead of the farmers' fields; null ends it. Applied on the next refresh. */
  setPickedFields(ids: readonly string[] | null): void {
    this.picked = ids ? new Set(ids) : null;
  }

  /** Per-frame animation (animal wandering, workers following their state position). */
  update(deltaMs: number): void {
    this.clock = (this.clock + deltaMs) % 3_600_000;
    if (this.state) this.placeWorkers(this.state);
    const dt = Math.min(deltaMs, 100) / 1000;
    for (const v of this.animals.values()) {
      const b = this.buildingById.get(v.buildingId);
      if (!b) continue;
      if (v.wait > 0) {
        v.wait -= deltaMs;
      } else {
        const dx = v.tx - v.sprite.x;
        const dy = v.ty - v.sprite.y;
        const dist = Math.hypot(dx, dy);
        const stepLen = ANIMAL_SPEED * dt;
        if (dist <= stepLen) {
          v.sprite.setPosition(v.tx, v.ty);
          v.wait = 1000 + Math.random() * 3000;
          v.tx = v.ax + (Math.random() * 2 - 1) * WANDER_X;
          v.ty = v.ay + (Math.random() * 2 - 1) * WANDER_Y;
        } else {
          v.sprite.x += (dx / dist) * stepLen;
          v.sprite.y += (dy / dist) * stepLen;
          v.sprite.setFlipX(dx > 0); // sprites face left
        }
      }
      const depth = animalDepth(b, v.sprite.y);
      v.sprite.setDepth(depth);
      v.icon.setPosition(v.sprite.x, v.sprite.y - v.sprite.height); // above the head (horses are taller)
      for (let i = 0; i < v.gear.length; i++) {
        v.gear[i].setPosition(v.sprite.x, v.sprite.y).setFlipX(v.sprite.flipX).setDepth(depth + GEAR_DEPTH * (i + 1));
      }
    }
  }

  /** World point just above an animal's head (also for one removed in the last refresh), or null. */
  animalHead(id: string): { x: number; y: number } | null {
    const v = this.animals.get(id);
    if (v) return { x: v.sprite.x, y: v.sprite.y - v.sprite.height };
    return this.goneAnimals.get(id) ?? null;
  }

  /**
   * Topmost animal (bounds + slop), worker or building (opaque sprite pixel) at a world point. A worker's full
   * >= 48 px box applies over open ground; where a building pixel is hit too, the worker wins only when it is
   * drawn in front of that building and the tap is on its own sprite (+ slop), so it never steals building taps.
   */
  pick(wx: number, wy: number): ObjectTap | null {
    for (let p = this.locks.length - 1; p >= 0; p--) { // locks float above everything
      const { img } = this.locks[p];
      if (!img.visible) continue;
      if (Math.abs(wx - img.x) <= LOCK_HIT.halfW && wy >= img.y - LOCK_HIT.top && wy <= img.y + LOCK_HIT.bottom) {
        return { kind: 'lock', parcel: p };
      }
    }
    let building: { id: string; depth: number } | null = null;
    for (const [id, v] of this.buildings) {
      const img = v.bld;
      const px = Math.floor(wx - (img.x - img.width / 2));
      const py = Math.floor(wy - (img.y - img.height));
      if (px < 0 || py < 0 || px >= img.width || py >= img.height) continue;
      if (this.scene.textures.getPixelAlpha(px, py, img.texture.key) === 0) continue;
      if (!building || img.depth > building.depth) building = { id, depth: img.depth };
    }
    let best: { tap: ObjectTap; depth: number } | null = null;
    for (const [id, v] of this.workers) {
      const img = v.sprite;
      if (!img.visible) continue;
      let inside = Math.abs(wx - img.x) <= WORKER_HIT.halfW && wy >= img.y - WORKER_HIT.top && wy <= img.y + WORKER_HIT.bottom;
      if (inside && building) {
        inside = img.depth > building.depth && Math.abs(wx - img.x) <= img.width / 2 + WORKER_SPRITE_SLOP
          && wy >= img.y - img.height - WORKER_SPRITE_SLOP && wy <= img.y + WORKER_SPRITE_SLOP;
      }
      if (inside && (!best || img.depth > best.depth)) best = { tap: { kind: 'worker', id }, depth: img.depth };
    }
    for (const [id, v] of this.animals) {
      const img = v.sprite;
      const left = img.x - img.width / 2 - ANIMAL_PICK_SLOP;
      const top = img.y - img.height - ANIMAL_PICK_SLOP;
      const inside = wx >= left && wx < img.x + img.width / 2 + ANIMAL_PICK_SLOP && wy >= top && wy < img.y + ANIMAL_PICK_SLOP;
      if (inside && (!best || img.depth > best.depth)) best = { tap: { kind: 'animal', id }, depth: img.depth };
    }
    if (best) return best.tap;
    return building ? { kind: 'building', id: building.id } : null;
  }

  private refreshGround(s: GameState, season: Season): void {
    const fieldAt = new Map(s.fields.map((f) => [f.y * MAP_SIZE + f.x, f]));
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const i = y * MAP_SIZE + x;
        const f = fieldAt.get(i);
        let key: string;
        if (f) key = textureFor(f.watered ? 'field-wet' : 'field-dry', season);
        else if (isTileUnlocked(s, x, y)) key = textureFor('tile-grass', season);
        else key = textureFor('tile-locked', season);
        if (this.tiles[i].texture.key !== key) this.tiles[i].setTexture(key);
      }
    }
    const cost = nextParcelCost(s);
    const canBuyParcels = s.level >= PARCEL_LEVEL;
    this.locks.forEach((l, p) => {
      l.img.setVisible(!s.parcels[p]);
      // the price only on parcels that can be bought now (level reached, adjacent to owned land)
      const show = canBuyParcels && parcelAdjacent(s, p);
      l.price.setVisible(show);
      l.coin.setVisible(show);
      if (show && l.shown !== cost) {
        l.shown = cost;
        l.price.setText(String(cost));
        l.coin.setScale(Math.min(1, 9 / Math.max(1, l.coin.height)));
        const w = l.price.width + 1 + l.coin.displayWidth;
        l.price.setX(l.img.x - w / 2);
        l.coin.setX(l.img.x - w / 2 + l.price.width + 1);
      }
    });
    const treeKey = textureFor('tree', season);
    for (const t of this.trees) {
      const unlocked = s.parcels[parcelOf(t.x, t.y)];
      // trees only decorate locked land; they disappear when the parcel is bought
      t.img.setVisible(!unlocked);
      if (t.img.texture.key !== treeKey) t.img.setTexture(treeKey);
      t.img.setTint(this.treeTint());
    }
  }

  private refreshFields(s: GameState, season: Season): void {
    const seen = new Set<string>();
    for (const f of s.fields) {
      const { sx, sy } = isoToScreen(f.x, f.y);
      if (f.crop !== null) {
        seen.add(f.id);
        const key = textureFor(`crop-${f.crop}-${cropStage(f)}`, season);
        let img = this.crops.get(f.id);
        if (!img) {
          img = this.scene.add.image(sx, sy + 16, key).setOrigin(0.5, 1).setDepth(objectDepth(f.x, f.y)).setTint(this.tint);
          this.crops.set(f.id, img);
        } else if (img.texture.key !== key) img.setTexture(key);
      }
      const needsWater = f.crop !== null && !f.watered && !isReady(f);
      let drop = this.waterIcons.get(f.id);
      if (needsWater && !drop) {
        drop = this.scene.add.image(sx, sy + 2, 'icon-water').setOrigin(0.5, 1).setDepth(DEPTH.icon);
        this.waterIcons.set(f.id, drop);
      }
      drop?.setVisible(needsWater);
    }
    this.crops.prune(seen);
    this.waterIcons.prune(new Set(s.fields.map((f) => f.id)));
  }

  private refreshBuildings(s: GameState, season: Season): void {
    this.buildingById = new Map(s.buildings.map((b) => [b.id, b]));
    for (const b of s.buildings) {
      let v = this.buildings.get(b.id);
      if (!v) {
        v = this.createBuilding(b, season);
        this.buildings.set(b.id, v);
      }
      if (v.trough) {
        const fill = b.trough / troughCap(b);
        const troughKey = textureFor(fill <= 0 ? 'trough-empty' : fill < 0.5 ? 'trough-low' : 'trough-full', season);
        if (v.trough.texture.key !== troughKey) v.trough.setTexture(troughKey);
      }
      if (v.icon) {
        const status = processorStatus(b);
        v.icon.setVisible(status === 'ready' || status === 'full');
        // turning = still processing (queued input, room for output); 'ready' can be busy too
        if (v.sails) this.spinSails(v, (b.proc?.queued ?? 0) > 0 && status !== 'full');
      }
    }
    this.buildings.prune(new Set(this.buildingById.keys()));
  }

  private createBuilding(b: Building, season: Season): BuildingView {
    const { sx, sy } = isoToScreen(b.x, b.y);
    const depth = objectDepth(b.x + 1, b.y + 1);
    const add = (x: number, y: number, key: string) => this.scene.add.image(x, y, key);
    const proc = b.kind in PROCESSORS ? PROCESSORS[b.kind as ProcessorKind] : null;
    return {
      bld: add(sx, sy + 32, `bld-${b.kind}`).setOrigin(0.5, 1).setDepth(depth).setTint(this.tint),
      roof: add(sx, sy + 32, textureFor(`bld-${b.kind}`, 'winter')).setOrigin(0.5, 1).setDepth(depth + 0.1)
        .setTint(this.tint).setAlpha(this.snow).setVisible(this.snow > 0),
      // sorted with the animals by foot y: animals standing behind the trough are drawn behind it
      trough: BUILDINGS[b.kind].cap > 0
        ? add(sx - 16, sy + TROUGH_FOOT_DY, textureFor('trough-empty', season)).setOrigin(0.5, 1)
          .setDepth(animalDepth(b, sy + TROUGH_FOOT_DY)).setTint(this.tint)
        : null,
      icon: proc ? add(sx, sy - BUILDING_ICON_DY, `icon-${proc.output}`).setOrigin(0.5, 1).setDepth(DEPTH.icon).setVisible(false) : null,
      // sails turn about the hub pixel centre on the cap (body sprite top-left = sx - 32, sy - 16)
      sails: b.kind === 'mill'
        ? add(sx - 32 + MILL_HUB.x + 0.5, sy - 16 + MILL_HUB.y + 0.5, 'mill-sails').setDepth(depth + 0.2).setTint(this.tint)
        : null,
      spin: null,
    };
  }

  /** Mill sails turn while it works (one looping tween, created on start, removed on stop). */
  private spinSails(v: BuildingView, on: boolean): void {
    if (!v.sails || on === (v.spin !== null)) return;
    if (on) {
      v.spin = this.scene.tweens.add({ targets: v.sails, angle: { from: 0, to: -90 }, duration: SAILS_TURN_MS, repeat: -1 });
    } else {
      v.spin?.remove();
      v.spin = null;
      v.sails.setAngle(0); // rest in the pixel-exact "+" pose
    }
  }

  private refreshAnimals(s: GameState, season: Season): void {
    const seen = new Set<string>();
    const anchors = new Map<string, Anchor>();
    const idsByBuilding = new Map<string, string[]>();
    for (const a of s.animals) {
      const ids = idsByBuilding.get(a.buildingId);
      if (ids) ids.push(a.id); else idsByBuilding.set(a.buildingId, [a.id]);
    }
    for (const [bid, ids] of idsByBuilding) {
      const b = this.buildingById.get(bid);
      if (b) for (const [id, p] of animalAnchors(b.x, b.y, ids)) anchors.set(id, p);
    }
    for (const a of s.animals) {
      const b = this.buildingById.get(a.buildingId);
      const anchor = anchors.get(a.id);
      if (!b || !anchor) continue;
      seen.add(a.id);
      let v = this.animals.get(a.id);
      if (!v) {
        const x = anchor.x + (Math.random() * 2 - 1) * WANDER_X;
        const y = anchor.y + (Math.random() * 2 - 1) * WANDER_Y;
        v = {
          sprite: this.scene.add.image(x, y, animalBodyTexture(a, season)).setOrigin(0.5, 1).setDepth(animalDepth(b, y)).setTint(this.tint),
          icon: this.scene.add.image(x, y - 20, 'icon-heart').setOrigin(0.5, 1).setDepth(DEPTH.icon).setVisible(false),
          gear: [], gearTint: [],
          buildingId: b.id, ax: anchor.x, ay: anchor.y, tx: x, ty: y, wait: Math.random() * 2000,
        };
        this.animals.set(a.id, v);
      } else if (v.ax !== anchor.x || v.ay !== anchor.y) {
        // a neighbour left: walk over to the new spot
        v.ax = anchor.x; v.ay = anchor.y; v.tx = anchor.x; v.ty = anchor.y; v.wait = 0;
      }
      const key = animalBodyTexture(a, season);
      if (v.sprite.texture.key !== key) v.sprite.setTexture(key);
      this.refreshGear(v, gearLayers(a));
      const icon = statusIcon(a);
      v.icon.setVisible(icon !== null);
      if (icon && v.icon.texture.key !== icon) v.icon.setTexture(icon);
    }
    this.goneAnimals.clear();
    for (const [id, v] of this.animals) if (!seen.has(id)) this.goneAnimals.set(id, { x: v.sprite.x, y: v.sprite.y - v.sprite.height });
    this.animals.prune(seen);
  }

  /** One sprite + bubble per worker, created once; dismissed workers' views are destroyed. */
  private refreshWorkers(s: GameState): void {
    const seen = new Set<string>();
    for (const w of s.workers) {
      seen.add(w.id);
      if (this.workers.get(w.id)) continue;
      const sx = workerScreenX(w.x, w.y);
      const sy = workerScreenY(w.x, w.y);
      this.workers.set(w.id, {
        sprite: this.scene.add.image(sx, sy, workerTexture(w.look, 'idle')).setOrigin(0.5, 1)
          .setDepth(objectDepth(w.x, w.y) + WORKER_DEPTH_UP).setTint(this.tint),
        bubble: this.scene.add.image(sx, sy - BUBBLE_DY, 'bubble-feed').setOrigin(0.5, 1).setDepth(DEPTH.icon).setVisible(false),
      });
    }
    this.workers.prune(seen);
    this.placeWorkers(s);
  }

  /** Per frame: position, depth, frame, facing and bubble of every worker from the state (no allocation). */
  private placeWorkers(s: GameState): void {
    for (let i = 0; i < s.workers.length; i++) {
      const w = s.workers[i];
      const v = this.workers.get(w.id);
      if (!v) continue; // hired since the last refresh: drawn from the next one
      const sx = workerScreenX(w.x, w.y);
      const sy = workerScreenY(w.x, w.y);
      const key = workerTexture(w.look, workerFrame(w, this.clock));
      if (v.sprite.texture.key !== key) v.sprite.setTexture(key);
      v.sprite.setPosition(sx, sy).setDepth(objectDepth(w.x, w.y) + WORKER_DEPTH_UP).setFlipX(workerFlip(w, v.sprite.flipX));
      const bubble = bubbleKey(w.need);
      v.bubble.setVisible(bubble !== null);
      if (bubble === null) continue;
      if (v.bubble.texture.key !== bubble) v.bubble.setTexture(bubble);
      v.bubble.setPosition(sx, sy - BUBBLE_DY);
    }
  }

  /** The small stake on every farmer's field, or (field-pick mode) on the picked fields. */
  private refreshMarks(s: GameState): void {
    let ids = this.picked;
    if (!ids) {
      const farmed = new Set<string>();
      for (const w of s.workers) if (w.job?.kind === 'farmer') for (const id of w.job.fieldIds) farmed.add(id);
      ids = farmed;
    }
    const seen = new Set<string>();
    for (const f of s.fields) {
      if (!ids.has(f.id)) continue;
      seen.add(f.id);
      if (this.marks.get(f.id)) continue;
      const { sx, sy } = isoToScreen(f.x, f.y);
      this.marks.set(f.id, this.scene.add.image(sx + MARK_DX, sy + MARK_DY, 'mark-farmer').setOrigin(MARK_ORIGIN.x, MARK_ORIGIN.y)
        .setDepth(objectDepth(f.x, f.y) + 1).setTint(this.tint));
    }
    this.marks.prune(seen);
  }

  /** Shows/tints the gear overlays of one animal; images are created the first time a slot is worn. */
  private refreshGear(v: AnimalView, layers: ReturnType<typeof gearLayers>): void {
    if (v.gear.length === 0 && layers.every((l) => l === null)) return;
    layers.forEach((layer, i) => {
      let img = v.gear[i];
      if (!img) {
        img = this.scene.add.image(v.sprite.x, v.sprite.y, layer?.key ?? 'gear-blanket').setOrigin(0.5, 1)
          .setDepth(v.sprite.depth + GEAR_DEPTH * (i + 1)).setFlipX(v.sprite.flipX);
        v.gear[i] = img;
        v.gearTint[i] = -1;
      }
      img.setVisible(layer !== null);
      if (!layer) return;
      if (img.texture.key !== layer.key) img.setTexture(layer.key);
      if (v.gearTint[i] !== layer.tint) {
        v.gearTint[i] = layer.tint;
        img.setTint(mulTint(layer.tint, this.tint));
      }
    });
  }
}

function animalDepth(b: Building, footY: number): number {
  const base = objectDepth(b.x + 1, b.y + 1) + 2;
  const top = isoToScreen(b.x, b.y).sy;
  return base + Phaser.Math.Clamp((footY - top) / 32, 0, 0.99);
}
