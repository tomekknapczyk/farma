import { describe, expect, it } from 'vitest';
import { releaseStaleTouches, type TouchPointerLike } from '../../src/game/touchGuard';

function ptr(id: number, active: boolean, wasTouch: boolean, identifier: number): TouchPointerLike & { resets: number } {
  const p = {
    id, active, wasTouch, identifier, resets: 0,
    reset() { p.resets += 1; p.active = id === 0; p.wasTouch = false; p.identifier = 0; },
  };
  return p;
}

describe('releaseStaleTouches', () => {
  it('releases an active touch pointer whose finger is no longer on the screen', () => {
    const stuck = ptr(1, true, true, 7);
    expect(releaseStaleTouches([ptr(0, true, false, 0), stuck], new Set([9]))).toEqual([1]);
    expect(stuck.active).toBe(false);
    expect(stuck.resets).toBe(1);
  });

  it('keeps pointers of fingers still on the screen (a real second finger, pinch)', () => {
    const held = ptr(1, true, true, 7);
    expect(releaseStaleTouches([held], new Set([7, 8]))).toEqual([]);
    expect(held.active).toBe(true);
    expect(held.resets).toBe(0);
  });

  it('never touches the mouse pointer, idle pointers or non-touch pointers', () => {
    const mouse = ptr(0, true, false, 0);
    const idle = ptr(1, false, true, 3);
    const notTouch = ptr(2, true, false, 4);
    expect(releaseStaleTouches([mouse, idle, notTouch], new Set())).toEqual([]);
    expect(mouse.resets + idle.resets + notTouch.resets).toBe(0);
  });

  it('releases several stuck pointers at once', () => {
    const a = ptr(1, true, true, 1);
    const b = ptr(2, true, true, 2);
    expect(releaseStaleTouches([a, b], new Set([5]))).toEqual([1, 2]);
  });
});
