/**
 * Side-view art manifest for the jump mini-game (spec 4.3, Task 7). Phaser-free constants that
 * describe the round-4 side-view sprites, so the scene needs no per-sprite maths.
 *
 * Coordinates are sprite pixels (world px at zoom 1), y down, (0, 0) = top-left of the sprite.
 * Every side-view sprite is meant to be placed with origin (0.5, 1): its bottom row stands on
 * the background's ground line (`BG.groundY`).
 */
export const SIDE_BREEDS = ['pony', 'arabian', 'friesian', 'haflinger', 'appaloosa'] as const;
export type SideBreed = (typeof SIDE_BREEDS)[number];
export type SideFrame = 'run0' | 'run1' | 'run2' | 'run3' | 'jump';
export type SideSeason = 'spring' | 'summer' | 'autumn' | 'winter';
export type FenceKind = 'rail' | 'oxer';
/** v3c training art (round 6). */
export type FlagSide = 'far' | 'near';
export type CrossArtKind = 'log' | 'ditch' | 'double' | 'hill';
export type TreatArtKind = 'carrot' | 'apple' | 'sugar' | 'stone' | 'boot' | 'thistle';
export const TRAIN_ICONS = ['jumps', 'slalom', 'cross', 'treats'] as const;
export type TrainIcon = (typeof TRAIN_ICONS)[number];

