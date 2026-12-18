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
} as const;
