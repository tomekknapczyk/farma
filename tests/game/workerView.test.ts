import { describe, expect, it } from 'vitest';
import { WORKER_LOOKS } from '../../src/core/config';
import { isoToScreen } from '../../src/game/iso';
import {
  BUBBLE_DY, bubbleKey, toggleFieldPick, WALK_FRAME_MS, workerFlip, workerFrame, workerScreenX, workerScreenY, workerTexture,
} from '../../src/game/render/workerView';

const at = (x: number, y: number, tx = x, ty = y, working = false) => ({ x, y, tx, ty, working });

describe('workerView', () => {
  it('feet stand on the tile centre (fractional positions in between)', () => {
    const c = isoToScreen(3.5, 5.5);
    expect(workerScreenX(3, 5)).toBe(c.sx);
    expect(workerScreenY(3, 5)).toBe(c.sy);
    expect(workerScreenY(3, 5)).toBe(isoToScreen(3, 5).sy + 8);
    // halfway between two tiles = halfway between their centres
    expect(workerScreenX(3.5, 5)).toBe((workerScreenX(3, 5) + workerScreenX(4, 5)) / 2);
    expect(workerScreenY(3.5, 5)).toBe((workerScreenY(3, 5) + workerScreenY(4, 5)) / 2);
  });

  it('frame: walking alternates walk0/walk1 every WALK_FRAME_MS, working bends, else idle', () => {
    const walking = at(2, 2, 5, 2);
    expect(workerFrame(walking, 0)).toBe('walk0');
    expect(workerFrame(walking, WALK_FRAME_MS - 1)).toBe('walk0');
    expect(workerFrame(walking, WALK_FRAME_MS)).toBe('walk1');
    expect(workerFrame(walking, 2 * WALK_FRAME_MS)).toBe('walk0');
    expect(workerFrame(at(2, 2, 2, 2, true), 123)).toBe('work');
    expect(workerFrame(at(2, 2), 123)).toBe('idle');
    expect(WALK_FRAME_MS).toBeGreaterThanOrEqual(150);
    expect(WALK_FRAME_MS).toBeLessThanOrEqual(250);
  });

  it('facing follows the screen-x direction of the walk; standing keeps the last facing', () => {
    // +x goes screen right-down, +y goes screen left-down (sprites face right: flip = facing left)
    expect(workerFlip(at(2, 2, 5, 2), true)).toBe(false);
    expect(workerFlip(at(2, 2, 2, 5), false)).toBe(true);
    expect(workerFlip(at(5, 2, 2, 2), false)).toBe(true);
    expect(workerFlip(at(2, 5, 2, 2), true)).toBe(false);
    // straight down the screen (x and y grow alike): no sideways movement, keep the facing
    expect(workerFlip(at(2, 2, 4, 4), true)).toBe(true);
    expect(workerFlip(at(2, 2, 4, 4), false)).toBe(false);
    expect(workerFlip(at(2, 2), true)).toBe(true);
    expect(workerFlip(at(2, 2), false)).toBe(false);
  });

  it('texture and bubble keys come from a fixed table (no string building per frame)', () => {
    for (const look of WORKER_LOOKS) {
      expect(workerTexture(look, 'idle')).toBe(`worker-${look}-idle`);
      expect(workerTexture(look, 'walk1')).toBe(`worker-${look}-walk1`);
      expect(workerTexture(look, 'idle')).toBe(workerTexture(look, 'idle'));
    }
    expect(bubbleKey('feed')).toBe('bubble-feed');
    expect(bubbleKey('contract')).toBe('bubble-contract');
    expect(bubbleKey(null)).toBeNull();
    expect(BUBBLE_DY).toBeGreaterThanOrEqual(19);
  });

  it('field pick toggles a field, never past max', () => {
    expect(toggleFieldPick([], 'f1', 6)).toEqual(['f1']);
    expect(toggleFieldPick(['f1', 'f2'], 'f1', 6)).toEqual(['f2']);
    expect(toggleFieldPick(['f1', 'f2'], 'f3', 2)).toBeNull();
    expect(toggleFieldPick(['f1', 'f2'], 'f2', 2)).toEqual(['f1']);
    const sel = ['f1'];
    toggleFieldPick(sel, 'f2', 6);
    expect(sel).toEqual(['f1']); // input not mutated
  });
});