export const SIDE_VIEW = {
  horse: {
    /** Texture key of one frame. All frames of all breeds share one body (same pixels above the legs). */
    key: (breed: SideBreed, frame: SideFrame): string => `jump-horse-${breed}-${frame}`,
    w: 32,
    h: 24,
    /** Facing right (the run goes to the right). */
    facing: 'right' as const,
    runFrames: ['run0', 'run1', 'run2', 'run3'] as const,
    /** Suggested run loop: ~10 fps (100 ms a frame) at the base speed. */
    runFrameMs: 100,
    /**
     * Suggested vertical bob (px, added to the sprite y and its gear overlays) per run frame:
     * frames 1 and 3 have the legs gathered, so the body rides 1 px higher.
     */
    runBob: [0, -1, 0, -1] as const,
    /** Bottom row of the hooves that touch the ground (= h - 1). */
    hoofY: 23,
    /** Hoof x ranges for the ground contact in the run frames (front and hind), for dust puffs. */
    frontHoofX: [20, 27] as const,
    hindHoofX: [5, 15] as const,
    /** Body box (barrel, without head, legs and tail): the part that must clear a fence pole. */
    body: { x0: 8, x1: 25, y0: 9, y1: 16 },
    /** Lowest pixel row (incl. outline) of the tucked legs in the `jump` frame: rows below are empty. */
    jumpLowY: 21,
    /** Head (for a name tag or a rosette above it). */
    head: { x: 27, y: 1 },
  },
  /**
   * Gear overlays for the side view: greyscale templates, the same size and position as a horse
   * frame. Draw them on top of the horse in GEAR_SLOTS order (blanket, saddle, ribbon, halter),
   * same x/y/origin/bob as the horse frame, tinted with the GEAR colour ('#rrggbb' -> 0xrrggbb).
   * They fit every breed and every frame (the frames share the body; legs carry no gear).
   */
  gear: { key: (slot: string): string => `gear-side-${slot}`, w: 32, h: 24 },
  fence: {
    key: (kind: FenceKind, down = false): string => `fence-${kind}${down ? '-down' : ''}`,
    /**
     * w/h = sprite size (bottom row = ground). `poleX` = x range of the poles (the obstacle; the
     * poles slant 4 px down towards the near standard). `topY` = top row of the highest pole at
     * its near end (x = poleX[1]): the horse's body (`horse.body.y1`) must pass above it.
     * `downTopY` = top row of the highest pole still standing in the knocked-down variant, at
     * x = 12 (near end of the front upright). Same size standing and down: swap the texture.
     */
    rail: { w: 16, h: 20, topY: 8, poleX: [3, 12] as const, downTopY: 13 },
    oxer: { w: 24, h: 20, topY: 8, poleX: [3, 20] as const, downTopY: 14 },
  },
  bg: {
    key: (season: SideSeason): string => `jump-bg-${season}`,
    /** Tiles seamlessly in x (scroll it, wrap every `w` px). */
    w: 320,
    h: 120,
    /** Row the horse's and fences' bottom edge stands on (sprite y with origin (0.5, 1)). */
    groundY: 106,
  },
  /**
   * Slalom flags (v3c 4.4): 'far' = red with a white arrow up (pass above, on the far lane), 'near' = blue with a
   * white arrow down (pass below, on the near lane); the pole is striped in the flag's colour too. Origin (0.5, 1):
   * the pole's centre is the sprite's centre column (`poleX` = w / 2), so x = flag.x and y = its ground line.
   * `wobble` = the same flag leaning in the run direction (top 3 px to the right), same size: swap the texture
   * back and forth for a few hundred ms after a wrong-side pass.
   */
  flag: {
    key: (side: FlagSide, wobble = false): string => `flag-${side}${wobble ? '-wobble' : ''}`,
    w: 32,
    h: 30,
    poleX: 16,
    /** Rows of the cloth (with its outline), for a hit flash or a check mark next to it. */
    clothY: [1, 12] as const,
  },
  /**
   * Suggested slalom layout on a 120-px-high field (the jump/cross backgrounds): the flags stand on the background's
   * ground line, the far lane's horse 8 px higher (drawn behind the flags), the near lane's 8 px lower (in front).
   * y of the horse's bottom edge = nearGroundY + lane × (farGroundY − nearGroundY), lane from the Slalom run.
   */
  slalom: { flagGroundY: 106, farGroundY: 98, nearGroundY: 114 },
  /**
   * Cross-country obstacles (v3c 4.5). Geometry matches CROSS in game/train/cross.ts (tests check it).
   * - log / double (`w` 16): bar [x + l, x + r) = sprite columns 2..13 around the centre; `topY` = top row of the
   *   highest log's near end at column `topX` (h − 10 = the bar height). Down variants (same size): the top log lies
   *   on the ground; `downTopY` = top row at `topX` then. Origin (0.5, 1), bottom row = ground.
   * - ditch (`w` 32): water trench across the lane, partly below the ground line: place with origin
   *   (0.5, `originY`) so sprite row `groundRow` sits on the ground (like the horse's hoof row). Water columns
   *   `waterX` (= CROSS.ditch [l, r) around the centre) on the ground row. No down variant (a splash is a scene effect).
   * - hill (`w` = CROSS.hill.len): origin (0.5, 1) at the hill's centre x on the ground line; the top opaque row of
   *   column c is `h − round(CROSS.hill.h × sin(π (c + 0.5) / w))` (where that is < h), so the hooves drawn at
   *   ground − terrainAt run on its surface.
   * Seasonal looks: use `textureFor(key, season)` (hill and ditch have @spring/@autumn/@winter, logs a @winter snow cap;
   * the base key is the summer look).
   */
  cross: {
    key: (kind: CrossArtKind, down = false): string => `cross-${kind}${down ? '-down' : ''}`,
    log: { w: 16, h: 16, topX: 9, topY: 6, downTopY: 7 },
    double: { w: 16, h: 16, topX: 13, topY: 6, downTopY: 11 },
    ditch: { w: 32, h: 14, groundRow: 9, originY: 10 / 14, waterX: [4, 27] as const },
    hill: { w: 72, h: 12 },
  },
  /** Cross-country backgrounds: meadow with a forest edge, 320x120, tile in x, same ground line as `bg`. */
  crossBg: {
    key: (season: SideSeason): string => `cross-bg-${season}`,
    w: 320,
    h: 120,
    groundY: 106,
  },
  /**
   * Treats game items (v3c 4.6): 12x12, origin (0.5, 0.5) at the item's centre (hitbox ± TREATS.itemHalf = 6).
   * Good: carrot, apple, sugar cube; junk: stone, old boot (with stink lines), thistle.
   */
  item: {
    key: (kind: TreatArtKind): string =>
      kind === 'carrot' || kind === 'apple' || kind === 'sugar' ? `treat-${kind}` : `junk-${kind}`,
    w: 12,
    h: 12,
  },
  /** Small pop-up effects (origin (0.5, 1), float up and fade): a heart for a caught treat, „−1” for junk. */
  fx: { heart: 'fx-heart', minusOne: 'fx-minus1' },
  /** Training choice icons (12x12, DOM/UI like the other icons). */
  trainIcon: (kind: TrainIcon): string => `icon-train-${kind}`,
} as const;
